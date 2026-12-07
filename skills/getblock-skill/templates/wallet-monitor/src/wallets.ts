import { existsSync, readFileSync } from "node:fs";
import { isAddress } from "viem";
import { config } from "./config.js";

/** Address (lower case) to label. */
export type Wallets = Map<string, string>;

/** Reads the wallets: an address and an optional label on each line, # starts a comment. */
export function readWallets(file = config.walletFile): Wallets {
  if (!existsSync(file)) throw new Error(`${file} is missing. Add the wallets to watch, one per line.`);
  return parseWallets(readFileSync(file, "utf8"));
}

export function parseWallets(text: string): Wallets {
  const wallets: Wallets = new Map();
  for (const line of text.split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim()).filter(Boolean)) {
    const [address = "", ...label] = line.split(/\s+/);
    // isAddress also checks the capital letters, which catches most typing mistakes.
    if (!isAddress(address)) throw new Error(`Not a valid Ethereum address: ${address}`);
    wallets.set(address.toLowerCase(), label.join(" ") || short(address));
  }
  if (wallets.size === 0) throw new Error("There are no wallets to watch. Add them to wallets.txt, one per line.");
  return wallets;
}

export const short = (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`;
