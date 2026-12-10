// stuck.txt (1)

import { type JobSpec, JobSpecSchema } from "@repo/shared/types";
import { page } from "./lib";
import OpenAI from "openai";

const API_KEY = "";

const BASE_URL = "";

async function runner(spec: JobSpec) {
  // parse the spec
  const parsed = JobSpecSchema.safeParse(spec);
  if (!parsed.success) {
    throw new Error("The spec you sent is not valid");
  }

  // basic playwright operations
  await page.goto(spec.domain);
  const snapshot = await page.ariaSnapshot({
    mode: "ai",
  });

  // agent part - need a openai instance
  // stuck - (2), but for testing we gonna create a client here and pass a api key now
  const openai = new OpenAI({
    apiKey: API_KEY,
    baseURL: BASE_URL,
  });

  const result = await openai.responses.create({
    model: "gpt-4.1-mini",
    input: [
      {
        role: "user",
        content: `Snapshot of the page ${snapshot}`,
      },
      {
        role: "system",
        content: "",
      },
    ],
  });

  console.log(result.output_text);
}
