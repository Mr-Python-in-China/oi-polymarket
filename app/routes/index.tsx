import MarketHome from "~/market/home/MarketHome";
import { readPublicBook } from "~/market/publicBook";
export async function ServerComponent() {
  return <MarketHome initial={await readPublicBook()} />;
}
