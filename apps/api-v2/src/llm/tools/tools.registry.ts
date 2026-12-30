import {
  createAgentContainer,
  execCommand,
  getAvailableAgentImages,
  listSandboxContainers,
  listSessionContainers,
  readFileInContainer,
  removeAgentContainer,
  startAgentContainer,
  stopAgentContainer,
  writeFileInContainer,
} from "./container/container.tools";
import { createSandbox, getSandboxDetails } from "./sandbox/sandbox.tools";

export const ToolRegistry = {
  createSandbox,
  getSandboxDetails,
  createAgentContainer,
  getAvailableAgentImages,
  execCommand,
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
    getSandboxDetails: "core",
    createAgentContainer: "core",
    getAvailableAgentImages: "core",
    execCommand: "core",
    listSessionContainers: "core",
    listSandboxContainers: "core",
    startAgentContainer: "core",
    stopAgentContainer: "core",
    removeAgentContainer: "core",
    readFileInContainer: "core",
    writeFileInContainer: "core",
  };
