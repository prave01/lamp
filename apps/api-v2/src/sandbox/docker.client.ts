import Docker from "dockerode";

export const docker = new Docker({
  socketPath: "/var/run/docker.sock",
});

// dockerode rejects with a plain Error that carries the daemon's HTTP status
// code, e.g. 404 (not found) or 304 (already started/stopped).
export const hasDockerStatus = (err: unknown, ...codes: number[]) => {
  const status = (err as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" && codes.includes(status);
};
