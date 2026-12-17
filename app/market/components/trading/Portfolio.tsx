import type { Execute } from "~/market/contracts/market";
import { wallet } from "~/market/domain/valuation";

import { Icon, Badge, Coin } from "../shared/art";
import { quoteText, number } from "../shared/format";
import { type TradingProps } from "./controls";
import { ExamControl } from "./ExamControl";
import { Orders } from "./Orders";

export function Portfolio({
  book,
  leaderboard,
  ...actions
}: TradingProps & { leaderboard: () => void; execute: Execute }) {
  const account = wallet(book.markets, book.orders, book.viewer?.balance ?? 0);
  const holdings = book.markets
    .flatMap((m) =>
      m.choices.map((c, i) => ({
        m,
        c,
        i,
        reserved: account.selling.get(c.id) ?? 0,
      })),
    )
    .filter((v) => v.c.held + v.reserved > 0);
  return (
    <div className="portfolio">
      <div className="row">
        <h1>我的资产</h1>
        <button className="viewbtn" onClick={leaderboard}>
          <Icon name="trophy" />
          资产排行榜
        </button>
      </div>
      <div className="panel stats">
        {[
          ["参考总资产", account.assets],
          ["可用金牌", book.viewer?.balance ?? 0],
          ["买单冻结", account.frozen],
          ["持仓估值", account.positions],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>
              <Coin />
              {number(Number(v))}
            </b>
          </div>
        ))}
      </div>
      <section className="panel box">
        <h2>我的持仓</h2>
        {holdings.length ? (
          holdings.map(({ m, c, i, reserved }) => (
            <a
              className="order"
              href={"/event/" + m.id + "?outcome=" + i}
              key={c.id}
            >
              <Badge category={m.category} index={+m.id} size={36} />
              <div className="grow">
                <strong>{m.title}</strong>
                <div className="muted">
                  {c.title} · {quoteText(m, c.price)} · 可用 {number(c.held)} 份
                  · 冻结 {number(reserved)} 份
                </div>
              </div>
              <b>{number(account.lines.get(c.id) ?? 0)}</b>
            </a>
          ))
        ) : (
          <p className="muted">
            暂时没有持仓。
            <a href="/" className="blue">
              浏览市场
            </a>
          </p>
        )}
        {holdings.length > 0 && (
          <small>
            估值包含卖单冻结份额。每套按 1,000
            金牌计入并在选项间分摊，零散份额按本选项最新成交价估算，暂无成交时暂计零。持仓估值不参与排名。
          </small>
        )}
      </section>
      <ExamControl {...actions} book={book} />
      <Orders {...actions} book={book} />
    </div>
  );
}
