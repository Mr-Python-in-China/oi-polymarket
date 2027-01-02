import { LeaderboardPage } from "~/market/leaderboard/LeaderboardPage";
import { readPublicBook } from "~/market/publicBook";

export async function ServerComponent() {
  return <LeaderboardPage initial={await readPublicBook()} />;
}
