"use client";

import { Layout } from "antd";
import type { FC, ReactNode } from "react";

import ManagementHeader from "./Header";

const AdminLayout: FC<{ children: ReactNode }> = ({ children }) => (
  <>
    <ManagementHeader />
    <Layout.Content>{children}</Layout.Content>
  </>
);

export default AdminLayout;
