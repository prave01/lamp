import { NotFoundError } from "../../errors";
import { db } from "..";
import { getSandboxBySessionId } from "./sandbox.queries";

export const getContainerById = async (containerId: string) => {
  const container = await db.query.containerTable.findFirst({
    where: {
      id: containerId,
    },
  });

  if (!container) {
    throw new NotFoundError(`No container found for id: ${containerId}`);
  }

  return container;
};

export const getContainersBySandboxId = async (sandboxId: string) => {
  return await db.query.containerTable.findMany({
    where: {
      sandboxId,
    },
  });
};

export const getContainersBySessionId = async (sessionId: string) => {
  const sandbox = await getSandboxBySessionId(sessionId);

  if (!sandbox) return null;

  return await getContainersBySandboxId(sandbox.id);
};
