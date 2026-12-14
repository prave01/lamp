import path from "node:path";
import { WORKSPACE } from "../../constants";
import { getContainerById } from "../../db/queries";
import { docker } from "../docker.client";

export class ContainerError extends Error {
  constructor(
    message: string,
    public exitCode?: number | null,
  ) {
    super(message);
    this.name = "ContainerError";
  }
}

export async function getContainerOrThrow(id: string) {
  const agent = await getContainerById(id);
  if (!agent) throw new ContainerError(`No agent container found for: ${id}`);
  return docker.getContainer(id);
}

export const resolveInWorkspace = (p: string) => {
  if (!(p === WORKSPACE) && !p.startsWith(WORKSPACE)) {
    throw new ContainerError("Path must be inside the /workspace/");
  }
  const full = path.posix.resolve(WORKSPACE, p);
  return full;
};
