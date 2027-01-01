"use client";

import { Button, DatePicker, Empty, Form, Input, Table } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useNavigation, useRevalidator, useSearchParams } from "react-router";

import type { listAdminGrants } from "~/admin/users/server/adminUsers";
import { DateTime } from "~/shared/ui/DateTime";
import { useTimezone } from "~/shared/ui/useTimezone";

import { userTableOptions, userTablePaginationOptions } from "./tableOptions";
import { Identity } from "./UserIdentity";

import "./UserGrantHistory.css";

type Records = Awaited<ReturnType<typeof listAdminGrants>>;
type Filters = Records["filters"];
type HistoryForm = Pick<Filters, "actor" | "target"> & {
  range: [Dayjs | null, Dayjs | null] | null;
};

function HistoryFilters({
  data,
  loading,
}: {
  data: Records;
  loading: boolean;
}) {
  const [form] = Form.useForm<HistoryForm>();
  const [, setSearchParams] = useSearchParams();
  const range = Form.useWatch("range", form);
  const timezone = useTimezone();

  return (
    <Form<HistoryForm>
      form={form}
      layout="vertical"
      className="historyFilters"
      initialValues={{
        actor: data.filters.actor,
        target: data.filters.target,
        range:
          data.filters.startAt || data.filters.endAt
            ? [
                data.filters.startAt ? dayjs(data.filters.startAt) : null,
                data.filters.endAt ? dayjs(data.filters.endAt) : null,
              ]
            : null,
      }}
      disabled={loading}
      aria-label="筛选授权记录"
      onFinish={(filters) => {
        setSearchParams((params) => {
          params.set("view", "history");
          for (const key of ["page", "actor", "target", "startAt", "endAt"])
            params.delete(key);
          if (filters.actor?.trim()) params.set("actor", filters.actor.trim());
          if (filters.target?.trim())
            params.set("target", filters.target.trim());
          const [start, end] = filters.range ?? [];
          if (start)
            params.set("startAt", start.format("YYYY-MM-DDTHH:mm:ss.SSSZ"));
          if (end) params.set("endAt", end.format("YYYY-MM-DDTHH:mm:ss.SSSZ"));
          return params;
        });
      }}
    >
      <Form.Item label="操作人" name="actor">
        <Input placeholder="用户名或ID" maxLength={128} allowClear />
      </Form.Item>
      <Form.Item label="目标用户" name="target">
        <Input placeholder="用户名或ID" maxLength={128} allowClear />
      </Form.Item>
      <Form.Item
        label={`操作时间 (${timezone(...(range ?? []))})`}
        name="range"
      >
        <DatePicker.RangePicker showTime allowEmpty={[true, true]} />
      </Form.Item>
      <div className="historyFilterActions">
        <Button type="primary" htmlType="submit">
          查询
        </Button>
        <Button
          onClick={() => {
            setSearchParams((params) => {
              form.setFieldsValue({
                actor: "",
                target: "",
                range: null,
              });
              params.set("view", "history");
              for (const key of ["actor", "target", "startAt", "endAt", "page"])
                params.delete(key);
              return params;
            });
          }}
        >
          重置
        </Button>
      </div>
    </Form>
  );
}

export default function UserGrantHistory({ data }: { data: Records }) {
  const [, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const loading = navigation.state !== "idle" || revalidator.state !== "idle";
  return (
    <>
      <HistoryFilters
        key={JSON.stringify(data.filters)}
        data={data}
        loading={loading}
      />
      <div aria-busy={loading}>
        <Table<Records["rows"][number]>
          aria-label="授权记录"
          {...userTableOptions}
          dataSource={data.rows}
          pagination={{
            current: data.page,
            total: data.total,
            pageSize: data.pageSize,
            ...userTablePaginationOptions,
            disabled: loading,
            showTotal: (total) => `共 ${total} 条记录`,
            onChange: (page) => {
              setSearchParams((params) => {
                params.set("view", "history");
                params.delete("page");
                if (page > 1) params.set("page", String(page));
                return params;
              });
            },
          }}
          loading={loading}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="暂无授权记录"
              />
            ),
          }}
          columns={[
            {
              title: "操作人",
              key: "actor",
              render: (_, row) => <Identity user={row.actor} />,
            },
            {
              title: "目标用户",
              key: "target",
              render: (_, row) => <Identity user={row.target} />,
            },
            {
              title: "操作",
              key: "role",
              render: (_, row) =>
                row.role === "ADMIN" ? "授予管理员" : "撤销管理员",
            },
            {
              title: "操作时间",
              width: 170,
              dataIndex: "createdAt",
              render: (createdAt: number) => <DateTime value={createdAt} />,
            },
          ]}
        />
      </div>
    </>
  );
}
