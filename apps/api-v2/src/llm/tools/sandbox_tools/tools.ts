import z from "zod";
import { db } from "../../../db";
import { errMessage } from "../../../sandbox/container/container.helpers";
import { createSandboxNetwork } from "../../../sandbox/sandbox.docker";
import { defineTool } from "../tools.helpers";

export const createSandbox = defineTool({
  name: "createSandbox",
  description: "Create sandbox",
  inputSchema: z.object({
    sessionId: z
      .string()
      .describe("Pass the sessionId to create the sandbox for that session"),
  }),
  execute: async ({ sessionId }) => {
    try {
      const result = await createSandboxNetwork(sessionId);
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
  inputSchema: z.object({
    sessionId: z
      .string()
      .describe(
        "Pass the sessionId to get the sandbox details of that active session",
      ),
  }),
  execute: async ({ sessionId }) => {
    try {
      const sandbox = await db.query.sandboxTable.findFirst({
        where: {
          sessionId,
        },
      });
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
