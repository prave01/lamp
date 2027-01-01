import path from "node:path";
import { WORKSPACE } from "../../constants";
import { getContainerById, getSandboxBySessionId } from "../../db/queries";
import { ContainerError, NotFoundError } from "../../errors";
import { docker } from "../docker.client";

export async function getContainerOrThrow(id: string) {
  const agent = await getContainerById(id);
  if (!agent) throw new NotFoundError(`No agent container found for: ${id}`);
  return docker.getContainer(id);
}

export const resolveInWorkspace = (p: string) => {
  const full = path.posix.resolve(WORKSPACE, p);
  const relative = path.posix.relative(WORKSPACE, full);

  if (relative === ".." || relative.startsWith(`..${path.posix.sep}`)) {
    throw new ContainerError("Path must be inside the /workspace/");
  }

  return full;
};

export const assertContainerInSession = async (
  containerId: string,
  sessionId: string,
) => {
  const ContainerNotFound = `Container ${containerId} not found in this session`;
  const container = await getContainerById(containerId);
  const sandbox = await getSandboxBySessionId(sessionId);

  if (!sandbox) {
    throw new NotFoundError(ContainerNotFound);
  }

  if (!container) {
    throw new NotFoundError(ContainerNotFound);
  }

  if (container.sandboxId !== sandbox.id) {
    throw new NotFoundError(ContainerNotFound);
  }
};
