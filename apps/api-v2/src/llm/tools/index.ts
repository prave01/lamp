import type { ClientToServerEvents, ServerToClientEvents } from "@repo/shared";
import type OpenAI from "openai";
import type { Socket } from "socket.io";
import { NEEDS_APPROVAL, requestApproval } from "./tools.approval";
import { allowedList, ToolRegistry } from "./tools.registry";

export const ToolResolver = (
  list: Array<keyof typeof ToolRegistry>,
): Array<OpenAI.Responses.Tool> => {
  return list
    .filter((i) => allowedList[i] === "core")
    .map((i) => ToolRegistry[i].apiTool);
};

export const executor = async (
  name: keyof typeof ToolRegistry,
  sessionId: string,
  socket: Socket<ClientToServerEvents, ServerToClientEvents>,
  args: string,
  callId: string,
  signal: AbortSignal,
) => {
  const tool = ToolRegistry[name];

  if (!tool) {
    return { ok: false, error: `Tool "${name}" not found in ToolRegistry` };
  }

  if (!tool.execute) {
    return { ok: false, error: `Tool "${name}" has no execute function` };
  }

  if (signal.aborted) {
    return { ok: false, error: "Aborted by user" };
  }

  let json: unknown;

  try {
    json = JSON.parse(args);
  } catch {
    return { ok: false, error: "Arguments are not valid JSON" };
  }

  const parsedArgs = tool.inputSchema.safeParse(json);

  if (!parsedArgs.success) {
    return {
      ok: false,
      error: `Invalid arguments: ${parsedArgs.error.message}`,
    };
  }

  // HITL - Human in the loop
  if (NEEDS_APPROVAL.has(tool.name)) {
    const ok = await requestApproval(socket, sessionId, {
      name: tool.name,
      description: tool.description as string,
      args: parsedArgs.data,
    });

    if (!ok) {
      return { ok: false, error: "User rejected this action" };
    }

    // The approval wait can take minutes; the run may have been stopped
    // while it was pending.
    if (signal.aborted) {
      return { ok: false, error: "Aborted by user" };
    }
  }

  const output = await tool.execute(parsedArgs.data as never, {
    socket,
    callId,
    signal,
    sessionId,
  });

  socket.emit("server:tool:ran", {
    name,
    callId,
    sessionId,
  });

  return { output };
};
