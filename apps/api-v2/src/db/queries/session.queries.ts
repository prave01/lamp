import { db } from "..";

export const listSessions = async () => {
  return await db.query.sessionTable.findMany({
    orderBy: {
      createdAt: "asc",
    },
  });
};

export const listSessionMessages = async (sessionId: string) => {
  const session = await getSession(sessionId);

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
