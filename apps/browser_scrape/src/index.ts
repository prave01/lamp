// stuck.txt (1)

import {
  type JobSpec,
  JobSpecSchema,
  type ScraperScript,
  ScraperScriptSchema,
} from "@repo/shared/types";
import { page } from "./lib";
import {
  callTool,
  executeScript,
  type ToolContext,
  toolDefinitions,
} from "./tools";
import OpenAI from "openai";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import { zodTextFormat } from "openai/helpers/zod";
import z from "zod";

const API_KEY = "";

const BASE_URL = "";

const MODEL = "gpt-4.1-mini";
const MAX_ATTEMPTS = 3; // times the final script may fail validation before giving up
const MAX_TURNS_PER_ATTEMPT = 25; // model calls (tool rounds) allowed per attempt

const SYSTEM_PROMPT = `You write Playwright scraping scripts.

Workflow:
1. Explore the page with the tools (snapshot, query_all, get_text, get_html, click, scroll, ...) to find reliable selectors.
2. Test your script with run_script until it returns data that matches the output schema.
3. Reply with the final script.

Script rules:
- ES module whose default export is \`async function run(page, input)\`.
- \`page\` is a Playwright Page already navigated to the target URL.
- \`input\` is the job spec ({ name, domain, instruction, outputSchema }).
- Do not import anything and do not launch a browser.
- Return data matching the given JSON Schema exactly.`;

type RunnerResult =
  | { ok: true; data: unknown; script: string; attempts: number }
  | { ok: false; error: string; script?: string; attempts: number };

const textFormat = zodTextFormat(ScraperScriptSchema, "scraper_script");

/**
 * Runs model turns, executing tool calls on the shared page, until the model
 * replies with a final parsed script (or the turn budget runs out).
 * Mutates `input` so the conversation carries over between attempts.
 */
async function agentLoop(
  openai: OpenAI,
  input: ResponseInputItem[],
  ctx: ToolContext,
): Promise<ScraperScript | null> {
  for (let turn = 0; turn < MAX_TURNS_PER_ATTEMPT; turn++) {
    const response = await openai.responses.parse({
      model: MODEL,
      instructions: SYSTEM_PROMPT,
      input,
      tools: toolDefinitions,
      text: { format: textFormat },
    });

    const calls = response.output.filter(
      (item) => item.type === "function_call",
    );

    if (calls.length === 0) {
      if (response.output_text) {
        input.push({ role: "assistant", content: response.output_text });
      }
      // output_parsed loses its type when tools are passed; re-validate.
      const final = ScraperScriptSchema.safeParse(response.output_parsed);
      return final.success ? final.data : null;
    }

    for (const call of calls) {
      // Re-send only the fields the API accepts (parse() adds parsed_arguments).
      input.push({
        type: "function_call",
        call_id: call.call_id,
        name: call.name,
        arguments: call.arguments,
      });
      input.push({
        type: "function_call_output",
        call_id: call.call_id,
        output: await callTool(call.name, call.arguments, ctx),
      });
    }
  }
  return null;
}

async function runner(spec: JobSpec): Promise<RunnerResult> {
  // parse the spec
  const parsed = JobSpecSchema.safeParse(spec);
  if (!parsed.success) {
    return { ok: false, error: z.prettifyError(parsed.error), attempts: 0 };
  }
  const job = parsed.data;
  const ctx: ToolContext = {
    page,
    job,
    outputValidator: z.fromJSONSchema(job.outputSchema),
  };

  // basic playwright operations
  await page.goto(job.domain, { waitUntil: "domcontentloaded" });
  const snapshot = await page.ariaSnapshot({ mode: "ai" });

  // agent part - need a openai instance
  // stuck - (2), but for testing we gonna create a client here and pass a api key now
  const openai = new OpenAI({
    apiKey: API_KEY,
    baseURL: BASE_URL,
  });

  const input: ResponseInputItem[] = [
    {
      role: "user",
      content: [
        `Instruction: ${job.instruction}`,
        `Output JSON Schema:\n${JSON.stringify(job.outputSchema, null, 2)}`,
        `Aria snapshot of ${job.domain}:\n${snapshot}`,
      ].join("\n\n"),
    },
  ];

  let lastError = "No attempt made";
  let lastScript: string | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const output = await agentLoop(openai, input, ctx);

    if (!output) {
      lastError = "Model did not return a final script";
      input.push({
        role: "user",
        content: `${lastError}. Finish exploring and reply with the final script.`,
      });
      continue;
    }

    // Reset the page so the final run starts from the same state the script expects.
    lastScript = output.script;
    await page.goto(job.domain, { waitUntil: "domcontentloaded" });
    const result = await executeScript(output.script, ctx);

    if (result.ok) {
      // TODO(stuck.txt SaveRecipes): persist output.script as a reusable recipe.
      return {
        ok: true,
        data: result.result,
        script: output.script,
        attempts: attempt,
      };
    }

    lastError = result.error;
    input.push({
      role: "user",
      content: `Attempt ${attempt}/${MAX_ATTEMPTS} failed when running your final script:\n${result.error}\n\nFix it (use the tools and run_script to verify) and reply with the corrected script.`,
    });
  }

  return {
    ok: false,
    error: lastError,
    script: lastScript,
    attempts: MAX_ATTEMPTS,
  };
}

// i need to create a tool for the core builder agent so it can use it to create the scraping container
// and runs the runner() inside the index.ts file
