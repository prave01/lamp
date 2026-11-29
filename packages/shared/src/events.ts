import type OpenAI from "openai";
import z from "zod";

export const sessionMetaDataSchema = z.object({
  sessionId: z.uuid(),
  title: z.string().describe("Title for the session out of the query"),
  descrption: z
    .string()
    .describe("A clear concise descrption out of the query"),
});

export const createSessionSchema = z.object({
  query: z.string().min(2),
});

export const socketErrorSchema = z.object({
  message: z.string(),
  errors: z.record(z.string(), z.array(z.string())),
});

export const runSessionSchema = z.object({
  sessionId: z.uuid(),
  query: z.string(),
});

export const runSessionEventSchema = z.object({
  event: z.custom<OpenAI.Responses.ResponseStreamEvent>(),
});

export const runSessionFinishedSchema = z.object({
  sessionId: z.uuid(),
});

export const sessionsSchema = z.object({
  sessions: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      description: z.string(),
      createdAt: z.date(),
      updatedAt: z.date(),
    }),
  ),
});

export const handleHITL = z.object({
  approvalId: z.string(),
  tool: z.object({
    name: z.string(),
    description: z.string(),
    args: z.unknown(),
  }),
});

export const handleHITLConsent = z.object({
  approvalId: z.string(),
  approved: z.boolean(),
});

export const sessionMessagesSchema = z.object({
  messages: z.array(
    z.object({
      id: z.uuid(),
      sessionId: z.uuid(),
      role: z.enum(["system", "user", "assistant", "developer"]),
      type: z.enum(["message", "function_call", "function_call_output"]),
      content: z.string().nullable(),
      name: z.string().nullable(),
      callId: z.string().nullable(),
      arguments: z.string().nullable(),
      status: z.string().nullable(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    }),
  ),
});

export const listSesssionMessages = z.object({
  sessionId: z.uuid(),
});

export const sandboxWatchUnwatch = z.object({
  sandboxId: z.string(),
});

export const changeUserFocusSession = z.object({
  sessionId: z.string(),
});

export const toolRan = z.object({
  name: z.string(),
  sessionId: z.string(),
  callId: z.string(),
});

export const execLog = z.object({
  callId: z.string(),
  text: z.string(),
});

export const execDone = z.object({
  callId: z.string(),
  output: z.string(),
  exitCode: z.number().nullable().optional(),
});

export const listFilesSchema = z.object({
  id: z.string(),
  path: z.string().optional(),
});

export const filesListSchema = z.array(
  z.object({
    name: z.string(),
    type: z.enum(["file", "dir"]),
  }),
);

export const listFilesAckSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), files: filesListSchema }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export const fileReadSchema = z.object({
  id: z.string(),
  filePath: z.string(),
});

export const fileContentSchema = z.object({
  name: z.string(),
  content: z.string(),
});

export const fileChanges = z.object({
  path: z.string(),
  content: z.string(),
});

export const containerSchema = z.object({
  id: z.string(),
  name: z.string(),
  sandboxId: z.string(),
  status: z.string().nullable(),
});

export const listSessionContainersSchema = z.object({
  sessionId: z.uuid(),
});

export const sessionContainersSchema = z.object({
  sessionId: z.uuid(),
  containers: z.array(containerSchema),
});

export type ListFilesAck = z.infer<typeof listFilesAckSchema>;
export type ListFilesPayload = z.infer<typeof listFilesSchema>;

export type sessionMetaData = z.infer<typeof sessionMetaDataSchema>;
export type ContainerInfo = z.infer<typeof containerSchema>;

export interface ClientToServerEvents {
  "client:session:create": (data: z.infer<typeof createSessionSchema>) => void;
  "client:session:run": (data: z.infer<typeof runSessionSchema>) => void;
  "client:session:list": () => void;
  "client:session:messages": (
    data: z.infer<typeof listSesssionMessages>,
  ) => void;
  "client:tool:hitl": (data: z.infer<typeof handleHITLConsent>) => void;
  "client:sandbox:watch": (data: z.infer<typeof sandboxWatchUnwatch>) => void;
  "client:sandbox:unwatch": (data: z.infer<typeof sandboxWatchUnwatch>) => void;
  "client:session:changeFocus": (
    data: z.infer<typeof changeUserFocusSession>,
  ) => void;
  "client:files:list": (
    data: ListFilesPayload,
    ack: (res: ListFilesAck) => void,
  ) => void;
  "client:file:read": (data: z.infer<typeof fileReadSchema>) => void;
  "client:session:containers": (
    data: z.infer<typeof listSessionContainersSchema>,
  ) => void;
  "client:stop:exec": () => void;
}

export interface ServerToClientEvents {
  "server:session:created": (data: sessionMetaData) => void;
  "server:session:error": (data: z.infer<typeof socketErrorSchema>) => void;
  "server:session:run:event": (
    data: z.infer<typeof runSessionEventSchema>,
  ) => void;
  "server:session:run:finished": (
    data: z.infer<typeof runSessionFinishedSchema>,
  ) => void;
  "server:session:list": (data: z.infer<typeof sessionsSchema>) => void;
  "server:session:messages": (
    data: z.infer<typeof sessionMessagesSchema>,
  ) => void;
  "server:tool:hitl": (data: z.infer<typeof handleHITL>) => void;
  "server:tool:ran": (data: z.infer<typeof toolRan>) => void;
  "server:tool:exec:log": (data: z.infer<typeof execLog>) => void;
  "server:tool:exec:done": (data: z.infer<typeof execDone>) => void;
  "server:file:content": (data: z.infer<typeof fileContentSchema>) => void;
  "server:file:changes": (data: z.infer<typeof fileChanges>) => void;
  "server:session:containers": (
    data: z.infer<typeof sessionContainersSchema>,
  ) => void;
  "server:container:created": (data: z.infer<typeof containerSchema>) => void;
}
