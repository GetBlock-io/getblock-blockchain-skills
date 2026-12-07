import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || value.includes("<")) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

function number(name: string, fallback: number, minimum = 1): number {
  const value = Number(process.env[name] || fallback);
  if (!Number.isFinite(value) || value < minimum) throw new Error(`${name} must be a number, ${minimum} or higher.`);
  return value;
}

const dataSource = process.env.DATA_SOURCE || "market-data";
if (dataSource !== "market-data" && dataSource !== "rpc") {
  throw new Error('DATA_SOURCE must be "market-data" or "rpc".');
}
const usesRpcFeed = dataSource === "rpc";

export const config = {
  /** Where prices come from. Simulation always uses the RPC endpoint. */
  dataSource: dataSource as "market-data" | "rpc",
  rpcUrl: required("GETBLOCK_RPC_URL"),

  /** Used only by the source that needs them. */
  marketDataUrl: process.env.MARKET_DATA_URL || "wss://stream.eu-central-1.getblock.io/v1/solana-mainnet/stream",
  marketDataKey: usesRpcFeed ? "" : required("GETBLOCK_MARKET_DATA_API_KEY"),
  wsUrl: usesRpcFeed ? required("GETBLOCK_WS_URL") : "",
  pool: usesRpcFeed ? required("POOL_ADDRESS") : "",

  baseMint: required("BASE_MINT"),
  quoteMint: required("QUOTE_MINT"),

  /** A funded PUBLIC address. Used only as the fee payer in simulations. */
  simulationPayer: required("SIMULATION_PAYER"),

  /** Minimum time between prices. With the rpc source, each price is a billed call. */
  priceIntervalMs: Math.round(number("PRICE_INTERVAL_MS", usesRpcFeed ? 10_000 : 1_000)),

  /** Stops the app at this estimated shared-node CU use per run. 0 turns it off. */
  cuBudget: number("CU_BUDGET", 1_000_000, 0),

  /** Order and position sizes are in the quote token (USDC by default). */
  limits: {
    maxOrder: number("MAX_ORDER", 100),
    maxPosition: number("MAX_POSITION", 300),
    staleMs: number("STALE_MS", 30_000),
  },

  /** While this file exists, every order is rejected. */
  killFile: "KILL",
  port: number("PORT", 8787),
};
