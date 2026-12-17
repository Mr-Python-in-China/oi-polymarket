import ManageEventsPage from "~/market/components/management/ManageEventsPage";
import { readBook } from "~/market/server/queries/book";

export async function ServerComponent() {
  return <ManageEventsPage initial={await readBook(true)} />;
}
