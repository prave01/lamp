import { getConfig, validateENVs } from "./config";
import { checkDatabaseConnection } from "./db";
import { startDockerEventListener } from "./sandbox/container/container.events";
import { checkImagesOnStartup } from "./sandbox/image/image.docker";
import { app } from "./server/http";
import { engine } from "./server/socket";

const { websocket, fetch: EngineFetch } = engine.handler();

async function bootStrap() {
  // validate all envs
  validateENVs(process.env);

  // check db connection
  await checkDatabaseConnection();

  // docker container event stream (once per process, not per client)
  await startDockerEventListener();

  // check the docker images
  await checkImagesOnStartup();

  // get server config
  const serverConfig = getConfig("server");

  const server = Bun.serve({
    port: serverConfig.PORT,
    idleTimeout: 30,

    fetch(req, server) {
      const { pathname } = new URL(req.url);

      if (pathname.startsWith("/socket.io/")) {
        return EngineFetch(req, server);
      }

      return app.fetch(req, server);
    },

    websocket,
  });

  console.log("Server is running at", server.port);
}

bootStrap();
