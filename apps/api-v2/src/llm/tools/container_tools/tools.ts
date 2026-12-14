import z from "zod";
import { portKey } from "../../../constants";
import { db } from "../../../db";
import { containerTable } from "../../../db/schema/core.schema";
import {
  getContainersBySandboxId,
  getContainersBySessionId,
} from "../../../libs/db";
import {
  createContainer,
  execInContainer,
  getAvailableImages,
  readContainerFile,
  removeContainer,
  startContainer,
  stopContainer,
  writeContainerFile,
} from "../../../sandbox/container/container.docker";
import {
  ContainerError,
  errMessage,
} from "../../../sandbox/container/container.helpers";
import { defineTool } from "../tools.helpers";

export const getAvailableAgentImages = defineTool({
  name: "getAvailableAgentImages",
  description:
    "Lists the Docker images the core agent is allowed to use that are also pulled and available on this host. Call this before createAgentContainer to pick a valid image.",
  inputSchema: z.object({}),
  execute: async () => {
    try {
      const images = await getAvailableImages("core");
      return { ok: true, output: JSON.stringify(images) };
    } catch (err) {
      return { ok: false, output: errMessage(err) };
    }
  },
});

export const createAgentContainer = defineTool({
  name: "createAgentContainer",
  description: "Create agent container inside the sandbox",
  inputSchema: z.object({
    sandboxId: z
      .string()
      .describe(
        "ID of the sandbox (the Docker network) the container will join.",
      ),
    name: z
      .string()
      .describe(
        "Unique container name, e.g. 'agent-<agentId>'. Other containers on the same network reach it by this name.",
      ),
    isAgentLooking: z.boolean().describe("Mark this to true when you "),

    image: z
      .string()
      .describe(
        "Get the image list by using the getAvailableAgentImages tool and pass one of the returned images",
      ),
  }),
  execute: async ({ name, sandboxId, image }, ctx) => {
    const container = await createContainer(sandboxId, name, image);

    try {
      await db
        .insert(containerTable)
        .values({ id: container.id, sandboxId, name });

      await container.start();

      ctx?.socket.emit("server:container:created", {
        id: container.id,
        name,
        sandboxId,
        status: "created",
      });

      const info = await container.inspect();
      const hostPort = Number(
        info.NetworkSettings.Ports[portKey]?.[0]?.HostPort,
      );
      if (!hostPort) throw new Error("Docker did not assign a host port");

      const output = JSON.stringify({
        containerId: container.id,
        name,
        hostPort,
      });

      return { ok: true, output };
    } catch (err) {
      await container.remove({ force: true }).catch(() => {});

      return {
        ok: false,
        output: err instanceof Error ? err.message : String(err),
      };
    }
  },
});

export const execCommand = defineTool({
  name: "execCommand",
  description: `Execute the command that you want to run inside the container.

Foreground commands are cut off after 60 seconds: you get back whatever
output was produced so far plus a "[Aborted or timed out...]" note, but the
process itself is NOT killed — it keeps running in the container after the
call returns.

This matters for anything long-running or that opens a port (dev servers,
watchers, etc.):
- Before starting or retrying one of these, check whether an old one is
  still around first (e.g. "ps aux | grep <name>"), otherwise the new
  process can collide on the same port as the still-running old one
  (especially with --strictPort).
- Don't just run a dev server in the foreground and wait — that burns the
  full 60 seconds for nothing every time. Run setup synchronously, then
  background only the final long-running step inside a subshell, e.g.
  ["sh", "-c", "npm install && ( nohup npm run dev > /workspace/<app>/dev.log 2>&1 & )"].
  Don't background a whole "a && b && c" chain with one trailing "&" — that
  backgrounds all of it, so a never-exiting last step keeps the call from
  returning. There's no "disown" here (busybox sh, not bash).
- Put the log file under /workspace/, not /tmp/ — reading it back requires
  readFileInContainer, which can't see outside /workspace.
- "pkill -f <pattern>" matches every process's full command line, including
  the shell waiting on the pkill call itself if that pattern text appears
  anywhere later in the same "&&" chain — it can kill its own parent and
  abort everything after it. Run it alone, as the only command in its own
  call.`,
  inputSchema: z.object({
    containerId: z.string().describe("Id of the container"),
    cmd: z.array(z.string()).describe("Array of command"),
  }),
  execute: async ({ containerId, cmd }, ctx) => {
    try {
      // Shares the run's single abort signal (set by runLoop; stopped by
      // either client:stop:exec or a disconnect) so stopping the run also
      // tears down a command that's mid-exec, plus a hard timeout.
      const signal = AbortSignal.any([
        ctx?.signal ?? new AbortController().signal,
        AbortSignal.timeout(60_000),
      ]);

      const result = await execInContainer(
        containerId,
        cmd,
        (text) => {
          ctx?.socket.emit("server:tool:exec:log", {
            callId: ctx.callId,
            text,
          });
        },
        signal,
      );

      console.log("Exec result output", result.output);

      ctx?.socket.emit("server:tool:exec:done", {
        callId: ctx.callId,
        output: result.output,
        exitCode: result.exitCode,
      });

      if (result.exitCode === 1) {
        throw new ContainerError(result.output, result.exitCode);
      }

      return {
        ok: !result.aborted,
        output: result.output,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);

      ctx?.socket.emit("server:tool:exec:done", {
        callId: ctx.callId,
        output: errMessage(err),
        exitCode: err instanceof ContainerError ? (err.exitCode ?? null) : null,
      });

      return {
        ok: false,
        output: msg,
      };
    }
  },
});

export const listSessionAgents = defineTool({
  name: "listSessionAgents",
  description: "Lists all the agent that were created during this session",
  inputSchema: z.object({
    sessionId: z
      .uuid()
      .describe(
        "Pass the sessionId to get the agents that this session contains",
      ),
  }),
  execute: async ({ sessionId }) => {
    const containers = await getContainersBySessionId(sessionId);

    if (!containers) {
      return {
        ok: false,
        output: `There is no sandbox for the session: ${sessionId}`,
      };
    }

    return {
      ok: true,
      output: JSON.stringify(containers),
    };
  },
});

export const listSessionContainers = defineTool({
  name: "listSessionContainers",
  description:
    "Lists all the containers running inside the sandbox for this session",
  inputSchema: z.object({
    sessionId: z
      .uuid()
      .describe(
        "Pass the sessionId to get the containers that this session contains",
      ),
  }),
  execute: async ({ sessionId }) => {
    const containers = await getContainersBySessionId(sessionId);

    if (!containers) {
      return {
        ok: false,
        output: `There is no sandbox for the session: ${sessionId}`,
      };
    }

    return {
      ok: true,
      output: JSON.stringify(containers),
    };
  },
});

export const listSandboxContainers = defineTool({
  name: "listSandboxContainers",
  description:
    "Lists all the containers (and their containerId) running inside a sandbox/network. Use this before removeAgentContainer to find the containerId to remove.",
  inputSchema: z.object({
    sandboxId: z
      .string()
      .describe("Pass the sandboxId to list the containers running in it"),
  }),
  execute: async ({ sandboxId }) => {
    const containers = await getContainersBySandboxId(sandboxId);

    return {
      ok: true,
      output: JSON.stringify(containers),
    };
  },
});

export const startAgentContainer = defineTool({
  name: "startAgentContainer",
  description:
    "Starts a container that was previously stopped (e.g. with stopAgentContainer). Not destructive, no approval needed.",
  inputSchema: z.object({
    containerId: z.string().describe("Id of the container to start"),
  }),
  execute: async ({ containerId }) => {
    try {
      const result = await startContainer(containerId);
      return {
        ok: true,
        output: JSON.stringify(result),
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});

export const stopAgentContainer = defineTool({
  name: "stopAgentContainer",
  description:
    "Stops a running container without removing it. Its filesystem and its sandbox/network are left in place, so it stays around for listSandboxContainers/listSessionContainers and can be targeted again later (e.g. with removeAgentContainer). Not destructive, no approval needed.",
  inputSchema: z.object({
    containerId: z.string().describe("Id of the container to stop"),
  }),
  execute: async ({ containerId }) => {
    try {
      const result = await stopContainer(containerId);
      return {
        ok: true,
        output: JSON.stringify(result),
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});

export const removeAgentContainer = defineTool({
  name: "removeAgentContainer",
  description:
    "Stops and removes a container by its containerId. If that was the last container in its sandbox, the sandbox/network is removed too. Destructive and irreversible — requires user approval (HITL) every time.",
  inputSchema: z.object({
    containerId: z.string().describe("Id of the container to remove"),
  }),
  execute: async ({ containerId }) => {
    try {
      const result = await removeContainer(containerId);
      return {
        ok: true,
        output: JSON.stringify(result),
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});

export const writeFileInContainer = defineTool({
  name: "writeFileInContainer",
  description: "Write the content to the file",
  inputSchema: z.object({
    containerId: z.string().describe("Id of the container"),
    content: z.string().describe("Content you want to write into that file"),
    path: z
      .string()
      .describe(
        "File path that starts with /workspace/ so it writes the file inside the workspace",
      ),
  }),
  execute: async ({ containerId, content, path }, ctx) => {
    try {
      const result = await writeContainerFile(
        containerId,
        content,
        path,
        ctx?.signal,
      );

      ctx?.socket.emit("server:file:changes", {
        path: result.path,
        content,
      });

      return {
        ok: true,
        output: result.path,
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});

export const readFileInContainer = defineTool({
  name: "readFileInContainer",
  description:
    "Read the content of a file inside the container's /workspace. Large files are truncated.",
  inputSchema: z.object({
    containerId: z.string().describe("Id of the container"),
    path: z
      .string()
      .describe(
        "File path that starts with /workspace/ so it reads the file inside the workspace",
      ),
  }),
  execute: async ({ containerId, path }, ctx) => {
    try {
      const content = await readContainerFile(containerId, path, ctx?.signal);
      return {
        ok: true,
        output: content,
      };
    } catch (err) {
      return {
        ok: false,
        output: errMessage(err),
      };
    }
  },
});

// build only if the image doesn't exist
// export const createScraperContainer = defineTool({
//   name: "createScraperContainer",
//   description: "Creates the scraping container",
//   inputSchema: z.object({
//     sandboxId: z
//       .string()
//       .describe("Pass the sandbox id of the current session"),
//     name: z.string().describe("Name for the scraping container"),
//     sessionId: z.string().describe("Id of the current session"),
//   }),
//   execute: async ({ sandboxId, name }) => {
//     try {
//       // check if image already exists
//       const images = await getAvailableImages("scraper");
//       const image = images.find((name) => name === "browser_scraper");
//       if (!image) throw new Error("Image doesn't exist");
//
//       const container = await createContainer(sandboxId, name, image);
//     } catch (err) {}
//   },
// });
