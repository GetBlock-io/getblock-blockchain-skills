/**
 * What to alert on, and the smallest amount worth an alert. Any other token is ignored, which
 * keeps spam and fake tokens out. Always set a minimum: scammers send tiny transfers so that
 * their address shows up in your history.
 *
 * After adding a token, run `npm run check`: it compares this list with the contracts on-chain.
 * Then run `npm run webhook -- create <url>` again.
 */
export interface Asset {
  symbol: string;
  decimals: number;
  minimum: string;
  /** Lower case. Leave it out for ETH. */
  contract?: `0x${string}`;
}

export const ASSETS: Asset[] = [
  { symbol: "ETH", decimals: 18, minimum: "0.001" },
  { symbol: "USDC", decimals: 6, minimum: "1", contract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48" },
  { symbol: "USDT", decimals: 6, minimum: "1", contract: "0xdac17f958d2ee523a2206206994597c13d831ec7" },
];

export const TOKEN_CONTRACTS = ASSETS.flatMap((asset) => asset.contract ?? []);
export const ETH = ASSETS.find((asset) => !asset.contract);
export const tokenAt = (contract: string) => ASSETS.find((asset) => asset.contract === contract.toLowerCase());
