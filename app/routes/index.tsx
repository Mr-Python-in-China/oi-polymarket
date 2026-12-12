import MarketHost from "~/market/MarketHost";
import { readBook } from "~/market/postgres";
export async function ServerComponent() {
  return <MarketHost initial={await readBook()} />;
}
