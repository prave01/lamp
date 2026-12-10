import { chromium } from "playwright";

// might need to make the agent to use multiple pages output for effective scraping

const browser = await chromium.launch();
const context = await browser.newContext();

export const page = await context.newPage();
