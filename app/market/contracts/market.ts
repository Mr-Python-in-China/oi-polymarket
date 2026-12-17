import type { Book, Bounds, Order, Side, Standing, Structure } from "./book";

export type Query =
  | { kind: "manage" }
  | { kind: "standings" }
  | { kind: "history"; event?: string; before?: string }
  | { kind: "receipt"; key: string };
export type Action = (
  | {
      kind: "edit";
      event: string;
      title: string;
      description: string;
      subject?: string;
      choices: { id: string; title: string }[];
    }
  | { kind: "setHidden"; event: string; hidden: boolean }
  | {
      kind: "order";
      event: string;
      choice: string;
      side: Side;
      price: number;
      quantity: number;
    }
  | { kind: "set"; event: string; quantity: number }
  | { kind: "cancel"; id: string }
  | { kind: "cancelAll"; event: string }
  | { kind: "preference"; event?: string; enabled: boolean | null }
  | { kind: "resolveValue"; event: string; value: number }
  | { kind: "settle"; event: string; choice: string }
  | {
      kind: "create";
      structure?: Structure;
      bounds?: Bounds;
      category: string;
      title: string;
      description: string;
      deadline: number;
      examAt?: number;
      choices: string[];
    }
) & { key?: string };
export type ResponseData = {
  book?: Book;
  checkedAt?: number;
  committed?: boolean;
  uncertain?: boolean;
  found?: boolean;
  standings?: Standing[];
  history?: Order[];
  more?: boolean;
  error?: string;
  message?: string;
  created?: string;
};
export type Execute = (command?: Action | Query) => Promise<ResponseData>;
