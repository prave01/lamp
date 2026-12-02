export const IGNORED = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  ".cache",
  ".DS_Store",
]);

export const WORKSPACE = "/workspace";

// docker - createContainer config
export const containerPort = 3000;
export const portKey = `${containerPort}/tcp`;

// allowed list of docker images from the host machine
export const AGENT_IMAGES = {
  core: ["node:22-alpine"],
  scraper: ["my-scraper-runner:0.0.0"],
} as const;

export type AvailableAgent = keyof typeof AGENT_IMAGES;
