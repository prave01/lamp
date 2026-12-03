import { coreRelations } from "./core.schema";

export * from "./core.schema";
export * from "./scrape.schema";

export const relations = {
  ...coreRelations,
};
