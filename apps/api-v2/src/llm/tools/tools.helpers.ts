import { ZodType, toJSONSchema } from "zod";
import type { ExtendedTool, ToolDefinition } from "./tools.types";

// Builds the tool once at import time: the Zod schema is converted to JSON
// Schema here, and the OpenAI-facing definition (`apiTool`) is precomputed so
// ToolResolver can hand it to the API as-is on every run.
export const defineTool = <T extends ZodType>({
  name,
  description,
  inputSchema,
  execute,
}: ToolDefinition<T>): ExtendedTool<T> => {
  // `$schema` is metadata the OpenAI API doesn't need; drop it.
  const { $schema: _, ...parameters } = toJSONSchema(inputSchema);

  return {
    name,
    description,
    inputSchema,
    execute,
    apiTool: {
      type: "function",
      name,
      description,
      parameters,
      strict: true,
    },
  };
};

export const errMessage = (err: unknown) =>
  err instanceof Error ? err.message : String(err);
