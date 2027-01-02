import { redirect } from "react-router";

import { getUser } from "~/auth/server/getUser";
import PortfolioPage from "~/market/portfolio/PortfolioPage";
import { readPublicBook } from "~/market/publicBook";

export async function loader() {
  if (!(await getUser())) throw redirect("/login?redirectTo=%2Fprofile");
}

export async function ServerComponent() {
  return <PortfolioPage initial={await readPublicBook()} />;
}
