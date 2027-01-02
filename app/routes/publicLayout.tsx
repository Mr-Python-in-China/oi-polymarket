import { Outlet } from "react-router";

import { readPublicBook } from "~/market/publicBook";
import { PublicHeader } from "~/shared/ui/PublicHeader";

export async function ServerComponent() {
  return (
    <div className="public-page">
      <PublicHeader book={await readPublicBook()} />
      <Outlet />
    </div>
  );
}
