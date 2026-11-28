import z from "zod";
import { defineTool } from "../tools.helpers";
import { db } from "../../../db/index";
import { errMessage } from "../../../sandbox/container/container.helpers";

export const getUserFocusingSession = defineTool({
  name: "getUserFocusingSession",
  description:
    "Get the information about the current focusing session by the user",
  inputSchema: z.object().describe("Don't pass any arguments"),
  execute: async () => {
    try {
      const result = await db.query.sessionTable.findFirst({
        where: {
          focus: "active",
        },
      });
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
