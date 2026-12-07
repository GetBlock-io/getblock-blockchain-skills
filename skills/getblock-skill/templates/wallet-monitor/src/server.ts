import { createServer, type IncomingMessage, type Server } from "node:http";
import { config, safeMessage } from "./config.js";
import type { Monitor } from "./monitor.js";
import { verifySignature } from "./signature.js";

const MAX_BODY = 1_000_000;

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("body is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function route(monitor: Monitor, request: IncomingMessage): Promise<[status: number, body: unknown]> {
  const action = `${request.method} ${new URL(request.url ?? "/", "http://localhost").pathname}`;
  if (action === "GET /health") {
    const health = monitor.health();
    return [health.ok ? 200 : 503, health];
  }
  if (action !== "POST /webhooks/getblock") return [404, { error: "not found" }];

  const body = await readBody(request); // the raw bytes are what was signed
  const result = verifySignature(String(request.headers["x-getblock-signature"] ?? ""), body, config.webhookSecrets);
  if (result !== "ok") return [401, { error: result }];
  monitor.receive(body.toString());
  void monitor.process().catch((error) => console.error(safeMessage(error)));
  return [200, { ok: true }];
}

export function startServer(monitor: Monitor, port = config.port): Promise<Server> {
  const server = createServer(async (request, response) => {
    let reply: [number, unknown];
    try {
      reply = await route(monitor, request);
    } catch (error) {
      console.error(safeMessage(error));
      reply = [500, { error: "internal error" }]; // GetBlock retries a webhook that gets this
    }
    response.writeHead(reply[0], { "Content-Type": "application/json" }).end(JSON.stringify(reply[1]));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
