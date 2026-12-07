import { createPublicClient, http, parseAbiItem, TransactionReceiptNotFoundError } from "viem";
import { mainnet } from "viem/chains";
import { config, TOKENS, tokenAt, type Token } from "./config.js";

/** One token transfer. The same transfer has the same id from the webhook and from a scan. */
export interface Transfer {
  id: string;
  tx: string;
  block: number;
  token: Token;
  from: string;
  to: string;
  amount: bigint;
  /** Block time, in seconds. */
  time: number;
}

export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const client = createPublicClient({ chain: mainnet, transport: http(config.rpcUrl, { timeout: 15_000 }) });

const MAX_RANGE = 1_500; // blocks in one eth_getLogs call
const MAX_ADDRESSES = 500;

export interface RawLog {
  address: string;
  topics: readonly string[];
  data: string;
  blockHash: string | null;
  blockNumber: string | bigint | null;
  transactionHash: string | null;
  logIndex: string | number | null;
}

/** Returns null for anything that is not a USDC or USDT transfer with a value. */
export function toTransfer(log: RawLog, time: number): Transfer | null {
  if (!Array.isArray(log?.topics)) return null; // a plain ETH transfer has no topics
  const token = tokenAt(log.address);
  const [topic, from, to] = log.topics;
  if (!token || topic !== TRANSFER_TOPIC || !from || !to) return null;
  if (!log.blockHash || log.blockNumber === null || !log.transactionHash || log.logIndex === null) return null;
  const amount = BigInt(log.data);
  if (amount === 0n) return null; // anyone can send zero-value transfers
  return {
    id: `${log.blockHash}:${Number(log.logIndex)}`.toLowerCase(),
    tx: log.transactionHash.toLowerCase(),
    block: Number(log.blockNumber),
    token, amount, time,
    from: `0x${from.slice(26)}`.toLowerCase(),
    to: `0x${to.slice(26)}`.toLowerCase(),
  };
}

export const getHead = async () => Number(await client.getBlockNumber({ cacheTime: 0 }));
export const getChainId = () => client.getChainId();

async function blockTime(block: number): Promise<number> {
  return Number((await client.getBlock({ blockNumber: BigInt(block) })).timestamp);
}

/** Looks a transfer up on-chain. Null means it is not in the chain (any more). */
export async function findOnChain(tx: string, id: string): Promise<Transfer | null> {
  try {
    const receipt = await client.getTransactionReceipt({ hash: tx as `0x${string}` });
    const log = receipt.logs.find((l) => `${l.blockHash}:${l.logIndex}`.toLowerCase() === id);
    return log ? toTransfer(log, await blockTime(Number(receipt.blockNumber))) : null;
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  }
}

/** Every USDC and USDT transfer to these addresses in a block range. */
export async function scanTransfers(addresses: string[], from: number, to: number): Promise<Transfer[]> {
  const found: Transfer[] = [];
  for (let start = from; start <= to; start += MAX_RANGE) {
    for (let i = 0; i < addresses.length; i += MAX_ADDRESSES) {
      const logs = await client.getLogs({
        address: Object.values(TOKENS),
        event: transferEvent,
        args: { to: addresses.slice(i, i + MAX_ADDRESSES) as `0x${string}`[] },
        fromBlock: BigInt(start),
        toBlock: BigInt(Math.min(start + MAX_RANGE - 1, to)),
      });
      for (const log of logs) {
        const transfer = toTransfer(log, 0);
        if (transfer) found.push({ ...transfer, time: await blockTime(transfer.block) });
      }
    }
  }
  return found;
}

/** Error text without the endpoint URL, which contains the access token. */
export function safeMessage(error: unknown): string {
  const text = (error as { shortMessage?: string })?.shortMessage ?? (error instanceof Error ? error.message : String(error));
  const token = new URL(config.rpcUrl).pathname.replaceAll("/", "");
  return [token, config.apiKey, config.appKey, ...config.webhookSecrets]
    .filter(Boolean)
    .reduce((safe, secret) => safe.replaceAll(secret, "[hidden]"), text);
}
