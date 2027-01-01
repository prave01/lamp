import { db } from "..";
import { NotFoundError } from "../../errors";

export const getSandboxBySessionId = async (sessionId: string) => {
  const sandbox = await db.query.sandboxTable.findFirst({
    where: {
      sessionId,
    },
  });

  if (!sandbox) {
    throw new NotFoundError(`Sandbox not found for session: ${sessionId}`);
  }

  return sandbox;
};
