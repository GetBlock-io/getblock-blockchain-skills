import { existsSync } from "node:fs";
import type { State } from "./state.js";
import type { Order } from "./strategy.js";

export interface Limits {
  maxOrder: number;
  maxPosition: number;
  staleMs: number;
}

export function positionAfter(order: Order, state: State): number {
  return state.position + (order.side === "buy" ? order.size : -order.size);
}

export class Risk {
  constructor(private readonly limits: Limits, private readonly killFile: string) {}

  get killed(): boolean {
    return existsSync(this.killFile);
  }

  isStale(state: State, now = Date.now()): boolean {
    return !(state.price && now - state.price.at <= this.limits.staleMs);
  }

  /** Returns the reason to reject an order, or null to allow it. When in doubt, it rejects. */
  reject(order: Order, state: State, now = Date.now()): string | null {
    if (this.killed) return "kill switch is on";
    if (!state.ready) return "data feed is not ready";
    if (this.isStale(state, now)) return "data is stale";
    if (!(order.size > 0 && order.size <= this.limits.maxOrder)) return "order is too large";
    if (!(Math.abs(positionAfter(order, state)) <= this.limits.maxPosition)) return "position is too large";
    return null;
  }
}
