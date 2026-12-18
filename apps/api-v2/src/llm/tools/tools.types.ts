import { Socket } from "socket.io";
import type OpenAI from "openai";
import { z, ZodType } from "zod";
import { ClientToServerEvents, ServerToClientEvents } from "@repo/shared";

export type ToolDefinition<T extends ZodType> = {
  name: string;
  description: string;
  inputSchema: T;
  execute: (
    input: z.infer<T>,
    ctx?: {
      socket: Socket<ClientToServerEvents, ServerToClientEvents>;
      callId: string;
      /** Aborted when the user stops the run: generation and every tool share it. */
      signal: AbortSignal;
      sessionId: string;
    },
  ) => Promise<{
    ok: boolean;
    output: string;
  }>;
};

export type ExtendedTool<T extends ZodType> = ToolDefinition<T> & {
  /** The definition sent to the OpenAI API, built once by defineTool. */
  apiTool: OpenAI.Responses.FunctionTool;
};
