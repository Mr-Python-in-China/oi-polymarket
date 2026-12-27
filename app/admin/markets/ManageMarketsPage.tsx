"use client";
import {
  faEye,
  faEyeSlash,
  faPen,
  faPlus,
  faSearch,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { App, Button, Form, Input, Select, Space, Table, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from "react-router";

import { setMarketHidden } from "~/admin/markets/server/mutations";
import { type MutationResult } from "~/market/types";
import { DateTime } from "~/shared/ui/DateTime";

import CreateMarketDrawer from "./CreateMarketDrawer";
import EditMarketDrawer from "./EditMarketDrawer";
import type { listMarkets } from "./server/queries";

import "./ManageMarketsPage.css";

const kinds = {
  single: "互斥选项",
  independent: "独立判断",
  numeric: "数值预测",
};
const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

type Directory = Awaited<ReturnType<typeof listMarkets>>;
function MarketFilters({
  filters,
  busy,
}: {
  filters: Directory["filters"];
  busy: boolean;
}) {
  const [, setParams] = useSearchParams();
  const [form] = Form.useForm<Directory["filters"]>();
  const { q, type, status, visibility } = filters;
  useEffect(() => {
    form.setFieldsValue({ q, type, status, visibility });
  }, [form, q, type, status, visibility]);
  return (
    <Form
      form={form}
      layout="vertical"
      className="marketFilters"
      aria-label="筛选市场"
      disabled={busy}
      initialValues={filters}
      onFinish={(values) => setParams(values)}
    >
      <Form.Item label="关键词" name="q">
        <Input allowClear maxLength={128} placeholder="搜索标题或描述" />
      </Form.Item>
      <Form.Item label="市场类型" name="type">
        <Select options={options({ all: "全部类型", ...kinds })} />
      </Form.Item>
      <Form.Item label="结算状态" name="status">
        <Select
          options={options({
            all: "全部状态",
            open: "未结算",
            settled: "已结算",
          })}
        />
      </Form.Item>
      <Form.Item label="可见性" name="visibility">
        <Select
          options={options({
            all: "全部可见性",
            public: "公开",
            hidden: "已隐藏",
          })}
        />
      </Form.Item>
      <div className="marketFilterActions">
        <Button
          htmlType="submit"
          type="primary"
          icon={<FontAwesomeIcon icon={faSearch} />}
        >
          查询
        </Button>
        <Button
          icon={<FontAwesomeIcon icon={faTrash} />}
          onClick={() => {
            form.setFieldsValue({
              q: "",
              type: "all",
              status: "all",
              visibility: "all",
            });
            setParams({});
          }}
        >
          重置
        </Button>
      </div>
    </Form>
  );
}

export default function ManageMarketsPage({ data }: { data: Directory }) {
  const { message, modal } = App.useApp();
  const [, setParams] = useSearchParams();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const active = useRef(false);
  const busy =
    saving || navigation.state !== "idle" || revalidator.state !== "idle";
  const send = async (apply: () => Promise<MutationResult>) => {
    if (active.current || busy) return false;
    active.current = true;
    setSaving(true);
    try {
      const result = await apply();
      if (!result.committed) {
        message.error(result.error);
        return false;
      }
      message.success(result.message);
      return true;
    } catch (e) {
      message.error("操作失败");
      console.error(
        "Failed to apply server function in ManageMarketsPage",
        e,
        apply,
      );
      return false;
    } finally {
      active.current = false;
      setSaving(false);
    }
  };
  return (
    <section className="marketDirectory">
      <div className="marketToolbar">
        <MarketFilters filters={data.filters} busy={busy} />
        <Button
          type="primary"
          icon={<FontAwesomeIcon icon={faPlus} />}
          disabled={busy}
          onClick={() => setCreating(true)}
        >
          新建市场
        </Button>
      </div>
      <Table
        size="middle"
        rowKey="id"
        loading={busy}
        dataSource={data.rows}
        scroll={{ x: 850 }}
        pagination={{
          showSizeChanger: false,
          showQuickJumper: true,
          current: data.page,
          pageSize: data.pageSize,
          total: data.total,
          showTotal: (total) => `共 ${total} 个市场`,
          onChange: (page) =>
            setParams({ ...data.filters, page: String(page) }),
        }}
        columns={[
          {
            title: "市场",
            render: (_, row) => (
              <>
                <strong>
                  {row.hidden ? (
                    row.title
                  ) : (
                    <Link to={`/market/${row.id}`}>{row.title}</Link>
                  )}
                </strong>
                <br />
                {row.category} · #{row.id}
              </>
            ),
          },
          {
            title: "类型",
            dataIndex: "kind",
            render: (kind: keyof typeof kinds) => kinds[kind],
          },
          {
            title: "截止时间",
            render: (_, row) => <DateTime value={row.deadline} />,
          },
          {
            title: "结算进度",
            render: (_, row) => (
              <Tag color={row.done === row.count ? "green" : "blue"}>
                {row.done}/{row.count} 已结算
              </Tag>
            ),
          },
          {
            title: "可见性",
            render: (_, row) => (row.hidden ? "已隐藏" : "公开"),
          },
          {
            title: "操作",
            width: 210,
            render: (_, row) => (
              <Space>
                <Button
                  disabled={busy}
                  icon={<FontAwesomeIcon icon={faPen} />}
                  onClick={() => {
                    setEdit(row.id);
                    setEditOpen(true);
                  }}
                >
                  编辑
                </Button>
                <Button
                  danger={!row.hidden}
                  icon={
                    <FontAwesomeIcon icon={row.hidden ? faEye : faEyeSlash} />
                  }
                  disabled={busy || row.done !== row.count}
                  onClick={() =>
                    modal.confirm({
                      title: row.hidden ? "恢复显示" : "隐藏市场",
                      content: `「${row.title}」${row.hidden ? "将恢复公开显示" : "及其所有事件将从公开列表和详情中隐藏，历史收益不变"}。`,
                      onOk: async () => {
                        await send(() =>
                          setMarketHidden({
                            marketId: row.id,
                            hidden: !row.hidden,
                          }),
                        );
                      },
                    })
                  }
                >
                  {row.hidden
                    ? "恢复显示"
                    : row.count > 1
                      ? "隐藏整组"
                      : "隐藏"}
                </Button>
              </Space>
            ),
          },
        ]}
      />
      <CreateMarketDrawer open={creating} onClose={() => setCreating(false)} />
      <EditMarketDrawer
        open={editOpen}
        marketId={edit}
        onClose={() => setEditOpen(false)}
      />
    </section>
  );
}
