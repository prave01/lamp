import z from "zod";
import { db } from "../../../db";
import { createSandboxNetwork } from "../../../sandbox/sandbox.docker";
import { defineTool, errMessage } from "../tools.helpers";

export const createSandbox = defineTool({
  name: "createSandbox",
  description: "Create sandbox",
  inputSchema: z.object({}),
  execute: async (_, ctx) => {
    try {
      const result = await createSandboxNetwork(ctx.sessionId);
      return {
        ok: true,
        output: result.sandboxId as string,
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});

export const getSandboxDetails = defineTool({
  name: "getSandboxDetails",
  description:
    "Get details about the sandbox like the sandboxId and the status",
  inputSchema: z.object({}),
  execute: async (_, ctx) => {
    try {
      const sandbox = await db.query.sandboxTable.findFirst({
        where: {
          sessionId: ctx.sessionId,
        },
      });

      if (!sandbox) {
        return {
          ok: false,
          output: `No sandbox found for the session: ${ctx.sessionId}`,
        };
      }

      return {
        ok: true,
        output: JSON.stringify(sandbox),
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});
