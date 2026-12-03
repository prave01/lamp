import { pgTable, uuid } from "drizzle-orm/pg-core";

export const scrapeJobsTable = pgTable("scrapte_jobs", {
  id: uuid().primaryKey().defaultRandom(),
});
