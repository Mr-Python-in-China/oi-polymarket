"use client";

import { App, ConfigProvider, Layout } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { ReactNode } from "react";
import { Link } from "react-router";

export function DesignProvider({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        cssVar: {},
        components: {
          Layout: {
            headerBg: "inherit",
            bodyBg: "inherit",
            footerBg: "inherit",
          },
        },
      }}
    >
      <App>{children}</App>
    </ConfigProvider>
  );
}

export function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <Layout className="siteFrame">
      <div className="siteContent">{children}</div>
      <Layout.Footer className="siteFooter">
        <div>
          <Link to="/">Spinach OI</Link>
        </div>
      </Layout.Footer>
    </Layout>
  );
}
