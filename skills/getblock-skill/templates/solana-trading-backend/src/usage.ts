/** Solana's base rate on GetBlock shared nodes. Some methods cost more. */
const CU_PER_UNIT = 50;

/**
 * Estimates shared-node Compute Units used by this process: every RPC call, and every event
 * on an RPC WebSocket. Solana Market Data is a separate subscription and is not counted.
 */
export const usage = {
  units: 0,
  get cu(): number {
    return this.units * CU_PER_UNIT;
  },
};
