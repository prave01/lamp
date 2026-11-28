import {
  createAgentContainer,
  execCommand,
  listSessionAgents,
  listSessionContainers,
  readFileInContainer,
  writeFileInContainer,
} from "./container_tools/tools";
import { createSandbox } from "./sandbox_tools/tools";
import { getUserFocusingSession } from "./session_tools/tools.session";

export const ToolRegistry = {
  createSandbox,
  getUserFocusingSession,
  createAgentContainer,
  execCommand,
  listSessionAgents,
  listSessionContainers,
  readFileInContainer,
  writeFileInContainer,
};

export const allowedList: Record<keyof typeof ToolRegistry, "core" | "false"> =
  {
    createSandbox: "core",
    getUserFocusingSession: "core",
    createAgentContainer: "core",
    execCommand: "core",
    listSessionAgents: "core",
    listSessionContainers: "core",
    readFileInContainer: "core",
    writeFileInContainer: "core",
  };
