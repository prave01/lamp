import { eq } from "drizzle-orm";
import { db } from "../db";
import { getContainersBySandboxId, getSession } from "../db/queries";
import { sandboxTable } from "../db/schema";
import { NotFoundError } from "../errors";
import { removeContainer } from "./container/container.docker";
import { docker, hasDockerStatus } from "./docker.client";

export const createSandboxNetwork = async (sessionId: string) => {
  const session = await getSession(sessionId);

  if (!session) {
    throw new NotFoundError(`No session found for ${sessionId}`);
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

  try {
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

    if (!sandbox) {
      throw new Error(
        `Sandbox insert returned no row for network ${network.id}`,
      );
    }

    return {
      sandboxId: sandbox.id,
    };
  } catch (err) {
    await network.remove().catch((e) => {
      console.error(
        `Error while removing the docker network: ${network.id}`,
        e,
      );
    });
    throw err;
  }
};

// Removes the sandbox's Docker network and its DB row. Call once the
// sandbox's last container has been removed — the network can't be removed
// while a container is still attached to it.
export const removeSandboxNetwork = async (sandboxId: string) => {
  try {
    await docker.getNetwork(sandboxId).remove();
  } catch (err) {
    if (!hasDockerStatus(err, 404)) throw err; // already gone, treat as success
  }

  await db.delete(sandboxTable).where(eq(sandboxTable.id, sandboxId));
};

// Removes one container, then — if that emptied its sandbox — removes the
// sandbox's Docker network and DB row too.
export const removeContainerAndCleanupSandbox = async (
  containerId: string,
  sessionId: string,
) => {
  const { sandboxId, isDeleted } = await removeContainer(
    containerId,
    sessionId,
  );

  const remaining = await getContainersBySandboxId(sandboxId);
  const sandboxRemoved = remaining.length === 0;

  if (sandboxRemoved) {
    await removeSandboxNetwork(sandboxId);
  }

  return { containerId, isDeleted, sandboxId, sandboxRemoved };
};
