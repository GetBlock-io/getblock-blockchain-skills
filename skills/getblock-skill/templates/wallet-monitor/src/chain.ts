import { createPublicClient, http, parseAbiItem, parseUnits, TransactionReceiptNotFoundError } from "viem";
import { mainnet } from "viem/chains";
import { ETH, TOKEN_CONTRACTS, tokenAt, type Asset } from "./assets.js";
import { config } from "./config.js";

/** One movement of funds. It has the same id whether it came from the webhook or from a scan. */
export interface Movement {
  id: string;
  tx: string;
  block: number;
  asset: Asset;
  from: string;
  to: string;
  amount: bigint;
}

export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const client = createPublicClient({ chain: mainnet, transport: http(config.rpcUrl, { timeout: 15_000 }) });

const MAX_RANGE = 1_500; // blocks in one eth_getLogs call
const MAX_WALLETS = 500;

/** `raw` is a log for a token transfer, and the transaction itself for an ETH transfer. */
export interface RawLog {
  address: string; topics: readonly string[]; data: string;
  transactionHash: string | null; blockHash: string | null; blockNumber: string | bigint | null; logIndex: string | number | null;
}
export interface RawTransaction {
  hash: string; from: string; to: string | null; value: string; blockHash: string; blockNumber: string;
}

/** Returns null for anything not in the asset list, and for amounts below its minimum. */
export function toMovement(raw: RawLog | RawTransaction): Movement | null {
  const movement = "topics" in raw ? fromLog(raw) : fromTransaction(raw);
  return movement && movement.amount > 0n && movement.amount >= parseUnits(movement.asset.minimum, movement.asset.decimals) ? movement : null;
}

function fromLog(log: RawLog): Movement | null {
  const asset = tokenAt(log.address);
  const [topic, from, to] = log.topics;
  if (!asset || topic !== TRANSFER_TOPIC || !from || !to) return null;
  return {
    id: `${log.blockHash}:${Number(log.logIndex)}`.toLowerCase(),
    tx: String(log.transactionHash).toLowerCase(), block: Number(log.blockNumber), asset, amount: BigInt(log.data),
    from: `0x${from.slice(26)}`.toLowerCase(), to: `0x${to.slice(26)}`.toLowerCase(),
  };
}

function fromTransaction(tx: RawTransaction): Movement | null {
  if (!ETH || !tx.to) return null;
  return {
    id: `${tx.blockHash}:${tx.hash}`.toLowerCase(),
    tx: tx.hash.toLowerCase(), block: Number(tx.blockNumber), asset: ETH, amount: BigInt(tx.value),
    from: tx.from.toLowerCase(), to: tx.to.toLowerCase(),
  };
}

export const getHead = async () => Number(await client.getBlockNumber({ cacheTime: 0 }));
export const getChainId = () => client.getChainId();

/** A failed transaction is still in a block, but its ETH did not move. Null: not found (yet). */
export async function succeeded(tx: string): Promise<boolean | null> {
  try {
    return (await client.getTransactionReceipt({ hash: tx as `0x${string}` })).status === "success";
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  }
}

export async function isContract(address: string): Promise<boolean> {
  const code = await client.getCode({ address: address as `0x${string}` });
  return code !== undefined && !code.startsWith("0xef0100"); // that prefix is a normal wallet with EIP-7702 code
}

/** Every listed token transfer to or from these wallets in a block range. */
export async function scanTokens(wallets: string[], from: number, to: number): Promise<Movement[]> {
  const found = new Map<string, Movement>();
  if (TOKEN_CONTRACTS.length === 0) return [];
  for (let start = from; start <= to; start += MAX_RANGE) {
    for (let i = 0; i < wallets.length; i += MAX_WALLETS) {
      const group = wallets.slice(i, i + MAX_WALLETS) as `0x${string}`[];
      for (const args of [{ from: group }, { to: group }]) {
        const logs = await client.getLogs({
          address: TOKEN_CONTRACTS, event: transferEvent, args,
          fromBlock: BigInt(start), toBlock: BigInt(Math.min(start + MAX_RANGE - 1, to)),
        });
        for (const log of logs) {
          const movement = toMovement(log);
          if (movement) found.set(movement.id, movement);
        }
      }
    }
  }
  return [...found.values()];
}
