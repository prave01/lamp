import type { ClientToServerEvents, ServerToClientEvents } from "@repo/shared";
import type { Socket } from "socket.io";
import { execCommand, removeAgentContainer } from "./container/container.tools";
import { createSandbox } from "./sandbox/sandbox.tools";
import { getUserFocusingSession } from "./session/session.tools";

// Human-in-the-loop (HITL) approvals: tools listed here wait for the client
// to approve or reject the call before they run.
export const NEEDS_APPROVAL = new Set([
  createSandbox.name,
  getUserFocusingSession.name,
  execCommand.name,
  removeAgentContainer.name,
]);

// Approvals waiting on the client, keyed by approvalId. Resolved by the
// client:tool:hitl socket handler via resolveApproval.
const pending = new Map<
  string,
  { resolve: (ok: boolean) => void; sessionId: string }
>();

const APPROVAL_TIMEOUT_MS = 5 * 60_000;

export const requestApproval = (
  socket: Socket<ClientToServerEvents, ServerToClientEvents>,
  sessionId: string,
  tool: { name: string; description: string; args: unknown },
) => {
  const approvalId = crypto.randomUUID();

  socket.emit("server:tool:hitl", {
    approvalId,
    tool: {
      name: tool.name,
      description: tool.description,
      args: tool.args,
    },
  });

  return new Promise<boolean>((resolve) => {
    pending.set(approvalId, {
      resolve,
      sessionId,
    });

    setTimeout(() => {
      if (pending.delete(approvalId)) resolve(false);
    }, APPROVAL_TIMEOUT_MS);
  });
};

export const resolveApproval = (approvalId: string, approved: boolean) => {
  const p = pending.get(approvalId);

  if (!p) return;

  pending.delete(approvalId);
  p.resolve(approved);
};
