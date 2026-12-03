import { coreRelations } from "./core.schema";
import { scrapeRelations } from "./scrape.schema";

export * from "./core.schema";
export * from "./scrape.schema";

export const relations = {
  ...coreRelations,
  ...scrapeRelations,
};
