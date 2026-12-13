import z from "zod";

export const JobSpecSchema = z.object({
  name: z.string().describe("Name of the scraping job"),
  domain: z.url().describe("URL of the page need be scraped"),
  instruction: z.string().describe("Instructions for the scraper"),
  outputSchema: z
    .record(z.string(), z.unknown())
    .describe(
      "JSON Schema the scraped data must match (e.g. produced with z.toJSONSchema)",
    ),
});

export type JobSpec = z.infer<typeof JobSpecSchema>;

// What the LLM returns via responses.parse: a Playwright script to run.
export const ScraperScriptSchema = z.object({
  script: z
    .string()
    .describe(
      "ES module source that does `export default async function run(page, input)` and returns the scraped data",
    ),
});

export type ScraperScript = z.infer<typeof ScraperScriptSchema>;
