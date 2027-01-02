"use client";

import {
  Avatar,
  Button,
  Input,
  Modal,
  Space,
  Tooltip,
  type InputRef,
} from "antd";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";

import { Brand, Coin, Icon } from "~/market/art";
import { Rules } from "~/market/Rules";
import { CategoryNav } from "~/market/Surface";
import { categories, number, type Book } from "~/market/types";

import "./public-header.css";

const inlineModal = false;

export function PublicHeader({ book }: { book: Book }) {
  const route = useLocation();
  const [search, setSearch] = useState(route.search);
  const [draft, setDraft] = useState("");
  const [modal, setModal] = useState<"rules" | "account" | null>(null);
  const [viewer, setViewer] = useState(book.viewer);
  const searchRef = useRef<InputRef>(null);
  const { preview } = book;
  const params = new URLSearchParams(search);
  const home = route.pathname === "/";
  const category = home ? (params.get("category") ?? "热门") : null;
  const query = home ? (params.get("q") ?? "") : draft;
  const searchHref = "/?q=" + encodeURIComponent(query);
  const redirect =
    route.pathname === "/login" || route.pathname === "/register-confirmation"
      ? "/"
      : route.pathname + search;

  useEffect(() => {
    setSearch(location.search);
    setDraft("");
    setModal(null);
  }, [route.key]);

  useEffect(() => setViewer(book.viewer), [book.viewer]);

  useEffect(() => {
    function sync() {
      setSearch(location.search);
    }
    function updateViewer(event: Event) {
      setViewer((event as CustomEvent<Book["viewer"]>).detail);
    }
    function shortcut(event: KeyboardEvent) {
      if (
        event.key === "/" &&
        event.target instanceof HTMLElement &&
        !event.target.closest(
          "input, textarea, select, [contenteditable=true]",
        ) &&
        !document.querySelector('dialog[open], [aria-modal="true"]')
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    window.addEventListener("popstate", sync);
    window.addEventListener("oi:home-search", sync);
    window.addEventListener("oi:viewer", updateViewer);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener("popstate", sync);
      window.removeEventListener("oi:home-search", sync);
      window.removeEventListener("oi:viewer", updateViewer);
    };
  }, []);

  function onQueryChange(value: string) {
    if (!home) {
      setDraft(value);
      return;
    }
    const path = value ? "/?q=" + encodeURIComponent(value) : "/";
    history.replaceState(history.state, "", path);
    window.dispatchEvent(new Event("oi:home-search"));
  }

  const onRules = () => setModal("rules");
  return (
    <div className="oi public-header">
      <header>
        <div className="wrap top">
          <div className="brandEnd">
            <Brand />
            {preview && (
              <Button className="trial" onClick={onRules}>
                模拟盘
              </Button>
            )}
          </div>
          <div className="search">
            <Icon name="search" size={20} />
            <Input
              ref={searchRef}
              autoComplete="off"
              spellCheck="false"
              placeholder="搜索市场或关键词"
              aria-label="搜索市场"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") onQueryChange("");
                if (event.key === "Enter" && !home && query.trim())
                  location.assign(searchHref);
              }}
            />
            {query ? (
              <Button
                type="text"
                aria-label="清空搜索"
                className="icon"
                icon={<Icon name="close" size={16} />}
                onClick={() => onQueryChange("")}
              />
            ) : (
              <kbd>/</kbd>
            )}
            {!home && query.trim() && (
              <div className="suggestions">
                {book.markets
                  .filter((market) =>
                    market.title
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .slice(0, 5)
                  .map((market) => (
                    <a key={market.id} href={"/market/" + market.id}>
                      {market.title}
                    </a>
                  ))}
                <a className="blue" href={searchHref}>
                  查看搜索结果
                </a>
              </div>
            )}
          </div>
          <div className="account">
            {viewer ? (
              <>
                <Link className="funds" to="/profile">
                  <span>可用金牌</span>
                  <b>
                    <Coin />
                    {number(viewer.balance)}
                  </b>
                </Link>
                <NavLink className="walletBtn" to="/profile" end>
                  <Icon name="portfolio" />
                  我的资产
                </NavLink>
                <Tooltip title={viewer.name}>
                  <Button
                    className="avatar"
                    aria-label="账户菜单"
                    onClick={() => setModal("account")}
                  >
                    <Avatar size="small">
                      {viewer.name[0]?.toUpperCase()}
                    </Avatar>
                  </Button>
                </Tooltip>
              </>
            ) : (
              <Button
                className="primary"
                href={"/login?redirectTo=" + encodeURIComponent(redirect)}
              >
                登录
              </Button>
            )}
          </div>
        </div>
        <CategoryNav home>
          <Link to="/" aria-current={category === "热门" ? "page" : undefined}>
            <Icon name="up" />
            热门
          </Link>
          <NavLink to="/leaderboard" end>
            <Icon name="trophy" size={17} />
            资产榜
          </NavLink>
          {[...categories, "收藏"].map((item) => (
            <Link
              key={item}
              aria-current={category === item ? "page" : undefined}
              to={"/?category=" + encodeURIComponent(item)}
            >
              {item === "收藏" && <Icon name="bookmark" size={16} />}
              {item}
            </Link>
          ))}
          <Button
            type="text"
            className="help"
            icon={<Icon name="book" size={16} />}
            onClick={onRules}
          >
            玩法说明
          </Button>
        </CategoryNav>
      </header>
      <Modal
        open={modal !== null}
        title={modal === "account" ? "我的账户" : "玩法说明"}
        onCancel={() => setModal(null)}
        footer={null}
        getContainer={inlineModal}
        destroyOnHidden
      >
        {modal === "rules" && <Rules preview={preview} />}
        {modal === "account" && viewer && (
          <Space orientation="vertical">
            <strong>
              {viewer.name} · {viewer.admin ? "管理员" : "用户"}
            </strong>
            <span>{number(viewer.balance)} 可用金牌</span>
            <Button type="primary" href="/profile">
              查看我的资产
            </Button>
            <Button href="/?category=%E6%94%B6%E8%97%8F">我的收藏</Button>
            {!preview && (
              <form action="/logout" method="post">
                <Button htmlType="submit">退出登录</Button>
              </form>
            )}
          </Space>
        )}
      </Modal>
    </div>
  );
}
