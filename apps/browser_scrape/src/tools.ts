import type { Page } from "playwright";
import type { FunctionTool } from "openai/resources/responses/responses";
import { zodResponsesFunction } from "openai/helpers/zod";
import z from "zod";
import type { JobSpec } from "@repo/shared/types";
import { runScript } from "./lib";

// Everything a tool needs at execution time. The page is shared with the
// runner so navigation/clicks done by one tool are visible to the next.
export type ToolContext = {
  page: Page;
  job: JobSpec;
  outputValidator: z.ZodType;
};

type ToolResult = { ok: true; result: unknown } | { ok: false; error: string };

type ScraperTool<S extends z.ZodType> = {
  name: string;
  description: string;
  parameters: S;
  execute: (args: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
};

const MAX_OUTPUT_CHARS = 15_000;
const DEFAULT_TIMEOUT_MS = 10_000;

function truncate(text: string, max = MAX_OUTPUT_CHARS) {
  return text.length > max
    ? `${text.slice(0, max)}\n...[truncated ${text.length - max} chars]`
    : text;
}

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

function defineTool<S extends z.ZodType>(tool: ScraperTool<S>) {
  return tool;
}

/** Runs a generated script against the page and validates it against the job's outputSchema. */
export async function executeScript(
  script: string,
  ctx: ToolContext,
): Promise<ToolResult> {
  let raw: unknown;
  try {
    raw = await runScript(script, ctx.page, ctx.job);
  } catch (err) {
    return { ok: false, error: `Script threw: ${errorMessage(err)}` };
  }
  const parsed = ctx.outputValidator.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Output did not match outputSchema:\n${z.prettifyError(parsed.error)}\nGot: ${truncate(JSON.stringify(raw) ?? "undefined", 2_000)}`,
    };
  }
  return { ok: true, result: parsed.data };
}

const goto = defineTool({
  name: "goto",
  description: "Navigate the page to a URL and wait for it to load.",
  parameters: z.object({ url: z.string().describe("Absolute URL") }),
  async execute({ url }, { page }) {
    const res = await page.goto(url, { waitUntil: "domcontentloaded" });
    return {
      url: page.url(),
      status: res?.status() ?? null,
      title: await page.title(),
    };
  },
});

const snapshot = defineTool({
  name: "snapshot",
  description:
    "Get an accessibility (aria) snapshot of the page, or of the first element matching a selector. Use this to understand page structure.",
  parameters: z.object({
    selector: z
      .string()
      .nullable()
      .describe("CSS/Playwright selector, or null for the whole page"),
  }),
  async execute({ selector }, { page }) {
    const text = selector
      ? await page
          .locator(selector)
          .first()
          .ariaSnapshot({ timeout: DEFAULT_TIMEOUT_MS })
      : await page.ariaSnapshot({ mode: "ai" });
    return { url: page.url(), snapshot: truncate(text) };
  },
});

const getText = defineTool({
  name: "get_text",
  description: "Get the inner text of every element matching a selector.",
  parameters: z.object({
    selector: z.string(),
    limit: z
      .number()
      .int()
      .nullable()
      .describe("Max elements to return (default 50)"),
  }),
  async execute({ selector, limit }, { page }) {
    const texts = await page.locator(selector).allInnerTexts();
    const max = limit ?? 50;
    return {
      count: texts.length,
      texts: texts.slice(0, max).map((t) => truncate(t, 1_000)),
    };
  },
});

const getHtml = defineTool({
  name: "get_html",
  description:
    "Get the outer HTML of the first element matching a selector (truncated).",
  parameters: z.object({ selector: z.string() }),
  async execute({ selector }, { page }) {
    const html = await page
      .locator(selector)
      .first()
      .evaluate((el) => el.outerHTML, undefined, {
        timeout: DEFAULT_TIMEOUT_MS,
      });
    return truncate(html);
  },
});

const queryAll = defineTool({
  name: "query_all",
  description:
    "For every element matching a selector, return its text and the requested attributes (e.g. href, src). Good for checking list/item selectors.",
  parameters: z.object({
    selector: z.string(),
    attributes: z
      .array(z.string())
      .describe("Attribute names to read, may be empty"),
    limit: z
      .number()
      .int()
      .nullable()
      .describe("Max elements to return (default 20)"),
  }),
  async execute({ selector, attributes, limit }, { page }) {
    const items = await page.locator(selector).evaluateAll(
      (els, { attributes, limit }) =>
        els.slice(0, limit).map((el) => ({
          text: (el as HTMLElement).innerText?.slice(0, 500) ?? "",
          attributes: Object.fromEntries(
            attributes.map((a) => [a, el.getAttribute(a)]),
          ),
        })),
      { attributes, limit: limit ?? 20 },
    );
    const count = await page.locator(selector).count();
    return { count, items };
  },
});

const click = defineTool({
  name: "click",
  description: "Click the first element matching a selector.",
  parameters: z.object({ selector: z.string() }),
  async execute({ selector }, { page }) {
    await page.locator(selector).first().click({ timeout: DEFAULT_TIMEOUT_MS });
    await page.waitForLoadState("domcontentloaded");
    return { url: page.url() };
  },
});

const fill = defineTool({
  name: "fill",
  description: "Fill an input/textarea matching a selector with a value.",
  parameters: z.object({ selector: z.string(), value: z.string() }),
  async execute({ selector, value }, { page }) {
    await page
      .locator(selector)
      .first()
      .fill(value, { timeout: DEFAULT_TIMEOUT_MS });
    return "filled";
  },
});

const press = defineTool({
  name: "press",
  description: "Press a keyboard key (e.g. Enter, Escape, PageDown).",
  parameters: z.object({ key: z.string() }),
  async execute({ key }, { page }) {
    await page.keyboard.press(key);
    return { url: page.url() };
  },
});

const scroll = defineTool({
  name: "scroll",
  description:
    "Scroll the page vertically by a pixel amount, or to the bottom to trigger lazy loading.",
  parameters: z.object({
    pixels: z
      .number()
      .nullable()
      .describe(
        "Pixels to scroll (negative = up), or null to scroll to bottom",
      ),
  }),
  async execute({ pixels }, { page }) {
    if (pixels === null) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    } else {
      await page.mouse.wheel(0, pixels);
    }
    await page.waitForTimeout(500);
    return page.evaluate(() => ({
      scrollY: window.scrollY,
      height: document.body.scrollHeight,
    }));
  },
});

const waitFor = defineTool({
  name: "wait_for",
  description: "Wait until an element matching a selector is visible.",
  parameters: z.object({
    selector: z.string(),
    timeoutMs: z.number().int().nullable().describe("Default 10000"),
  }),
  async execute({ selector, timeoutMs }, { page }) {
    await page
      .locator(selector)
      .first()
      .waitFor({ timeout: timeoutMs ?? DEFAULT_TIMEOUT_MS });
    return "visible";
  },
});

const runScriptTool = defineTool({
  name: "run_script",
  description:
    "Test a candidate scraping script. It must `export default async function run(page, input)`. Returns the validated output, or the error / schema mismatch to fix. The page is reset to the job URL first.",
  parameters: z.object({ script: z.string() }),
  async execute({ script }, ctx) {
    await ctx.page.goto(ctx.job.domain, { waitUntil: "domcontentloaded" });
    const res = await executeScript(script, ctx);
    if (!res.ok) throw new Error(res.error);
    return res.result;
  },
});

const scraperTools = [
  goto,
  snapshot,
  getText,
  getHtml,
  queryAll,
  click,
  fill,
  press,
  scroll,
  waitFor,
  runScriptTool,
] as ScraperTool<z.ZodType>[];

const toolsByName = new Map(scraperTools.map((t) => [t.name, t]));

/** Tool definitions to pass to `responses.create/parse({ tools })`. */
export const toolDefinitions: FunctionTool[] = scraperTools.map((t) =>
  zodResponsesFunction({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }),
);

/** Executes a model function call against the shared page. Never throws; errors go back to the model. */
export async function callTool(
  name: string,
  rawArgs: string,
  ctx: ToolContext,
): Promise<string> {
  const tool = toolsByName.get(name);
  if (!tool)
    return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` });

  let args: unknown;
  try {
    args = tool.parameters.parse(JSON.parse(rawArgs));
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: `Invalid arguments: ${errorMessage(err)}`,
    });
  }

  try {
    const result = await tool.execute(args, ctx);
    return truncate(JSON.stringify({ ok: true, result }));
  } catch (err) {
    return JSON.stringify({ ok: false, error: errorMessage(err) });
  }
}
