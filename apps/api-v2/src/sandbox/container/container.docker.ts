import type Dockerode from "dockerode";
import { eq } from "drizzle-orm";
import path from "node:path";
import { PassThrough } from "node:stream";
import * as tarStream from "tar-stream";
import * as tarFs from "tar-fs";
import { docker } from "..";
import { AGENT_IMAGES, IGNORED, portKey, WORKSPACE } from "../../constants";
import { db } from "../../db";
import { containerTable } from "../../db/schema/core.schema";
import { getAgent, getContainersBySandboxId } from "../../libs/db";
import { AvailableAgent } from "../../types";
import { removeSandboxNetwork } from "../sandbox.docker";
import {
  ContainerError,
  getContainerOrThrow,
  resolveInWorkspace,
} from "./container.helpers";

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
    await db.insert(containerTable).values({ id: container.id, sandboxId, name });

    await container.start();

    const info = await container.inspect();
    const hostPort = Number(info.NetworkSettings.Ports[portKey]?.[0]?.HostPort);
    if (!hostPort) throw new ContainerError("Docker did not assign a host port");

    return { containerId: container.id, name, sandboxId, hostPort };
  } catch (err) {
    await container.remove({ force: true, v: true }).catch(() => {});
    await db
      .delete(containerTable)
      .where(eq(containerTable.id, container.id))
      .catch(() => {});
    throw err;
  }
};

// Starts a container that was previously stopped (e.g. via stopContainer).
export const startContainer = async (containerId: string) => {
  const agent = await getAgent(containerId);
  if (!agent) {
    throw new ContainerError(`No agent container found for: ${containerId}`);
  }

  try {
    await docker.getContainer(containerId).start();
  } catch (err: any) {
    if (err.statusCode !== 304) throw err; // 304 = already running, treat as success
  }

  return { containerId };
};

// Stops and removes one container, then — if that emptied its sandbox —
// removes the sandbox's Docker network and DB row too.
export const removeContainer = async (containerId: string) => {
  const agent = await getAgent(containerId);
  if (!agent) {
    throw new ContainerError(`No agent container found for: ${containerId}`);
  }

  try {
    await docker.getContainer(containerId).remove({ force: true, v: true });
  } catch (err: any) {
    if (err.statusCode !== 404) throw err; // 404 = already gone, treat as success
  }

  await db.delete(containerTable).where(eq(containerTable.id, containerId));

  const remaining = await getContainersBySandboxId(agent.sandboxId);
  const sandboxRemoved = remaining.length === 0;

  if (sandboxRemoved) {
    await removeSandboxNetwork(agent.sandboxId);
  }

  return { containerId, sandboxId: agent.sandboxId, sandboxRemoved };
};

// Stops a running container in place — the container, its filesystem and
// its sandbox network are left untouched. Use removeContainer to delete it.
export const stopContainer = async (containerId: string) => {
  const agent = await getAgent(containerId);
  if (!agent) {
    throw new ContainerError(`No agent container found for: ${containerId}`);
  }

  try {
    await docker.getContainer(containerId).stop();
  } catch (err: any) {
    // 304 = already stopped, 404 = already gone; treat both as success.
    if (err.statusCode !== 304 && err.statusCode !== 404) throw err;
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
    throw new ContainerError(`File not found: ${full}`);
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

export async function listPulledTags(): Promise<string[]> {
  const images = await docker.listImages();

  return images
    .flatMap((img) => img.RepoTags ?? [])
    .filter((tag) => tag !== "<none>:<none>");
}

export async function getAvailableImages(
  agentName: AvailableAgent,
): Promise<string[]> {
  const pulled = new Set(await listPulledTags());
  return AGENT_IMAGES[agentName].filter((image) => pulled.has(image));
}

export async function assertImageAvailable(
  agentName: AvailableAgent,
  image: string,
): Promise<void> {
  const allowedImages: readonly string[] = AGENT_IMAGES[agentName];

  if (!allowedImages.includes(image)) {
    const options = allowedImages.join(", ");

    throw new Error(
      `Image "${image}" is not allowed for "${agentName}". Allowed: ${options}`,
    );
  }

  try {
    await docker.getImage(image).inspect();
  } catch (error: any) {
    if (error.statusCode === 404) {
      throw new Error(
        `Image "${image}" is allowed but not pulled locally. Run: docker pull ${image}`,
      );
    }

    throw error;
  }
}

export async function checkImagesOnStartup(): Promise<void> {
  const pulled = new Set(await listPulledTags());

  for (const [agentName, images] of Object.entries(AGENT_IMAGES)) {
    for (const image of images) {
      if (!pulled.has(image)) {
        console.warn(`[images] missing on host for ${agentName}: ${image}`);
      }
    }
  }
}

// need to think about how to version the browser_scrape container
// and how many browser_scrape container can a session have?
export async function buildScraperImage(tag = "browser_scrape") {
  const contextDir = path.resolve(process.cwd(), "../../../../browser_scrape");
  const tar_stream = tarFs.pack(contextDir, {
    ignore: (name) => name.includes("node_modules"),
  });

  const stream = await docker.buildImage(tar_stream, { t: tag });
  let logs = "";

  await new Promise<void>((resolve, reject) => {
    docker.modem.followProgress(
      stream,
      (err, events) => {
        const failed = events?.find((e: any) => e.error);
        if (err || failed)
          return reject(new Error(failed?.error ?? err?.message));
        resolve();
      },
      (event) => {
        if (event.stream) logs += event.stream;
      },
    );
  });

  return logs;
}
