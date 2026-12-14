import {
  createAgentContainer,
  execCommand,
  getAvailableAgentImages,
  listSandboxContainers,
  listSessionAgents,
  listSessionContainers,
  readFileInContainer,
  removeAgentContainer,
  startAgentContainer,
  stopAgentContainer,
  writeFileInContainer,
} from "./container/container.tools";
import { createSandbox } from "./sandbox/sandbox.tools";
import { getUserFocusingSession } from "./session/session.tools";

export const ToolRegistry = {
  createSandbox,
  getUserFocusingSession,
  createAgentContainer,
  getAvailableAgentImages,
  execCommand,
  listSessionAgents,
  listSessionContainers,
  listSandboxContainers,
  startAgentContainer,
  stopAgentContainer,
  removeAgentContainer,
  readFileInContainer,
  writeFileInContainer,
};

export const allowedList: Record<keyof typeof ToolRegistry, "core" | "false"> =
  {
    createSandbox: "core",
    getUserFocusingSession: "core",
    createAgentContainer: "core",
    getAvailableAgentImages: "core",
    execCommand: "core",
    listSessionAgents: "core",
    listSessionContainers: "core",
    listSandboxContainers: "core",
    startAgentContainer: "core",
    stopAgentContainer: "core",
    removeAgentContainer: "core",
    readFileInContainer: "core",
    writeFileInContainer: "core",
  };
