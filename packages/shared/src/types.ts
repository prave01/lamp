import z from "zod";

export const JobSpecSchema = z.object({
  name: z.string().describe("Name of the scraping job"),
  domain: z.url().describe("URL of the page need be scraped"),
  instruction: z.string().describe("Instructions for the scraper"),
});

export type JobSpec = z.infer<typeof JobSpecSchema>;
