import path from "node:path";
import * as tarFs from "tar-fs";
import { AGENT_IMAGES } from "../../constants";
import { DockerError } from "../../errors";
import { docker, hasDockerStatus } from "../docker.client";
import type { AvailableAgent } from "./image.types";

export async function listPulledTags(): Promise<string[]> {
  const images = await docker.listImages();

  return images
    .flatMap((img) => img.RepoTags ?? [])
    .filter((tag) => tag !== "<none>:<none>");
}

export async function getAvailableImages(
  agentName: AvailableAgent,
): Promise<string[]> {
  const pulled = new Set(await listPulledTags());
  return AGENT_IMAGES[agentName].filter((image) => pulled.has(image));
}

export async function assertImageAvailable(
  agentName: AvailableAgent,
  image: string,
): Promise<void> {
  const allowedImages: readonly string[] = AGENT_IMAGES[agentName];

  if (!allowedImages.includes(image)) {
    const options = allowedImages.join(", ");

    throw new DockerError(
      `Image "${image}" is not allowed for "${agentName}". Allowed: ${options}`,
    );
  }

  try {
    await docker.getImage(image).inspect();
  } catch (error) {
    if (hasDockerStatus(error, 404)) {
      throw new DockerError(
        `Image "${image}" is allowed but not pulled locally. Run: docker pull ${image}`,
        { cause: error },
      );
    }

    throw error;
  }
}

export async function checkImagesOnStartup(): Promise<void> {
  const pulled = new Set(await listPulledTags());

  for (const [agentName, images] of Object.entries(AGENT_IMAGES)) {
    for (const image of images) {
      if (!pulled.has(image)) {
        console.warn(`[images] missing on host for ${agentName}: ${image}`);
      }
    }
  }
}

// need to think about how to version the browser_scrape container
// and how many browser_scrape container can a session have?
export async function buildScraperImage(tag = "browser_scrape") {
  const contextDir = path.resolve(process.cwd(), "../../../../browser_scrape");
  const tar_stream = tarFs.pack(contextDir, {
    ignore: (name) => name.includes("node_modules"),
  });

  const stream = await docker.buildImage(tar_stream, { t: tag });
  let logs = "";

  await new Promise<void>((resolve, reject) => {
    docker.modem.followProgress(
      stream,
      (err, events) => {
        const failed = events?.find((e: any) => e.error);
        if (err || failed)
          return reject(
            new DockerError(
              `Image build failed: ${failed?.error ?? err?.message}`,
              { cause: err ?? undefined },
            ),
          );
        resolve();
      },
      (event) => {
        if (event.stream) logs += event.stream;
      },
    );
  });

  return logs;
}
