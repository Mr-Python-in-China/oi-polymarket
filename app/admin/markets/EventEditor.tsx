import {
  App,
  Button,
  Divider,
  Form,
  Input,
  InputNumber,
  Select,
  Tag,
} from "antd";
import { useState } from "react";

import {
  editMarket,
  resolveMarketValue,
  settleMarket,
} from "~/admin/markets/server/mutations";
import { payout, validValue } from "~/market/contracts";

import type { EventData, Send } from "./EditMarketDrawer";

export default function EventEditor({
  events,
  busy,
  send,
}: {
  events: EventData[];
  busy: boolean;
  send: Send;
}) {
  return (
    <>
      <Editor events={events} busy={busy} send={send} />
      <Divider>结算</Divider>
      {events.map((event) => (
        <Settlement key={event.id} event={event} busy={busy} send={send} />
      ))}
    </>
  );
}

function Editor({
  events,
  busy,
  send,
}: {
  events: EventData[];
  busy: boolean;
  send: Send;
}) {
  const event = events[0];
  const [form] = Form.useForm();
  const { id: marketId, numeric, choices } = event;
  const fixedChoices = !!numeric || !!event.subject;
  return (
    <div className="marketEventEditor">
      <Form
        form={form}
        layout="vertical"
        disabled={busy}
        initialValues={{
          ...event,
          subjects: events.map((item) => ({ title: item.subject })),
        }}
        onFinish={({ title, description, subjects, choices: updated }) =>
          send(
            () =>
              editMarket({
                marketId,
                title,
                description,
                ...(event.subject
                  ? {
                      subjects: events.map((item, index) => ({
                        id: item.id,
                        title: subjects[index].title,
                      })),
                    }
                  : {}),
                choices: choices.map((item, index) => ({
                  id: item.id,
                  title: fixedChoices ? item.title : updated[index].title,
                })),
              }),
            (refreshed) => {
              if (!refreshed.length) return;
              form.setFieldsValue({
                ...refreshed[0],
                subjects: refreshed.map((item) => ({ title: item.subject })),
              });
            },
          )
        }
      >
        <Form.Item
          label={event.subject ? "组标题" : "标题"}
          name="title"
          rules={[{ required: true }]}
        >
          <Input maxLength={120} />
        </Form.Item>
        <Form.Item
          label={event.subject ? "组描述" : "描述"}
          name="description"
          rules={[{ required: true }]}
        >
          <Input.TextArea rows={4} maxLength={2000} />
        </Form.Item>
        {event.subject &&
          events.map((item, index) => (
            <Form.Item
              key={item.id}
              label={`判断项标题 ${index + 1}`}
              name={["subjects", index, "title"]}
              rules={[{ required: true }]}
            >
              <Input maxLength={60} />
            </Form.Item>
          ))}
        {!fixedChoices &&
          choices.map((item, index) => (
            <Form.Item
              key={item.id}
              label={`选项 ${index + 1}`}
              name={["choices", index, "title"]}
              rules={[{ required: true }]}
            >
              <Input maxLength={60} />
            </Form.Item>
          ))}
        <Button type="primary" htmlType="submit">
          保存修改
        </Button>
      </Form>
    </div>
  );
}

function Settlement({
  event,
  busy,
  send,
}: {
  event: EventData;
  busy: boolean;
  send: Send;
}) {
  const { modal } = App.useApp();
  const { id: marketId, numeric, choices, winner } = event;
  const [value, setValue] = useState<number | null>(null);
  const [choice, choose] = useState<string>();
  const paid =
    numeric &&
    value != null &&
    validValue(value) &&
    value >= numeric.min &&
    value <= numeric.max
      ? payout(numeric, value)
      : null;
  const result = numeric
    ? `${value} ${numeric.unit}`
    : choices.find((item) => item.id === choice)?.title;
  return (
    <div className="marketEventSettlement">
      {event.subject && (
        <div className="marketEventSettlementTitle">{event.subject}</div>
      )}
      {winner || numeric?.result != null ? (
        <Tag color="green">
          已结算：
          {numeric
            ? `${numeric.result} ${numeric.unit}`
            : choices.find((item) => item.id === winner)?.title}
        </Tag>
      ) : (
        <>
          <div className="marketSettlement">
            {numeric ? (
              <>
                <InputNumber
                  aria-label="最终结果"
                  disabled={busy}
                  min={numeric.min}
                  max={numeric.max}
                  precision={2}
                  value={value}
                  onChange={setValue}
                />
                <span>
                  {numeric.unit}（{numeric.min} 至 {numeric.max}）
                </span>
              </>
            ) : (
              <Select
                placeholder="选择胜出项"
                style={{ minWidth: 200 }}
                disabled={busy}
                value={choice}
                onChange={choose}
                options={choices.map((item) => ({
                  value: item.id,
                  label: item.title,
                }))}
              />
            )}
            <Button
              danger
              disabled={busy || !(numeric ? paid : choice)}
              onClick={() =>
                modal.confirm({
                  title: "确认结算",
                  content: `将「${event.subject ?? event.title}」结算为「${result}」？挂单将撤销并返还担保，持仓按结果兑付。此操作不可撤销。`,
                  okButtonProps: { danger: true },
                  onOk: async () => {
                    await send(() =>
                      numeric
                        ? resolveMarketValue({ marketId, value })
                        : settleMarket({ marketId, choice }),
                    );
                  },
                })
              }
            >
              结算
            </Button>
          </div>
          {paid && (
            <p>
              每份兑付：看高 {paid[0]} 金牌 · 看低 {paid[1]} 金牌
            </p>
          )}
        </>
      )}
    </div>
  );
}
