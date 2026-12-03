import { messageTable } from "../db/schema/core.schema";
import { db } from "../db/index";
import { eq } from "drizzle-orm";

export const repairDanglingToolCalls = async (sessionId: string) => {
  const rows = await db
    .select({ type: messageTable.type, callId: messageTable.callId })
    .from(messageTable)
    .where(eq(messageTable.sessionId, sessionId));

  const answered = new Set(
    rows.filter((r) => r.type === "function_call_output").map((r) => r.callId),
  );

  const dangling = rows.filter(
    (r) => r.type === "function_call" && !!r.callId && !answered.has(r.callId),
  );

  if (!dangling.length) return;

  await db.insert(messageTable).values(
    dangling.map((r) => ({
      type: "function_call_output" as const,
      role: "assistant" as const,
      callId: r.callId,
      sessionId,
      content: JSON.stringify({
        status: "interrupted",
        note: "Execution was cancelled or the server restarted. The result is unknown, and the action may or may not have completed.",
      }),
    })),
  );
};
