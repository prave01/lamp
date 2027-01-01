import { db } from "..";

export const getSandboxBySessionId = async (sessionId: string) => {
  return await db.query.sandboxTable.findFirst({
    where: {
      sessionId,
    },
  });
};
