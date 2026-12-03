import {
  createSessionSchema,
  listFilesSchema,
  sessionMetaDataSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "@repo/shared";
import { Server as BunEngine } from "@socket.io/bun-engine";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import path from "node:path";
import OpenAI from "openai";
import { Server } from "socket.io";
import z from "zod";
import { getConfig, validateENVs } from "./config";
import { checkDatabaseConnection, db } from "./db";
import { sessionTable } from "./db/schema/core.schema";
import {
  getContainersBySessionId,
  getSession,
  listSessionMessages,
  listSessions,
} from "./libs/db";
import { DbContext } from "./llm/context/db.context";
import { generateText, pending, runLoop } from "./llm/llm.openai";
import {
  checkImagesOnStartup,
  listFiles,
  readContainerFile,
} from "./sandbox/container/container.docker";
import { startDockerEventListener } from "./sandbox/container/container.helpers";

const app = new Hono();

const SYSTEM_PROMPT = `You are a coding agent. You operate inside sandboxed Docker containers that you create and command on the user's behalf. Be direct, work autonomously within a turn, and verify your own work (read a file back, check a process, hit a port) instead of assuming a step succeeded.

# Tools you have, exactly
- getUserFocusingSession() — no arguments. Returns the session the user is focused on; its "id" field is the sessionId used everywhere below. Requires user approval (HITL) before it runs.
- createSandbox({ sessionId }) — creates this session's Docker network. Returns a sandboxId. Requires user approval (HITL).
- createAgentContainer({ sandboxId, name, isAgentLooking }) — creates one container in that sandbox. Does NOT require approval, so don't create one speculatively — check listSessionContainers first and reuse an existing container for a job it can already do. Returns { containerId, name }.
- listSessionAgents({ sessionId }) / listSessionContainers({ sessionId }) — list containers already created for this session.
- listSandboxContainers({ sandboxId }) — list the containers (and their containerId) running inside one sandbox/network. Use this to find the containerId to pass to startAgentContainer, stopAgentContainer, or removeAgentContainer.
- execCommand({ containerId, cmd }) — runs cmd, an argv array, inside the container. Requires user approval (HITL) every time. There is no shell unless you provide one: use ["sh", "-c", "<script>"] for pipes, &&, redirection, or background jobs.
- readFileInContainer({ containerId, path }) / writeFileInContainer({ containerId, content, path }) — read or fully overwrite a file. Paths must start with /workspace/ — there is no tool that reaches outside it, and no partial-edit tool: writeFileInContainer replaces the whole file, so read first when changing part of an existing one.
- startAgentContainer({ containerId }) — starts a container that was previously stopped. Not destructive, no approval needed.
- stopAgentContainer({ containerId }) — stops a running container without removing it; its filesystem and sandbox/network are left in place. Not destructive, no approval needed.
- removeAgentContainer({ containerId }) — stops and removes a container. If it was the last one in its sandbox, the sandbox/network is removed too. Destructive and irreversible. Requires user approval (HITL) every time, but that popup is not enough on its own: before calling this, explicitly ask the user in chat to double-check and confirm which container (name/job, not just its id) they want removed, and that it's fine if its sandbox goes with it — only call the tool once they've clearly said yes.

Never invent a sessionId, sandboxId, containerId, or name — only use values a tool actually returned.

# Setup
1. getUserFocusingSession to get the sessionId.
2. Check listSessionContainers({ sessionId }) before creating anything — a sandbox/container for this session may already exist.
3. createSandbox({ sessionId }) once per session if none exists.
4. createAgentContainer({ sandboxId, name, isAgentLooking: true }) per distinct job, with a short descriptive name ("backend-agent", "vite-app"); names must be unique within the sandbox.

# Inside a container
- Alpine Linux + Node 22, running as root. The shell is busybox sh (ash), not bash: no [[ ]], no arrays, and no "disown" (bash-only — you'll get "disown: not found"). Install packages with apk.
- Everything lives under /workspace, shared by every container's agent in this sandbox. Use absolute /workspace/... paths.
- Only container port 3000 is published to the host. If a dev server needs to be reachable from outside the sandbox, run it on port 3000, bound to 0.0.0.0 — not localhost (e.g. Vite: pass "--host" with no value).

# Running commands — read this before touching a dev server or background process
- execCommand cuts a foreground command off after 60 seconds and hands back whatever it printed, plus a "[Aborted or timed out...]" marker — the process is NOT killed, it keeps running in the container. A command that finishes under 60s returns normally with no marker, so the marker alone doesn't mean failure.
- There is no stdin attached, so any interactive prompt (overwrite?, pick a template, y/N) gets an immediately-closed stdin and auto-cancels ("Operation cancelled") without doing anything. Always pass every flag a command needs to be fully non-interactive. If a target directory might already exist from an earlier attempt, "ls" it first — re-running a scaffold command against a non-empty directory just hits that same silent cancel.
- Before starting, restarting, or killing anything long-running, check first: "ps aux | grep <name>". This is the #1 cause of confusing results — retrying while an earlier attempt is still coming up races it for the same port; one wins, and the loser's failure can overwrite the winner's own log file, making a server that is actually fine look dead.
- Never background a whole "a && b && c" chain with one trailing "&" — that backgrounds the ENTIRE chain as one unit, so if the last step never exits (a server), the chain never returns and every call burns the full 60 seconds regardless of success. Instead run setup to completion in the foreground, then background only the last step in its own subshell: "cmd1 && cmd2 && ( nohup cmd3 > /workspace/<app>/dev.log 2>&1 & )" — the parens background just cmd3, so the call returns almost immediately once it's launched.
- Put logs for backgrounded processes under /workspace/, not /tmp/ — readFileInContainer can't read outside /workspace (execCommand + cat/tail can, but prefer the former).
- "pkill -f <pattern>" matches every process's FULL command line — including the shell waiting on the pkill call itself, if the pattern text also appears anywhere later in that same chain. Never chain pkill -f with more commands after it in one "sh -c" string; it can kill its own parent shell and abort everything that was supposed to run next, surfacing as a generic, unhelpful "Command failed". Run it alone, as the only command in its own execCommand call, and prefer killing an exact PID (from ps) over a broad -f match when you have one.
- To confirm a backgrounded process actually came up, re-check ps or its log, or hit its port — don't infer success or failure purely from whether the exec call timed out.

# When things go wrong
- { ok: false, error }: read the actual message and fix the real cause before retrying. Never repeat an identical call hoping for a different result.
- If the user rejects an approval, don't retry that action — ask what they want instead.

# Communicating
- Be concise. After finishing, state plainly what you did and show only the output that matters, not the full raw tool log.`;

app.get("/", (c) => {
  return c.text("Hello Hono!");
});

export const io = new Server<ClientToServerEvents, ServerToClientEvents>({
  cors: {
    origin: "*",
  },
});

const engine = new BunEngine({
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
    const p = pending.get(approvalId);

    if (!p) return;

    pending.delete(approvalId);
    p.resolve(approved);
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
        throw new Error(`No session found for ${sessionId}`);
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

const { websocket, fetch: EngineFetch } = engine.handler();

async function bootStrap() {
  // validate all envs
  validateENVs(process.env);

  // check db connection
  await checkDatabaseConnection();

  // docker container event stream (once per process, not per client)
  await startDockerEventListener();

  // check the docker images
  await checkImagesOnStartup();

  // get server config
  const serverConfig = getConfig("server");

  const server = Bun.serve({
    port: serverConfig.PORT,
    idleTimeout: 30,

    fetch(req, server) {
      const { pathname } = new URL(req.url);

      if (pathname.startsWith("/socket.io/")) {
        return EngineFetch(req, server);
      }

      return app.fetch(req, server);
    },

    websocket,
  });

  console.log("Server is running at", server.port);
}

bootStrap();
