"use client";

import {
  faRefresh,
  faSearch,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  App,
  Button,
  Empty,
  Form,
  Input,
  Popconfirm,
  Select,
  Table,
  Tag,
} from "antd";
import { useRef, useState } from "react";
import { useNavigation, useRevalidator, useSearchParams } from "react-router";

import { setAdminRole, type listUsers } from "~/admin/users/server/adminUsers";
import { DateTime } from "~/shared/ui/DateTime";

import { userTableOptions, userTablePaginationOptions } from "./tableOptions";
import { Identity } from "./UserIdentity";

import "./ManageUsersPage.css";

type Directory = Awaited<ReturnType<typeof listUsers>>;
type Account = Directory["rows"][number];
type Filters = Directory["filters"];

function UserFilters({
  filters,
  busy,
  onRefresh,
}: {
  filters: Filters;
  busy: boolean;
  onRefresh: () => void;
}) {
  const [form] = Form.useForm<Filters>();
  const [, setSearchParams] = useSearchParams();
  return (
    <Form<Filters>
      form={form}
      layout="vertical"
      initialValues={filters}
      disabled={busy}
      className="userFilters"
      aria-label="筛选用户"
      onFinish={({ name, id, role }) =>
        setSearchParams((params) => {
          for (const key of ["name", "id", "role", "page"]) params.delete(key);
          if (name.trim()) params.set("name", name.trim());
          if (id.trim()) params.set("id", id.trim());
          if (role !== "ALL") params.set("role", role);
          return params;
        })
      }
    >
      <Form.Item label="用户名" name="name">
        <Input placeholder="支持部分匹配" maxLength={128} allowClear />
      </Form.Item>
      <Form.Item
        label="ID"
        name="id"
        rules={[
          {
            validator: (_, value: string) => {
              const id = value.trim();
              return !id ||
                (/^[1-9]\d{0,18}$/.test(id) &&
                  BigInt(id) <= 9223372036854775807n)
                ? Promise.resolve()
                : Promise.reject(new Error("请输入有效的ID"));
            },
          },
        ]}
      >
        <Input inputMode="numeric" placeholder="精确匹配" allowClear />
      </Form.Item>
      <Form.Item label="角色" name="role">
        <Select
          options={[
            { value: "ALL", label: "全部角色" },
            { value: "USER", label: "普通用户" },
            { value: "ADMIN", label: "管理员" },
          ]}
        />
      </Form.Item>
      <div className="userFilterActions">
        <Button
          type="primary"
          htmlType="submit"
          icon={<FontAwesomeIcon icon={faSearch} />}
        >
          查询
        </Button>
        <Button
          onClick={() => {
            form.setFieldsValue({ name: "", id: "", role: "ALL" });
            setSearchParams((params) => {
              for (const key of ["name", "id", "role", "page"])
                params.delete(key);
              return params;
            });
          }}
          icon={<FontAwesomeIcon icon={faTrash} />}
        >
          重置
        </Button>
        <Button
          disabled={busy}
          onClick={onRefresh}
          icon={<FontAwesomeIcon icon={faRefresh} />}
        >
          刷新
        </Button>
      </div>
    </Form>
  );
}

export default function ManageUsersPage({ data }: { data: Directory }) {
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const revalidator = useRevalidator();
  const navigation = useNavigation();
  const [, setSearchParams] = useSearchParams();
  const loading = revalidator.state !== "idle" || navigation.state !== "idle";
  const busy = saving || loading;

  async function refresh() {
    try {
      await revalidator.revalidate();
    } catch {
      message.error("操作失败");
    }
  }

  async function confirm(target: Account) {
    if (active.current || busy) return;
    active.current = true;
    setSaving(true);
    try {
      const revoking = target.role === "ADMIN";
      const result = await setAdminRole({
        id: target.id,
        username: target.username,
        role: revoking ? "USER" : "ADMIN",
      });
      if (result.error) {
        message.error(result.error);
        return;
      }
      message.success(
        revoking
          ? result.changed
            ? `已撤销 ${target.username} 的管理员权限`
            : `${target.username} 已不是管理员`
          : result.changed
            ? `已将 ${target.username} 设为管理员`
            : `${target.username} 已是管理员`,
      );
      await refresh();
    } catch {
      message.error("操作失败");
    } finally {
      active.current = false;
      setSaving(false);
    }
  }

  const empty = (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description="没有符合条件的用户"
    />
  );

  return (
    <>
      <UserFilters
        key={JSON.stringify(data.filters)}
        filters={data.filters}
        busy={busy}
        onRefresh={refresh}
      />
      <div aria-busy={loading}>
        <Table<Account>
          aria-label="用户列表"
          {...userTableOptions}
          dataSource={data.rows}
          pagination={{
            current: data.page,
            total: data.total,
            pageSize: data.pageSize,
            ...userTablePaginationOptions,
            disabled: busy,
            showTotal: (total) => `共 ${total} 位用户`,
            onChange: (page) => {
              setSearchParams((params) => {
                params.delete("page");
                if (page > 1) params.set("page", page.toString());
                return params;
              });
            },
          }}
          loading={loading}
          locale={{ emptyText: empty }}
          columns={[
            {
              title: "用户",
              key: "identity",
              render: (_, user) => <Identity user={user} />,
            },
            {
              title: "注册时间",
              width: 170,
              dataIndex: "createdAt",
              render: (createdAt: number) => <DateTime value={createdAt} />,
            },
            {
              title: "角色",
              width: 105,
              key: "role",
              render: (_, user) => (
                <Tag color={user.role === "ADMIN" ? "geekblue" : "default"}>
                  {user.role === "ADMIN" ? "管理员" : "普通用户"}
                </Tag>
              ),
            },
            {
              title: "操作",
              width: 132,
              key: "actions",
              render: (_, user) =>
                user.self ? (
                  <span className="userAdminNote">当前账号</span>
                ) : (
                  <Popconfirm
                    title="确认操作？"
                    okText="确认"
                    cancelText="取消"
                    onConfirm={() => confirm(user)}
                  >
                    <Button
                      disabled={busy}
                      aria-label={
                        user.role === "ADMIN"
                          ? `撤销 ${user.username} 的管理员权限`
                          : `将 ${user.username} 设为管理员`
                      }
                    >
                      {user.role === "ADMIN" ? "撤销管理员" : "设为管理员"}
                    </Button>
                  </Popconfirm>
                ),
            },
          ]}
        />
      </div>
    </>
  );
}
