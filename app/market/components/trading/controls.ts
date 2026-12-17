import type { Book } from "~/market/contracts/book";
import type { Action, Execute } from "~/market/contracts/market";

export type TradingControls = {
  send: (action: Action) => Promise<boolean>;
  busy: boolean;
};
export type TradingProps = TradingControls & { book: Book };
export type TradingActions = TradingControls & { execute: Execute };
