import { chromium } from "playwright";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "playwright";

// might need to make the agent to use multiple pages output for effective scraping

export const browser = await chromium.launch();
const context = await browser.newContext();

export const page = await context.newPage();

export async function runScript(
  script: string,
  page: Page,
  input: unknown,
  timeoutMs = 120_000,
) {
  const dir = await mkdtemp(join(tmpdir(), "scrape-"));
  const file = join(dir, "script.mjs");
  try {
    await writeFile(file, script, "utf8");
    const mod = await import(pathToFileURL(file).href); // load the LLM's module

    if (typeof mod.default !== "function") {
      throw new Error(
        "Script must export default async function run(page, input)",
      );
    }

    return await Promise.race([
      mod.default(page, input), // run it with YOUR page
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Script timed out")), timeoutMs),
      ),
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true }); // clean up the temp file
  }
}
