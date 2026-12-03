import { defineRelations, sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { containerTable } from "./core.schema";

export const scrapeJobStatus = pgEnum("scrape_job_status", [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export const scrapeRecipeStatus = pgEnum("scrape_recipe_status", [
  "active",
  "broken",
  "archived",
]);
export const scrapeRunMode = pgEnum("scrape_run_mode", ["replay", "discovery"]);
export const scrapeRunStatus = pgEnum("scrape_run_status", [
  "running",
  "succeeded",
  "failed",
  "timeout",
]);

export const scrapeRecipeTable = pgTable(
  "scrape_recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    domain: text("domain").notNull(),
    taskType: text("task_type").notNull(),
    description: text("description"),
    version: integer("version").notNull(),
    script: text("script").notNull(),
    outputSchema: jsonb("output_schema").notNull(),
    status: scrapeRecipeStatus("status").notNull().default("active"),
    successCount: integer("success_count").notNull().default(0),
    failCount: integer("fail_count").notNull().default(0),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("scrape_recipes_domain_task_version_uq").on(
      t.domain,
      t.taskType,
      t.version,
    ),
  ],
);

export const scrapeJobTable = pgTable(
  "scrape_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    containerId: uuid("container_id").references(() => containerTable.id, {
      onDelete: "set null",
    }),
    recipeId: uuid("recipe_id").references(() => scrapeRecipeTable.id, {
      onDelete: "set null",
    }),
    goal: text("goal").notNull(),
    url: text("url").notNull(),
    domain: text("domain").notNull(),
    taskType: text("task_type").notNull(),
    outputSchema: jsonb("output_schema").notNull(),
    status: scrapeJobStatus("status").notNull().default("queued"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("scrape_jobs_active_idx")
      .on(t.status)
      .where(sql`${t.status} in ('queued', 'running')`),
    index("scrape_jobs_domain_task_idx").on(t.domain, t.taskType),
  ],
);

export const scrapeRunTable = pgTable(
  "scrape_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => scrapeJobTable.id, { onDelete: "cascade" }),
    recipeId: uuid("recipe_id").references(() => scrapeRecipeTable.id, {
      onDelete: "set null",
    }),
    mode: scrapeRunMode("mode").notNull(),
    attempt: integer("attempt").notNull().default(1),
    status: scrapeRunStatus("status").notNull().default("running"),
    scriptUsed: text("script_used"),
    error: text("error"),
    durationMs: integer("duration_ms"),
    traceRef: text("trace_ref"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("scrape_runs_job_idx").on(t.jobId)],
);

export const scrapeResultTable = pgTable("scrape_results", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id")
    .notNull()
    .references(() => scrapeRunTable.id, { onDelete: "cascade" }),
  jobId: uuid("job_id")
    .notNull()
    .references(() => scrapeJobTable.id, { onDelete: "cascade" }),
  data: jsonb("data").notNull(),
  sourceUrl: text("source_url").notNull(),
  scrapedAt: timestamp("scraped_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const scrapeRelations = defineRelations(
  {
    scrapeRecipeTable,
    scrapeJobTable,
    scrapeRunTable,
    scrapeResultTable,
    containerTable,
  },
  (r) => ({
    scrapeRecipeTable: {
      jobs: r.many.scrapeJobTable(),
      runs: r.many.scrapeRunTable(),
    },
    scrapeJobTable: {
      container: r.one.containerTable({
        from: r.scrapeJobTable.containerId,
        to: r.containerTable.id,
      }),
      recipe: r.one.scrapeRecipeTable({
        from: r.scrapeJobTable.recipeId,
        to: r.scrapeRecipeTable.id,
      }),
      runs: r.many.scrapeRunTable(),
      results: r.many.scrapeResultTable(),
    },
    scrapeRunTable: {
      job: r.one.scrapeJobTable({
        from: r.scrapeRunTable.jobId,
        to: r.scrapeJobTable.id,
      }),
      recipe: r.one.scrapeRecipeTable({
        from: r.scrapeRunTable.recipeId,
        to: r.scrapeRecipeTable.id,
      }),
      results: r.many.scrapeResultTable(),
    },
    scrapeResultTable: {
      run: r.one.scrapeRunTable({
        from: r.scrapeResultTable.runId,
        to: r.scrapeRunTable.id,
      }),
      job: r.one.scrapeJobTable({
        from: r.scrapeResultTable.jobId,
        to: r.scrapeJobTable.id,
      }),
    },
  }),
);
