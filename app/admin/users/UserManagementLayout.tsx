"use client";

import { Tabs } from "antd";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import "./UserManagementLayout.css";

export default function UserManagementLayout({
  view,
  children,
}: {
  view: "users" | "history";
  children: ReactNode;
}) {
  const navigate = useNavigate();

  return (
    <main className="userAdmin">
      <div className="userHeading">
        <h1 tabIndex={-1} id="user-admin-title">
          用户管理
        </h1>
      </div>
      <Tabs
        activeKey={view}
        onChange={(view) => {
          void navigate(
            view === "history"
              ? "/admin/users?view=history"
              : "/admin/users?view=users",
          );
        }}
        items={[
          { key: "users", label: "用户列表" },
          { key: "history", label: "授权记录" },
        ]}
      />
      {children}
    </main>
  );
}
