import { startServer } from "./index.js";

const DEFAULT_PORT = 1034;

async function main(): Promise<void> {
  const host = process.env.SHUMI_HOST?.trim() || "0.0.0.0";
  const requestedPort = process.env.SHUMI_PORT;
  const port = requestedPort ? Number.parseInt(requestedPort, 10) : DEFAULT_PORT;

  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid port: ${requestedPort}`);
  }

  const starting = startServer({ host, port });
  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.info(`Stopping Shumi (${signal})`);
    // Leave headroom before Docker's default 10-second SIGKILL.
    const deadline = setTimeout(() => {
      console.error("Shutdown exceeded 8 seconds");
      process.exit(1);
    }, 8000);
    try {
      await (await starting).close();
      console.info("Shumi stopped");
    } catch (error) {
      console.error("Shutdown failed", error);
      process.exitCode = 1;
    } finally { clearTimeout(deadline); }
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  const server = await starting;

  console.log(`shumi listening on http://${server.host}:${server.port}`);
}

main().catch((error: unknown) => {
  console.error("Failed to start shumi");
  console.error(error);
  process.exitCode = 1;
});
