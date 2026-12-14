import {
  createSessionSchema,
  listFilesSchema,
  sessionMetaDataSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "@repo/shared";
import { Server as BunEngine } from "@socket.io/bun-engine";
import { eq } from "drizzle-orm";
import path from "node:path";
import OpenAI from "openai";
import { Server } from "socket.io";
import z from "zod";
import { db } from "../db";
import {
  getContainersBySessionId,
  getSession,
  listSessionMessages,
  listSessions,
} from "../db/queries";
import { sessionTable } from "../db/schema";
import { NotFoundError } from "../errors";
import { DbContext } from "../llm/context/db.context";
import { generateText, runLoop } from "../llm/llm.openai";
import { SYSTEM_PROMPT } from "../llm/llm.prompts";
import { resolveApproval } from "../llm/tools/tools.approval";
import {
  listFiles,
  readContainerFile,
} from "../sandbox/container/container.docker";

export const io = new Server<ClientToServerEvents, ServerToClientEvents>({
  cors: {
    origin: "*",
  },
});

export const engine = new BunEngine({
  path: "/socket.io/",
  cors: {
    origin: "http://localhost:3000",
    credentials: true,
  },
});

io.bind(engine);

io.on("connection", async (socket) => {
  console.log("Client connected:", socket.id);

  socket.on("client:tool:hitl", ({ approvalId, approved }) => {
    resolveApproval(approvalId, approved);
  });

  socket.on("client:session:create", async (data) => {
    const {
      success,
      error,
      data: parsedData,
    } = createSessionSchema.safeParse(data);

    if (!success) {
      return socket.emit("server:session:error", {
        message: "Invalid payload",
        errors: z.flattenError(error).fieldErrors,
      });
    }

    const response = await generateText(
      parsedData.query,
      "Generate proper session metadata, not so many words but easily understandable title and description",
      "google/gemini-4-neon",
      sessionMetaDataSchema,
    );

    const [session] = await db
      .insert(sessionTable)
      .values({
        title: response.title,
        description: response.descrption,
        focus: "active",
      })
      .returning({
        id: sessionTable.id,
      });

    if (!session) {
      throw new Error("No session found");
    }

    socket.emit("server:session:created", {
      sessionId: session.id,
      title: response.title,
      descrption: response.descrption,
    });
  });

  socket.on("client:session:changeFocus", async ({ sessionId }) => {
    await db
      .update(sessionTable)
      .set({
        focus: "idle",
      })
      .where(eq(sessionTable.focus, "active"));

    const [session] = await db
      .update(sessionTable)
      .set({
        focus: "active",
      })
      .where(eq(sessionTable.id, sessionId))
      .returning({
        title: sessionTable.title,
      });

    console.log("User focus changed to session:", session?.title);
  });

  socket.on("client:session:run", async ({ sessionId, query }) => {
    try {
      const session = await getSession(sessionId);

      if (!session) {
        throw new NotFoundError(`No session found for ${sessionId}`);
      }

      await runLoop(
        query,
        SYSTEM_PROMPT,
        "openai/gpt-6-luna-pro",
        new DbContext(session.id),
        socket,
        (event: OpenAI.Responses.ResponseStreamEvent) => {
          socket.emit("server:session:run:event", { event });
        },
      );

      socket.emit("server:session:run:finished", { sessionId });
    } catch (err) {
      console.error("Error while running session", err);
      socket.emit("server:session:error", {
        message:
          err instanceof Error ? err.message : "Error while running session",
        errors: {},
      });
    }
  });

  socket.on("client:session:list", async () => {
    const res = await listSessions();
    socket.emit("server:session:list", {
      sessions: res,
    });
  });

  socket.on("client:session:messages", async ({ sessionId }) => {
    const res = await listSessionMessages(sessionId);

    if (!res) {
      return socket.emit("server:session:error", {
        message: `No session found for ${sessionId}`,
        errors: {},
      });
    }

    socket.emit("server:session:messages", {
      messages: res,
    });
  });

  socket.on("client:session:containers", async ({ sessionId }) => {
    const containers = await getContainersBySessionId(sessionId);

    // No sandbox yet is a normal state (the agent hasn't created one), not
    // an error — unlike a session that doesn't exist at all.
    socket.emit("server:session:containers", {
      sessionId,
      containers: containers ?? [],
    });
  });

  socket.on("client:files:list", async (payload, ack) => {
    const parsed = listFilesSchema.safeParse(payload);
    if (!parsed.success) {
      return ack({ ok: false, error: z.prettifyError(parsed.error) });
    }
    try {
      const files = await listFiles(parsed.data.id, parsed.data.path);
      if (!files) {
        throw new Error("Error while fetching the file lists");
      }
      ack?.({ ok: true, files });
    } catch (e) {
      ack?.({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  socket.on("client:file:read", async ({ id, filePath }) => {
    const name = path.posix.basename(filePath);
    try {
      const content = await readContainerFile(id, filePath);
      socket.emit("server:file:content", {
        name,
        content,
      });
    } catch (err) {
      socket.emit("server:file:content", {
        name: name,
        content: "Error while fetching the content",
      });
    }
  });

  socket.on("disconnect", () => {
    socket.data.controller?.abort();
  });

  socket.on("client:stop:exec", () => {
    socket.data.controller?.abort();
  });
});
