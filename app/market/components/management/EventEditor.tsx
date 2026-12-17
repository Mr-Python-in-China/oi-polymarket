import { useState } from "react";

import type { Market } from "~/market/contracts/book";
import type { Action } from "~/market/contracts/market";
import { settled } from "~/market/domain/markets";
import { payout, validValue } from "~/market/domain/numeric";

import { Icon } from "../shared/art";

export function EventEditor({
  market,
  busy,
  send,
  confirm,
}: {
  market: Market;
  busy: boolean;
  send: (action: Action) => Promise<boolean>;
  confirm: (value: { action: Action; title: string; detail: string }) => void;
}) {
  const [value, setValue] = useState("");
  const [winner, setWinner] = useState(market.choices[0]?.id ?? "");
  const [revision, setRevision] = useState(0);
  const numeric = market.numeric;
  const fixedChoices = Boolean(numeric || market.family);
  const valid =
    numeric &&
    value.trim() !== "" &&
    validValue(Number(value)) &&
    Number(value) >= numeric.min &&
    Number(value) <= numeric.max;
  const paid = numeric && valid ? payout(numeric, Number(value)) : null;
  return (
    <section className="managementEditor">
      <h2>{market.family?.option ?? "市场文字"}</h2>
      <form
        key={revision}
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const saved = await send({
            kind: "edit",
            event: market.id,
            title: String(data.get("title")),
            description: String(data.get("description")),
            ...(market.family ? { subject: String(data.get("subject")) } : {}),
            choices: market.choices.map((choice) => ({
              id: choice.id,
              title: fixedChoices
                ? choice.title
                : String(data.get("choice-" + choice.id)),
            })),
          });
          if (saved) setRevision((current) => current + 1);
        }}
      >
        <fieldset disabled={busy}>
          <label>
            {market.family ? "组标题" : "标题"}
            <input
              name="title"
              defaultValue={market.family?.title ?? market.title}
              required
              maxLength={120}
            />
          </label>
          <label>
            {market.family ? "组描述" : "描述"}
            <textarea
              name="description"
              defaultValue={market.description}
              required
              maxLength={2000}
              rows={4}
            />
          </label>
          {market.family && (
            <label>
              判断项标题
              <input
                name="subject"
                defaultValue={market.family.option}
                required
                maxLength={60}
              />
            </label>
          )}
          <div className="managementChoices">
            {market.choices.map((choice, index) => (
              <label key={choice.id}>
                选项 {index + 1}
                <input
                  name={"choice-" + choice.id}
                  defaultValue={choice.title}
                  required
                  maxLength={60}
                  readOnly={fixedChoices}
                />
              </label>
            ))}
          </div>
          <div className="managementActions">
            <button className="primary" type="submit">
              <Icon name="check" />
              保存文字
            </button>
          </div>
        </fieldset>
      </form>
      <div className="managementSettlement">
        <h3>{settled(market) ? "结算结果" : "结算"}</h3>
        {settled(market) ? (
          <p>
            {numeric
              ? numeric.result + " " + numeric.unit
              : market.choices.find((choice) => choice.id === market.winner)
                  ?.title}
          </p>
        ) : (
          <>
            {numeric ? (
              <label>
                实际结果（{numeric.min}–{numeric.max} {numeric.unit}）
                <input
                  type="number"
                  step="0.01"
                  min={numeric.min}
                  max={numeric.max}
                  value={value}
                  disabled={busy}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
            ) : (
              <label>
                胜出选项
                <select
                  value={winner}
                  disabled={busy}
                  onChange={(event) => setWinner(event.target.value)}
                >
                  {market.choices.map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {paid && (
              <p className="managementMeta">
                每份兑付：
                {(["HIGH", "LOW"] as const).map((role, index) => {
                  const choice = market.choices.find(
                    (item) => item.role === role,
                  );
                  return choice ? (
                    <span key={role}>
                      {index ? " · " : ""}
                      {choice.title} {paid[index]}
                    </span>
                  ) : null;
                })}{" "}
                金牌
              </p>
            )}
            <button
              type="button"
              disabled={busy || (numeric ? !valid : !winner)}
              onClick={() =>
                confirm({
                  title: "结算",
                  action: numeric
                    ? {
                        kind: "resolveValue",
                        event: market.id,
                        value: Number(value),
                      }
                    : { kind: "settle", event: market.id, choice: winner },
                  detail:
                    "确定将「" +
                    (market.family?.option ?? market.title) +
                    "」结算为「" +
                    (numeric
                      ? value + " " + numeric.unit
                      : market.choices.find((choice) => choice.id === winner)
                          ?.title) +
                    "」？此操作不可撤销，剩余挂单将撤销并返还担保，持仓将按结果兑付。",
                })
              }
            >
              <Icon name="check" />
              结算
            </button>
          </>
        )}
      </div>
    </section>
  );
}
