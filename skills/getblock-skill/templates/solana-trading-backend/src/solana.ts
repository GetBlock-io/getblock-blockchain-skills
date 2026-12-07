import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  createTransactionMessage,
  getAddressDecoder,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signature,
  type Address,
  type RpcTransport,
  type Signature,
} from "@solana/kit";
import { config } from "./config.js";
import { usage } from "./usage.js";

const RAYDIUM_AMM_V4 = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
// Byte positions in a Raydium AMM v4 pool account
const LAYOUT = { size: 752, baseVault: 336, quoteVault: 368, baseMint: 400, quoteMint: 432 };

const transport = createDefaultRpcTransport({ url: config.rpcUrl });
const countedTransport: RpcTransport = (request) => {
  usage.units++;
  return transport(request);
};
const rpc = createSolanaRpcFromTransport(countedTransport);

export interface ChainEvent {
  signature: string;
  slot: number;
}

export interface Pool {
  baseVault: Address;
  quoteVault: Address;
}

export async function getSlot(): Promise<number> {
  return Number(await rpc.getSlot({ commitment: "confirmed" }).send());
}

/** Confirms the pool on-chain. A subscription to a wrong address gives no error. */
export async function loadPool(): Promise<Pool> {
  const { value: account } = await rpc.getAccountInfo(address(config.pool), { encoding: "base64" }).send();
  if (!account) throw new Error(`POOL_ADDRESS ${config.pool} does not exist on this network.`);

  const data = Buffer.from(account.data[0], "base64");
  if (account.owner !== RAYDIUM_AMM_V4 || data.length !== LAYOUT.size) {
    throw new Error("POOL_ADDRESS is not a Raydium AMM v4 pool. Other pool types need their own decoder.");
  }
  const read = (at: number) => getAddressDecoder().decode(data.subarray(at, at + 32));
  if (read(LAYOUT.baseMint) !== config.baseMint || read(LAYOUT.quoteMint) !== config.quoteMint) {
    throw new Error("The pool's mints do not match BASE_MINT and QUOTE_MINT.");
  }
  return { baseVault: read(LAYOUT.baseVault), quoteVault: read(LAYOUT.quoteVault) };
}

/** Approximate price from the pool's two balances. Not an executable quote. */
export async function getPoolPrice(pool: Pool): Promise<{ price: number; slot: number }> {
  const { context, value } = await rpc
    .getMultipleAccounts([pool.baseVault, pool.quoteVault], { encoding: "base64", commitment: "confirmed" })
    .send();
  const [base, quote] = await Promise.all([
    toUnits(value[0]?.data[0], config.baseMint),
    toUnits(value[1]?.data[0], config.quoteMint),
  ]);
  const price = quote / base;
  if (!Number.isFinite(price) || price <= 0) throw new Error("Could not read a valid price from the pool.");
  return { price, slot: Number(context.slot) };
}

const decimals = new Map<string, number>();

async function toUnits(accountData: string | undefined, mint: string): Promise<number> {
  if (!accountData) throw new Error("A pool vault is missing.");
  if (!decimals.has(mint)) {
    const { value } = await rpc.getTokenSupply(address(mint)).send();
    decimals.set(mint, value.decimals);
  }
  // A token account stores its balance as a 64-bit integer at byte 64.
  return Number(Buffer.from(accountData, "base64").readBigUInt64LE(64)) / 10 ** decimals.get(mint)!;
}

/** Every event after `after`, oldest first. Throws if there are too many to recover. */
export async function getEventsSince(after: string): Promise<ChainEvent[]> {
  const events: ChainEvent[] = [];
  let before: Signature | undefined;
  for (let page = 0; page < 10; page++) {
    const batch = await rpc
      .getSignaturesForAddress(address(config.pool), {
        until: signature(after),
        limit: 1000,
        commitment: "confirmed",
        ...(before ? { before } : {}),
      })
      .send();
    events.push(...batch.map((item) => ({ signature: item.signature, slot: Number(item.slot) })));
    if (batch.length < 1000) return events.reverse();
    before = batch[batch.length - 1]!.signature;
  }
  throw new Error("Too many missed events to recover. Restart to begin from the current state.");
}

/**
 * PLACEHOLDER: simulates a 1-lamport transfer from the payer to itself, NOT a swap.
 * It proves that building and simulating work. A real swap needs a DEX integration.
 * Nothing is signed, so no private key is needed.
 */
export async function simulateOrder(): Promise<{ error: string | null; units: number }> {
  const payer = address(config.simulationPayer);
  const { value: blockhash } = await rpc.getLatestBlockhash().send();

  const data = Buffer.alloc(12);
  data.writeUInt32LE(2, 0); // System Program: transfer
  data.writeBigUInt64LE(1n, 4); // 1 lamport

  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstruction({
      programAddress: SYSTEM_PROGRAM,
      accounts: [
        { address: payer, role: AccountRole.WRITABLE_SIGNER },
        { address: payer, role: AccountRole.WRITABLE },
      ],
      data,
    }, m),
  );

  const { value } = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(compileTransaction(message)), {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
    })
    .send();
  const error = value.err
    ? JSON.stringify(value.err, (_, v) => (typeof v === "bigint" ? v.toString() : v))
    : null;
  return { error, units: Number(value.unitsConsumed ?? 0) };
}
