import { existsSync, readFileSync } from "node:fs";
import { isAddress } from "viem";
import { config } from "./config.js";

/** Reads the receiving addresses: one per line, # starts a comment. */
export function readAddresses(file = config.addressFile): string[] {
  if (!existsSync(file)) throw new Error(`${file} is missing. Add your receiving addresses, one per line.`);
  return parseAddresses(readFileSync(file, "utf8"));
}

export function parseAddresses(text: string): string[] {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/#.*/, "").trim()).filter(Boolean);
  // isAddress also checks the capital letters, which catches most typing mistakes.
  const wrong = lines.find((line) => !isAddress(line));
  if (wrong) throw new Error(`Not a valid Ethereum address: ${wrong}`);
  const addresses = [...new Set(lines.map((line) => line.toLowerCase()))];
  if (addresses.length === 0) throw new Error("There are no receiving addresses. Add them to addresses.txt, one per line.");
  return addresses;
}
