import type Dockerode from "dockerode";
import { eq } from "drizzle-orm";
import path from "node:path";
import { PassThrough } from "node:stream";
import * as tarStream from "tar-stream";
import { IGNORED, portKey, WORKSPACE } from "../../constants";
import { db } from "../../db";
import { getContainerById, getSandboxBySessionId } from "../../db/queries";
import { containerTable } from "../../db/schema";
import { docker, hasDockerStatus } from "../docker.client";
import { ContainerError, DockerError, NotFoundError } from "../../errors";
import { getContainerOrThrow, resolveInWorkspace } from "./container.helpers";

export const createContainer = async (
  sandboxId: string,
  name: string,
  image: string,
  env?: string[],
): Promise<Dockerode.Container> => {
  const container = await docker.createContainer({
    name,
    Image: image,
    Env: env,
    Labels: {
      sandbox_id: sandboxId,
    },
    WorkingDir: "/workspace/",
    Cmd: ["sleep", "infinity"],
    Tty: true,
    ExposedPorts: { [portKey]: {} },
    HostConfig: {
      NetworkMode: sandboxId,
      Memory: 1023 * 1024 * 1024, // 512MB
      NanoCpus: 1 * 1e9, // 2 CPU
      PortBindings: {
        [portKey]: [{ HostPort: "" }],
      },
    },
  });

  return container;
};

// Creates a container in the sandbox, records it in the DB, starts it and
// resolves the host port Docker assigned. If any step after creation fails,
// the container and its DB row are rolled back before the error is rethrown.
export const launchContainer = async (
  sandboxId: string,
  name: string,
  image: string,
  env?: string[],
) => {
  const container = await createContainer(sandboxId, name, image, env);

  try {
    await db
      .insert(containerTable)
      .values({ id: container.id, sandboxId, name });

    await container.start();

    const info = await container.inspect();
    const hostPort = Number(info.NetworkSettings.Ports[portKey]?.[0]?.HostPort);
    if (!hostPort) throw new DockerError("Docker did not assign a host port");

    return { containerId: container.id, name, sandboxId, hostPort };
  } catch (err) {
    await container.remove({ force: true, v: true }).catch((e) => {
      console.error(`Error while removing the container: ${container.id}`, e);
    });
    await db
      .delete(containerTable)
      .where(eq(containerTable.id, container.id))
      .catch((e) => {
        console.error(
          `Error while removing the container: ${container.id} from db`,
          e,
        );
      });
    throw err;
  }
};

// Starts a container that was previously stopped (e.g. via stopContainer).
export const startContainer = async (containerId: string) => {
  const agent = await getContainerById(containerId);
  if (!agent) {
    throw new NotFoundError(`No agent container found for: ${containerId}`);
  }

  try {
    await docker.getContainer(containerId).start();
  } catch (err) {
    if (!hasDockerStatus(err, 304)) throw err; // already running, treat as success
  }

  return { containerId };
};

// Stops and removes one container and its DB row. Leaves the sandbox network
// alone — use removeContainerAndCleanupSandbox (sandbox.docker.ts) to also
// tear down the sandbox once it's empty.
export const removeContainer = async (
  containerId: string,
  sessionId: string,
) => {
  // this has its own ownership check - the empty db row will be considered as already removed so it is retry-safe
  // executor (llm/tools/index.ts) has the ownership for every tool with a containerId except removeAgentContainer
  const agent = await getContainerById(containerId);
  const sandbox = await getSandboxBySessionId(sessionId);

  if (!sandbox) {
    throw new NotFoundError(
      `No sandbox found for the current session: ${sessionId}`,
    );
  }

  if (!agent) {
    return {
      containerId,
      sandboxId: sandbox.id,
      isDeleted: false,
    };
  }

  if (agent.sandboxId !== sandbox.id) {
    throw new NotFoundError(
      "The container you are trying to delete is not found in the current session's sandbox",
    );
  }

  try {
    await docker.getContainer(containerId).remove({ force: true, v: true });
  } catch (err) {
    if (!hasDockerStatus(err, 404)) throw err; // already gone, treat as success
  }

  await db.delete(containerTable).where(eq(containerTable.id, containerId));

  return { containerId, sandboxId: agent.sandboxId, isDeleted: true };
};

// Stops a running container in place — the container, its filesystem and
// its sandbox network are left untouched. Use removeContainer to delete it.
export const stopContainer = async (containerId: string) => {
  const agent = await getContainerById(containerId);
  if (!agent) {
    throw new NotFoundError(`No agent container found for: ${containerId}`);
  }

  try {
    await docker.getContainer(containerId).stop();
  } catch (err) {
    // 304 = already stopped, 404 = already gone; treat both as success.
    if (!hasDockerStatus(err, 304, 404)) throw err;
  }

  return { containerId };
};

export const execInContainer = async (
  id: string,
  cmd: string[],
  onChunk?: (text: string) => void,
  signal?: AbortSignal,
) => {
  signal?.throwIfAborted();

  const container = await getContainerOrThrow(id);

  const exec = await container.exec({
    Tty: false,
    AttachStdout: true,
    AttachStderr: true,
    Cmd: cmd,
  });

  const stream = await exec.start({ Tty: false });

  let output = "";

  const sink = new PassThrough().setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
    onChunk?.(output);
  });

  docker.modem.demuxStream(stream, sink, sink);

  let aborted = false;

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      aborted = true;
      stream.destroy();
      resolve();
    };

    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    if (signal?.aborted) return onAbort();

    signal?.addEventListener("abort", onAbort);

    stream.on("end", () => {
      cleanup();
      resolve();
    });
    stream.on("error", (err) => {
      cleanup();
      reject(err);
    });
  });

  if (aborted) {
    return {
      output: `${output}\n[Aborted or timed out; the command may still be running in the container]`,
      exitCode: null,
      aborted: true,
    };
  }

  const { ExitCode } = await exec.inspect();
  if (ExitCode !== 0) {
    throw new ContainerError(
      output.trim() || `Command failed: ${cmd.join(" ")}`,
      ExitCode,
    );
  }

  return { output, exitCode: ExitCode, aborted: false };
};

export const writeContainerFile = async (
  id: string,
  content: string,
  filePath: string,
  signal?: AbortSignal,
) => {
  signal?.throwIfAborted();

  const full = resolveInWorkspace(filePath);

  const container = await getContainerOrThrow(id);
  const dir = path.posix.dirname(full);

  await execInContainer(id, ["mkdir", "-p", dir], undefined, signal);
  signal?.throwIfAborted();

  const pack = tarStream.pack();
  pack.entry({ name: path.posix.basename(full), mode: 0o644 }, content);
  pack.finalize();

  const chunks: Buffer[] = [];
  for await (const chunk of pack) chunks.push(chunk as Buffer);

  // Forwarded straight to the underlying HTTP request to the daemon, so
  // this genuinely cancels the upload mid-flight rather than just giving up
  // on waiting for it.
  await container.putArchive(Buffer.concat(chunks), {
    path: dir,
    abortSignal: signal,
  });

  return { path: full };
};

const MAX_READ_BYTES = 100_000;

export const readContainerFile = async (
  id: string,
  filePath: string,
  signal?: AbortSignal,
) => {
  signal?.throwIfAborted();

  const full = resolveInWorkspace(filePath);

  const container = await getContainerOrThrow(id);

  let archive: NodeJS.ReadableStream;
  try {
    archive = await container.getArchive({ path: full, abortSignal: signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NotFoundError(`File not found: ${full}`, { cause: err });
  }

  const extract = tarStream.extract();
  archive.pipe(extract);

  for await (const entry of extract) {
    const header = entry.header;

    if (header.type !== "file") {
      entry.resume();
      throw new ContainerError(`${full} is not a regular file`);
    }

    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of entry) {
      if (received < MAX_READ_BYTES) chunks.push(chunk as Buffer);
      received += (chunk as Buffer).length;
    }

    const text = Buffer.concat(chunks)
      .subarray(0, MAX_READ_BYTES)
      .toString("utf-8");
    return received > MAX_READ_BYTES
      ? `${text}\n...[truncated, file is ${received} bytes]`
      : text;
  }

  throw new ContainerError(`Could not read ${full}`);
};

export const listFiles = async (id: string, dir: string = WORKSPACE) => {
  const full = resolveInWorkspace(dir);
  const { output } = await execInContainer(id, ["ls", "-1Ap", full]);

  return output
    .split("\n")
    .filter(Boolean)
    .map((line) =>
      line.endsWith("/")
        ? { name: line.slice(0, -1), type: "dir" as const }
        : { name: line, type: "file" as const },
    )
    .filter((e) => !IGNORED.has(e.name));
};
