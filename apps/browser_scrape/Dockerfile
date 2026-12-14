# Sample image for the browser_scrape agent (test build via buildScraperImage).
FROM oven/bun:1

WORKDIR /app

# Install runtime deps only. devDependencies include workspace:* packages
# (@repo/shared, @repo/typescript-config) that don't exist in this build
# context, so --production skips them.
COPY package.json ./
RUN bun install --production

# Chromium + its system libraries for Playwright.
RUN bunx playwright install --with-deps chromium

COPY src ./src

# Smoke check: the image can launch headless Chromium.
RUN bun -e 'import { chromium } from "playwright"; const b = await chromium.launch(); console.log("chromium", b.version()); await b.close();'

# createContainer overrides this with `sleep infinity`; kept for standalone runs.
CMD ["sleep", "infinity"]
