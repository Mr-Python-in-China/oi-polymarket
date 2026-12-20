import { NavLink } from "react-router";

import { Brand, Icon } from "~/market/art";

import "./management.css";

export default function ManagementHeader({
  refresh,
  busy,
}: {
  refresh: () => void;
  busy: boolean;
}) {
  return (
    <header className="managementHeader">
      <Brand />
      <nav aria-label="管理导航">
        <NavLink to="/admin/markets">
          <Icon name="list" />
          市场管理
        </NavLink>
        <NavLink to="/admin/users">
          <Icon name="user" />
          用户管理
        </NavLink>
        <NavLink to="/admin/market/create">
          <Icon name="plus" />
          创建市场
        </NavLink>
        <button type="button" onClick={refresh} disabled={busy}>
          刷新
        </button>
      </nav>
    </header>
  );
}
