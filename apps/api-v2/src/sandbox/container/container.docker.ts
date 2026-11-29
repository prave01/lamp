import { docker } from "..";
import type Dockerode from "dockerode";
import path from "node:path";
import tar from "tar-stream";
import {
  ContainerError,
  getContainerOrThrow,
  resolveInWorkspace,
} from "./container.helpers";
import { PassThrough } from "node:stream";
import { IGNORED, WORKSPACE } from "../../constants";

export const createContainer = async (
  sandboxId: string,
  name: string,
): Promise<Dockerode.Container> => {
  const container = await docker.createContainer({
    name,
    Image: `node:22-alpine`,
    Labels: {
      sandbox_id: sandboxId,
    },
    WorkingDir: "/workspace/",
    Cmd: ["sleep", "infinity"],
    Tty: true,
    ExposedPorts: { "3002/tcp": {} },
    HostConfig: {
      NetworkMode: sandboxId,
      Memory: 1024 * 1024 * 1024, // 512MB
      NanoCpus: 2 * 1e9, // 2 CPU
      PortBindings: {
        "3000/tcp": [{ HostIp: "127.0.0.1", HostPort: "3002" }],
      },
    },
  });

  console.log("Container created", container.id);

  return container;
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

  container.modem.demuxStream(stream, sink, sink);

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

  const pack = tar.pack();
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

  const extract = tar.extract();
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
