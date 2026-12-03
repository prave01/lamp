import { eq } from "drizzle-orm";
import { docker } from ".";
import { sandboxTable } from "../db/schema/core.schema";
import { db } from "../db/index";
import { getSession } from "../libs/db";

export const createSandboxNetwork = async (sessionId: string) => {
  try {
    const session = await getSession(sessionId);

    if (!session) {
      throw new Error(`No session found for ${sessionId}`);
    }

    const network = await docker.createNetwork({
      Name: `sandbox-${sessionId}`,
      Driver: "bridge",
      Internal: false,
      Labels: {
        sessionId,
      },
    });

    console.log("Sandbox created", network.id);

    const [sandbox] = await db
      .insert(sandboxTable)
      .values({
        id: network.id,
        sessionId,
      })
      .returning({
        id: sandboxTable.id,
        status: sandboxTable.status,
      });

    network.inspect((_, result) => {
      console.log("Network inspection", result?.Name);
      console.log(result?.Labels);
    });

    return {
      sandboxId: sandbox?.id,
    };
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }

    throw new Error("Error while creating the sandbox");
  }
};

// Removes the sandbox's Docker network and its DB row. Call once the
// sandbox's last container has been removed — the network can't be removed
// while a container is still attached to it.
export const removeSandboxNetwork = async (sandboxId: string) => {
  try {
    await docker.getNetwork(sandboxId).remove();
  } catch (err: any) {
    if (err.statusCode !== 404) throw err; // 404 = already gone, treat as success
  }

  await db.delete(sandboxTable).where(eq(sandboxTable.id, sandboxId));
};
