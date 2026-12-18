import ManageMarketsPage from "~/components/ManageMarketsPage";
import { readBook } from "~/market/postgres";

export async function ServerComponent() {
  return <ManageMarketsPage initial={await readBook(true)} />;
}
