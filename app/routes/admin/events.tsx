import ManageEventsPage from "~/components/ManageEventsPage";
import { readBook } from "~/market/server/queries/book";

export async function ServerComponent() {
  return <ManageEventsPage initial={await readBook(true)} />;
}
