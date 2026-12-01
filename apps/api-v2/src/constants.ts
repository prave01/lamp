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
export const ALLOWED_IMAGES = [
  "node:22-alpine",
  "mcr.microsoft.com/playwright:v1.49.0-noble",
  "my-scraper-runner:1.0.0", // your own image with runner.ts baked in
];
