import { db } from "..";
import { getSandboxBySessionId } from "./sandbox.queries";

export const getContainerById = async (id: string) => {
  return await db.query.containerTable.findFirst({
    where: {
      id,
    },
  });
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
