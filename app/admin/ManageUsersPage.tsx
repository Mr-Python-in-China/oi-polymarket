"use client";

import { useEffect, useRef, useState } from "react";
import { Form, Link, useNavigation, useRevalidator } from "react-router";

import {
  grantAdmin,
  type listUsers,
  type listAdminGrants,
} from "~/admin/server/adminUsers";
import { Icon } from "~/market/art";
import { Sheet } from "~/market/Surface";
import { timeText } from "~/market/types";

import ManagementHeader from "./ManagementHeader";

import "./users.css";

type Directory = Awaited<ReturnType<typeof listUsers>>;
type Records = Awaited<ReturnType<typeof listAdminGrants>>;
type Account = Directory["rows"][number];

function Identity({
  user,
}: {
  user: Pick<Account, "id" | "username"> & { avatar?: string };
}) {
  return (
    <div className="userIdentity">
      {user.avatar !== undefined && (
        <span aria-hidden="true" className="userPicture">
          {user.username[0]?.toUpperCase()}
          {/^https?:\/\//i.test(user.avatar) && (
            <img
              src={user.avatar}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          )}
        </span>
      )}
      <div>
        <strong>{user.username}</strong>
        <small>ID {user.id}</small>
      </div>
    </div>
  );
}

function Filters({ filters }: Pick<Directory, "filters">) {
  return (
    <Form
      method="get"
      className="userFilters"
      key={JSON.stringify(filters)}
      role="search"
    >
      <label>
        用户名
        <input
          type="search"
          name="name"
          maxLength={128}
          placeholder="搜索 Codeforces 用户名"
          defaultValue={filters.name}
        />
      </label>
      <label>
        用户 ID
        <input
          name="id"
          inputMode="numeric"
          pattern="[1-9][0-9]{0,18}"
          title="请输入正整数 ID"
          placeholder="精确查找"
          defaultValue={filters.id}
        />
      </label>
      <label>
        角色
        <select name="role" defaultValue={filters.role}>
          <option value="ALL">全部角色</option>
          <option value="USER">普通用户</option>
          <option value="ADMIN">管理员</option>
        </select>
      </label>
      <button type="submit" className="primary">
        <Icon name="search" size={16} />
        查询
      </button>
      <Link
        className="soft"
        to="/admin/users"
        onClick={(event) => event.currentTarget.closest("form")?.reset()}
      >
        重置
      </Link>
    </Form>
  );
}

function Pager({ data }: { data: Directory | Records }) {
  const { page, pages, total } = data;
  const params = new URLSearchParams(
    data.view === "users" ? data.filters : { view: "history" },
  );
  function link(n: number) {
    params.set("page", String(n));
    return "/admin/users?" + params;
  }
  return (
    <nav className="userPager" aria-label="分页">
      <span>
        共 {total} {data.view === "users" ? "人" : "条"}
      </span>
      {pages > 1 && (
        <>
          {page > 1 ? (
            <Link className="soft" to={link(page - 1)}>
              上一页
            </Link>
          ) : (
            <button className="soft" disabled>
              上一页
            </button>
          )}
          <span>
            {page} / {pages}
          </span>
          {page < pages ? (
            <Link className="soft" to={link(page + 1)}>
              下一页
            </Link>
          ) : (
            <button className="soft" disabled>
              下一页
            </button>
          )}
        </>
      )}
    </nav>
  );
}

export default function ManageUsersPage({
  data,
}: {
  data: Directory | Records;
}) {
  const [target, setTarget] = useState<Account | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef(false);
  const revalidator = useRevalidator();
  const navigation = useNavigation();
  const busy =
    saving || revalidator.state !== "idle" || navigation.state !== "idle";
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(timer);
  }, [notice]);

  function close() {
    if (active.current) return;
    setError("");
    setTarget(null);
  }
  function refresh() {
    close();
    void revalidator.revalidate();
  }
  async function confirm() {
    if (!target || active.current || busy) return;
    active.current = true;
    setSaving(true);
    try {
      const result = await grantAdmin({
        id: target.id,
        username: target.username,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setTarget(null);
      setNotice(
        result.granted
          ? "已将 " + target.username + " 设为管理员"
          : target.username + " 已是管理员，无需重复授权",
      );
      await revalidator.revalidate();
    } catch {
      setError("未能确认授权结果，请刷新列表核对。");
    } finally {
      active.current = false;
      setSaving(false);
    }
  }
  const users = data.view === "users";
  return (
    <main className="oi management userAdmin">
      <ManagementHeader busy={busy} refresh={refresh} />
      <div className="managementHeading">
        <h1>用户管理</h1>
        <nav aria-label="用户管理视图" className="userTabs">
          <Link to="/admin/users" aria-current={users ? "page" : undefined}>
            用户列表
          </Link>
          <Link
            to="/admin/users?view=history"
            aria-current={!users ? "page" : undefined}
          >
            授权记录
          </Link>
        </nav>
      </div>
      {users ? (
        <Filters filters={data.filters} />
      ) : (
        <p className="managementMeta">
          仅记录通过用户管理新增的管理员。用户名显示当前名称，请以站内 ID 为准。
        </p>
      )}
      <div aria-busy={busy} className="userResults">
        <Pager data={data} />
        {data.rows.length === 0 ? (
          <div className="managementEmpty">
            {users ? (
              <>
                <p>没有符合条件的用户</p>
                <Link className="blue" to="/admin/users">
                  清除筛选
                </Link>
              </>
            ) : (
              <p>暂无授权记录</p>
            )}
          </div>
        ) : users ? (
          <table aria-label="用户列表">
            <thead>
              <tr>
                <th>用户</th>
                <th>注册时间（北京时间）</th>
                <th>角色</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((user) => (
                <tr key={user.id}>
                  <td>
                    <Identity user={user} />
                  </td>
                  <td className="userDate">
                    <span>注册于 </span>
                    {timeText(user.createdAt)}
                  </td>
                  <td>
                    <span className={"userRole " + user.role}>
                      {user.role === "ADMIN" ? "管理员" : "普通用户"}
                    </span>
                  </td>
                  <td>
                    {user.role === "ADMIN" ? (
                      <span className="muted">
                        {user.self ? "当前账号" : "—"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="grantButton"
                        aria-label={"将 " + user.username + " 设为管理员"}
                        disabled={busy}
                        onClick={() => {
                          setTarget(user);
                          setError("");
                          setNotice("");
                        }}
                      >
                        设为管理员
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table aria-label="授权记录" className="grantLog">
            <thead>
              <tr>
                <th>授权人</th>
                <th>新增管理员</th>
                <th>授权时间（北京时间）</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.target.id}>
                  <td>
                    <span>授权人</span>
                    <Identity user={row.actor} />
                  </td>
                  <td>
                    <span>新增管理员</span>
                    <Identity user={row.target} />
                  </td>
                  <td className="userDate">
                    <span>授权于 </span>
                    {timeText(row.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data.pages > 1 && <Pager data={data} />}
      </div>
      {notice && (
        <div className="toast" role="status">
          <Icon name="check" />
          {notice}
        </div>
      )}
      {target && (
        <Sheet title="确认设为管理员" close={close}>
          <div className="stack">
            <Identity user={target} />
            <p>
              授权后，该用户可以创建、编辑和结算市场，也可以将其他已注册用户设为管理员。
            </p>
            <p className="grantWarning">
              <Icon name="info" />
              站内无法撤销管理员权限。请核对用户名和 ID 后再确认。
            </p>
            {error && (
              <p role="alert" className="red">
                {error}
              </p>
            )}
            <div className="managementActions">
              <button
                type="button"
                className="soft"
                disabled={saving}
                onClick={close}
              >
                取消
              </button>
              {error ? (
                <button type="button" className="primary" onClick={refresh}>
                  刷新列表
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={confirm}
                >
                  {saving ? "授权中…" : "确认授权"}
                </button>
              )}
            </div>
          </div>
        </Sheet>
      )}
    </main>
  );
}
