import ManageEventsPage from "~/components/ManageEventsPage";
import { readBook } from "~/market/postgres";

export async function ServerComponent() {
  return <ManageEventsPage initial={await readBook(true)} />;
}
