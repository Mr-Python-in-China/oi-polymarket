import MarketHost from "~/market/components/MarketHost";
import { readBook } from "~/market/server/queries/book";
export async function ServerComponent() {
  return <MarketHost initial={await readBook()} />;
}
