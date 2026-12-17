import { type Action, type Book, type Execute } from "~/market/types";

export type TradingControls = {
  send: (action: Action) => Promise<boolean>;
  busy: boolean;
};
export type TradingProps = TradingControls & { book: Book };
export type TradingActions = TradingControls & { execute: Execute };
