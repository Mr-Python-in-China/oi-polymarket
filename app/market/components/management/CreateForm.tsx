import { useState } from "react";

import type { Structure } from "~/market/contracts/book";
import { categories } from "~/market/domain/markets";

import { Icon } from "../shared/art";
import { DateField } from "../shared/Calendar";
import { choicesFor, MarketForm, Pick, RulesInput } from "../shared/Fields";
import { type TradingControls } from "../trading/controls";

export function CreateForm({ send, busy }: TradingControls) {
  const [structure, change] = useState<Structure>("single");
  const [rangeError, setRangeError] = useState("");
  const [options, setOptions] = useState(["是", "否"]);
  return (
    <MarketForm
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const bounds =
          structure === "numeric"
            ? {
                min: Number(data.get("min")),
                max: Number(data.get("max")),
                unit: String(data.get("unit")).trim(),
              }
            : undefined;
        if (bounds && bounds.min >= bounds.max) {
          setRangeError("上限必须大于下限。");
          return;
        }
        setRangeError("");
        void send({
          kind: "create",
          structure,
          bounds,
          title: String(data.get("title")),
          category: String(data.get("category")),
          deadline: Date.parse(String(data.get("deadline")) + ":00+08:00"),
          examAt: data.get("examAt")
            ? Date.parse(String(data.get("examAt")) + ":00+08:00")
            : undefined,
          description: String(data.get("description")),
          choices: structure === "numeric" ? ["看高", "看低"] : options,
        });
      }}
    >
      <label>
        市场标题
        <input
          name="title"
          maxLength={120}
          placeholder="输入能够明确判定结果的问题"
          required
        />
      </label>
      <div className="controlField">
        <div className="controlLabel">市场类型</div>
        <Pick
          label="市场类型"
          value={structure}
          options={[
            { key: "single", text: "互斥选项", hint: "只有一个正确结果" },
            {
              key: "independent",
              text: "独立判断",
              hint: "多个条件可同时成立",
            },
            {
              key: "numeric",
              text: "数值预测",
              hint: "按分数、排名等数值结算",
            },
          ]}
          change={(next) => {
            change(next as Structure);
            setRangeError("");
            setOptions(next === "single" ? ["是", "否"] : ["", ""]);
          }}
        />
      </div>
      <div className="controlField">
        <div className="controlLabel">赛事</div>
        <Pick label="赛事" name="category" options={choicesFor(categories)} />
      </div>
      <div className="schedule">
        <div className="controlLabel">
          交易时间 <span>北京时间</span>
        </div>
        <div className="datePair">
          <DateField name="examAt" />
          <DateField name="deadline" />
        </div>
        <small>
          设置开考时间后，系统将按用户偏好撤回考前挂单。截止后停止交易。
        </small>
      </div>
      <label>
        结算规则
        <RulesInput />
      </label>
      {structure === "numeric" ? (
        <>
          <div className="bounds">
            <label>
              下限
              <input
                type="number"
                required
                name="min"
                min="-1000000"
                max="1000000"
                step="0.01"
                defaultValue="0"
              />
            </label>
            <label>
              上限
              <input
                type="number"
                required
                name="max"
                min="-1000000"
                max="1000000"
                step="0.01"
                defaultValue="600"
              />
            </label>
            <label>
              单位
              <input
                type="text"
                required
                name="unit"
                maxLength={8}
                defaultValue="分"
              />
            </label>
          </div>
          {rangeError && (
            <p role="alert" className="red">
              {rangeError}
            </p>
          )}
          <small>
            按最终数值在区间内的位置兑付，看高与看低合计 1,000
            金牌。排名越靠前，数值越小。请说明实际结果超出区间时的处理方式。
          </small>
        </>
      ) : (
        <>
          {structure === "independent" && (
            <small>
              每个选项单独生成一个「是 /
              否」市场，可有多个「是」，也可以全部为「否」。
            </small>
          )}
          <div className="row">
            <b>选项</b>
            <button
              type="button"
              className="blue"
              disabled={options.length >= 16}
              onClick={() => setOptions([...options, ""])}
            >
              添加选项
            </button>
          </div>
          {options.map((v, i) => (
            <div className="row" key={i}>
              <input
                aria-label={"选项 " + (i + 1)}
                placeholder={
                  structure === "independent" ? "输入选手名或独立条件" : ""
                }
                maxLength={60}
                value={v}
                required
                onChange={(e) =>
                  setOptions(
                    options.map((x, j) => (i === j ? e.target.value : x)),
                  )
                }
              />
              {options.length > 2 && (
                <button
                  aria-label="移除选项"
                  type="button"
                  className="icon"
                  onClick={() => setOptions(options.filter((_, j) => j !== i))}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <button className="primary" disabled={busy}>
        {busy ? "创建中…" : "确认创建"}
      </button>
    </MarketForm>
  );
}
