import { validateENVs } from ".";
import { OpenaiEnvSchema, ServerEnvSchema } from "./config.schema";
import z from "zod";

export type AppConfig = ReturnType<typeof validateENVs>;

export type OpenAIConfig = Pick<AppConfig, "API_KEY" | "BASE_URL">;

export type ServerConfig = Pick<AppConfig, "PORT">;

const schemas = {
  openai: OpenaiEnvSchema,
  server: ServerEnvSchema,
} as const;

export type ConfigMap = {
  [K in keyof typeof schemas]: z.infer<(typeof schemas)[K]>;
};
