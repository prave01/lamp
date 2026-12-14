import { eq } from "drizzle-orm";
import { db } from "../../db";
import { getContainerById } from "../../db/queries";
import { containerTable } from "../../db/schema";
import { docker } from "../docker.client";
import type { ContainerEvent } from "./container.types";

// Mirrors Docker container events (start, stop, die, ...) into the status
// column of containers this app created. Call once per process.
export const startDockerEventListener = async () => {
  const stream = await docker.getEvents({
    filters: { type: ["container"], label: ["sandbox_id"] },
  });

  stream.on("data", async (chunk: Buffer) => {
    const string = chunk.toString();
    const data: ContainerEvent = JSON.parse(string);

    console.log("Docker event received", data.Action, data.Actor.Attributes);

    const agent = await getContainerById(data.Actor.ID);

    if (!agent && data.Action === "create") {
      return;
    }

    if (agent)
      await db
        .update(containerTable)
        .set({ status: data.Action })
        .where(eq(containerTable.id, data.Actor.ID));
  });
};
