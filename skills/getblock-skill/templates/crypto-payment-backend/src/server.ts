import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { formatUnits, parseUnits } from "viem";
import { safeMessage } from "./chain.js";
import { config, DECIMALS, TOKENS, type Token } from "./config.js";
import { holdReason } from "./invoice-status.js";
import type { Payments } from "./payments.js";
import { verifySignature } from "./signature.js";
import type { Invoice } from "./store.js";

const MAX_BODY = 1_000_000;
type Reply = [status: number, body: unknown];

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

const hash = (text: string) => createHash("sha256").update(text).digest();
const hasAppKey = (request: IncomingMessage) =>
  config.appKey !== "" && timingSafeEqual(hash(request.headers.authorization ?? ""), hash(`Bearer ${config.appKey}`));

function view(payments: Payments, invoice: Invoice) {
  const { status, accepted } = payments.summary(invoice);
  const overpaid = accepted > invoice.amount ? accepted - invoice.amount : 0n;
  return {
    id: invoice.id,
    status,
    token: invoice.token,
    network: "ethereum",
    payTo: invoice.address,
    amount: formatUnits(invoice.amount, DECIMALS),
    accepted: formatUnits(accepted, DECIMALS),
    overpaid: formatUnits(overpaid, DECIMALS),
    expiresAt: new Date(invoice.expiresAt * 1000).toISOString(),
    transfers: payments.store.transfersTo(invoice.address).map((t) => ({
      tx: t.tx, token: t.token, from: t.from, amount: formatUnits(t.amount, DECIMALS), state: t.state,
      riskScore: t.score, held: t.state === "confirmed" ? holdReason(invoice, t) : null,
    })),
  };
}

function createInvoice(payments: Payments, body: Buffer): Reply {
  let input: { id?: unknown; token?: unknown; amount?: unknown } | null;
  try { input = JSON.parse(body.toString()); } catch { return [400, { error: "body is not valid JSON" }]; }
  const { id, token, amount } = input ?? {};
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) return [400, { error: "id: use 1 to 64 letters, digits, - or _" }];
  if (typeof token !== "string" || !Object.hasOwn(TOKENS, token)) return [400, { error: "token: use USDC or USDT" }];
  if (typeof amount !== "string" || !/^\d{1,12}(\.\d{1,6})?$/.test(amount) || parseUnits(amount, DECIMALS) === 0n) {
    return [400, { error: 'amount: use a text value such as "25.00", with up to 6 decimals' }];
  }
  const units = parseUnits(amount, DECIMALS);

  const existing = payments.store.invoice(id);
  if (existing) {
    const same = existing.token === token && existing.amount === units;
    return same ? [200, view(payments, existing)] : [409, { error: "this id was used for a different invoice" }];
  }
  const invoice = payments.createInvoice(id, token as Token, units);
  return invoice ? [201, view(payments, invoice)] : [503, { error: "no unused receiving addresses are left" }];
}

async function route(payments: Payments, request: IncomingMessage): Promise<Reply> {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const action = `${request.method} ${pathname}`;

  if (action === "GET /health") {
    const ok = Date.now() - payments.stats.lastScanAt < (config.scanMinutes * 2 + 1) * 60_000;
    return [ok ? 200 : 503, { ok, freeAddresses: payments.store.freeAddresses(), ...payments.stats }];
  }

  if (action === "POST /webhooks/getblock") {
    const body = await readBody(request); // the raw bytes are what was signed
    const result = verifySignature(String(request.headers["x-getblock-signature"] ?? ""), body, config.webhookSecrets);
    if (result !== "ok") return [401, { error: result }];
    payments.receive(body.toString());
    void payments.process().catch((error) => console.error(safeMessage(error)));
    return [200, { ok: true }];
  }

  if (!hasAppKey(request)) return [401, { error: "send Authorization: Bearer <APP_API_KEY>" }];
  if (action === "POST /invoices") return createInvoice(payments, await readBody(request));

  const match = /^\/invoices\/([\w-]{1,64})(?:\/(approve|rescreen))?$/.exec(pathname);
  const invoice = match && payments.store.invoice(match[1]!);
  if (!invoice) return [404, { error: "not found" }];
  if (request.method === "GET" && !match[2]) return [200, view(payments, invoice)];
  if (request.method === "POST" && match[2]) {
    await (match[2] === "approve" ? payments.approve(invoice) : payments.rescreen(invoice));
    return [200, view(payments, invoice)];
  }
  return [405, { error: "method not allowed" }];
}

export function startServer(payments: Payments, port = config.port): Promise<Server> {
  const server = createServer(async (request, response) => {
    let reply: Reply;
    try {
      reply = await route(payments, request);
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
