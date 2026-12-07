import type { Price } from "./feeds/feed.js";

export interface State {
  /** False while the feed is disconnected or catching up. */
  ready: boolean;
  price?: Price;
  /** Paper position, in the quote token. */
  position: number;
}
