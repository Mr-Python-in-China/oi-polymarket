"use client";

import { faList, faUser } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Layout } from "antd";
import type { ReactNode } from "react";
import { NavLink, useMatch } from "react-router";

import { Brand } from "~/market/art";

import "./header.css";

interface NavItem {
  key: string | number;
  to: string;
  icon: ReactNode;
  label: string;
  isActive?: boolean;
}

function HeaderTemplate({ items }: { items: NavItem[] }) {
  return (
    <Layout.Header className="appHeader">
      <Brand />
      <nav>
        {items.map((item) => (
          <NavLink
            key={item.key}
            to={item.to}
            className={({ isActive, isPending }) =>
              isActive || isPending || item.isActive ? "active" : undefined
            }
          >
            {item.icon}
            {item.label}
          </NavLink>
        ))}
      </nav>
    </Layout.Header>
  );
}

export default function Header() {
  const managingMarket = useMatch("/admin/market/:marketId/manage");
  return (
    <HeaderTemplate
      items={[
        {
          key: "user management",
          to: "/admin/users",
          icon: <FontAwesomeIcon icon={faUser} />,
          label: "用户管理",
        },
        {
          key: "market management",
          to: "/admin/markets",
          icon: <FontAwesomeIcon icon={faList} />,
          label: "市场管理",
          isActive: !!managingMarket,
        },
      ]}
    />
  );
}
