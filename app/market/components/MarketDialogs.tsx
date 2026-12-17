import type { Book, Choice, Market } from "~/market/contracts/book";

import { type MarketNavigation } from "./hooks/useMarketNavigation";
import { CreateForm } from "./management/CreateForm";
import { ResolveValue } from "./management/ResolveValue";
import { MarketForm, Pick, Stepper } from "./shared/Fields";
import { number } from "./shared/format";
import { Sheet } from "./shared/Surface";
import { type TradingActions } from "./trading/controls";

export function MarketDialogs({
  book,
  market: m,
  selected,
  view,
  actions,
}: {
  book: Book;
  market?: Market;
  selected?: Choice;
  view: MarketNavigation;
  actions: TradingActions;
}) {
  const { viewer } = book;
  const { error, dialog, modal, portfolio, home } = view;
  const { busy, send } = actions;
  return (
    <Sheet
      title={
        (
          {
            create: "创建市场",
            account: "我的账户",
            set: "管理全套份额",
            settle: "确认结算",
            rules: "玩法说明",
          } as Record<string, string>
        )[modal]
      }
      close={() => dialog("")}
    >
      {modal === "create" && viewer?.admin && <CreateForm {...actions} />}
      {modal === "account" && viewer && (
        <div className="stack">
          <strong>
            {viewer.name} · {viewer.admin ? "管理员" : "用户"}
          </strong>
          <p>{number(viewer.balance)} 可用金牌</p>
          <button
            className="primary"
            onClick={() => {
              dialog("");
              portfolio();
            }}
          >
            查看我的资产
          </button>
          <button
            className="soft"
            onClick={() => {
              dialog("");
              home("收藏");
            }}
          >
            我的收藏
          </button>
          {!book.preview && (
            <form action="/logout" method="post">
              <button className="soft">退出登录</button>
            </form>
          )}
        </div>
      )}
      {modal === "rules" && (
        <div className="stack rules">
          <h3>价格与概率</h3>
          <p>
            每份价格为 0 至 1,000 金牌。最新成交价为 680 时显示
            68%。暂无交易的选项显示为「—」。各选项独立撮合，报价之和可能不等于
            100%。
          </p>
          <h3>数值预测</h3>
          <p>
            输入分数或排名即可换算限价。比如 0 至 600 分的市场，最终结果为 450
            分，每份看高兑付 750 金牌，每份看低兑付 250
            金牌。图表把成交价换算为预测值。
          </p>
          <h3>独立判断</h3>
          <p>
            每个选项都有自己的「是 /
            否」盘口，独立交易和结算，可以同时有多个正确答案。
          </p>
          <h3>买入和卖出</h3>
          <p>
            以限价下单，优先匹配更有利的价格，同价时按时间排序。未成交部分保留在订单簿，可在「我的资产」撤销。卖出前需要持有该选项。
          </p>
          <h3>如何提供第一笔报价？</h3>
          <p>
            在市场中使用 1,000
            金牌拆分一套份额，每个选项各获得一份，然后单独卖出。截止前可以将完整的一套合并回
            1,000 金牌。
          </p>
          <h3>开考时自动撤单</h3>
          <p>
            在「我的资产」切换默认设置，也可在下单区单独设置。到点只撤销此前挂单的未成交部分，退回金牌或份额，开考后可继续下单直至截止。
          </p>
          <h3>资产榜</h3>
          <p>
            金牌余额包含未成交买单冻结的金牌。盈利只统计已结算市场，收益率为已结算盈利除以初始金牌。未结算持仓的参考估值仅本人可见。
          </p>
          <h3>结算</h3>
          <p>
            截止后由管理员确认结果。互斥选项和独立判断按每份胜出选项兑换 1,000
            金牌，其他份额归零。金牌仅供模拟使用，无现金价值。
          </p>
          {book.preview && (
            <p>
              当前为个人试用空间，示例赛事、历史行情和对手挂单均为模拟数据。新建市场默认没有对手挂单。
            </p>
          )}
        </div>
      )}
      {m && modal === "set" && (
        <MarketForm
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void send({
              kind: "set",
              event: m.id,
              quantity:
                Number(form.get("quantity")) * Number(form.get("direction")),
            });
          }}
        >
          <p>
            每套包含全部 {m.choices.length} 个选项各一份。拆分需要 1,000
            金牌，合并一套返还 1,000 金牌。
          </p>
          <div className="controlField">
            <div className="controlLabel">管理方式</div>
            <Pick
              name="direction"
              label="管理方式"
              options={[
                { key: "1", text: "拆分金牌，获取份额" },
                { key: "-1", text: "合并份额，取回金牌" },
              ]}
            />
          </div>
          <div className="controlField">
            <div className="controlLabel">套数</div>
            <Stepper name="quantity" min={1} max={1000000} label="套数" />
          </div>
          <button className="primary" disabled={busy}>
            确认兑换
          </button>
        </MarketForm>
      )}
      {m &&
        modal === "settle" &&
        selected &&
        (m.numeric ? (
          <ResolveValue m={m} {...actions} />
        ) : (
          <div className="stack">
            <p>
              {m.title} · 确认「{selected.title}
              」为胜出选项？未成交挂单将退还，所有持仓将兑付或归零。此操作不可撤销。
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                send({ kind: "settle", event: m.id, choice: selected.id })
              }
            >
              确认结算「{selected.title}」
            </button>
          </div>
        ))}
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
