"use client";

import { useState, type FC } from "react";
import {
  useLinkClickHandler,
  useNavigate,
  useSearchParams,
} from "react-router";

import confirmRegister from "~/functions/confirmRegister";

const RegisterConfirmationPage: FC<{
  codeforcesHandle: string;
  codeforcesRating: number;
  initialMoney: number;
}> = ({ codeforcesHandle, codeforcesRating, initialMoney }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toLoginPage = useLinkClickHandler("/login");
  const [failed, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const onConfirm = async () => {
    if (busy) return;
    setBusy(true);
    fail(false);
    try {
      await confirmRegister();
      const to = searchParams.get("to") ?? "/";
      navigate(
        to.startsWith("/") &&
          !to.startsWith("//") &&
          !to.includes("\\") &&
          new URL(to, location.href).origin === location.origin
          ? to
          : "/",
      );
    } catch (e) {
      fail(true);
      setBusy(false);
      console.error("Failed to confirm register", e);
    }
  };
  return (
    <div className="authbox">
      <h1>确认注册</h1>
      <dl>
        <dt>Codeforces 用户名</dt>
        <dd>{codeforcesHandle}</dd>
        <dt>Rating</dt>
        <dd>{codeforcesRating}</dd>
        <dt>初始金牌数</dt>
        <dd>{initialMoney}</dd>
      </dl>
      <p>
        金牌是该网站的虚拟货币。你的初始金牌数与你的 Codeforces Rating
        相关。你确定要注册吗？
      </p>
      {failed && <p role="alert">注册失败，请重试。</p>}
      <div className="authActions">
        <button
          className="authAction"
          type="button"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "注册中…" : "确认注册"}
        </button>
        <a href="/login" onClick={toLoginPage}>
          取消
        </a>
      </div>
    </div>
  );
};

export default RegisterConfirmationPage;
