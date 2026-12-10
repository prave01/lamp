import { Agent, tool } from "@openai/agents";
import OpenAI from "openai";

// The another thing is we need to pass the api key to this
// OpenAI instance without passing through the builder agent

const client = new OpenAI({});

const agent = new Agent({
  name: "",
});
