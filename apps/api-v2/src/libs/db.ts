import { db } from "../db/index";

export const listSessions = async () => {
  const sessions = await db.query.sessionTable.findMany({
    orderBy: {
      createdAt: "asc",
    },
  });

  return sessions;
};

export const listSessionMessages = async (sessionId: string) => {
  const session = await db.query.sessionTable.findFirst({
    where: {
      id: sessionId,
    },
  });

  if (!session) return null;

  return await db.query.messageTable.findMany({
    where: {
      sessionId,
    },
    orderBy: {
      createdAt: "asc",
    },
  });
};

export const getSession = async (sessionId: string) => {
  return await db.query.sessionTable.findFirst({
    where: {
      id: sessionId,
    },
  });
};

export const getAgent = async (id: string) => {
  return await db.query.agentContainerTable.findFirst({
    where: {
      id,
    },
  });
};

export const getSandboxBySessionId = async (sessionId: string) => {
  return await db.query.sandboxTable.findFirst({
    where: {
      sessionId,
    },
  });
};

export const getContainersBySandboxId = async (sandboxId: string) => {
  return await db.query.agentContainerTable.findMany({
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
