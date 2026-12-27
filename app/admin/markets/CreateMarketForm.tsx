import {
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useRef, useSyncExternalStore } from "react";

import { createMarket } from "~/admin/markets/server/mutations";
import { categories, type CreateMarketInput } from "~/market/types";

import type { Send } from "./CreateMarketDrawer";
const kinds = {
  single: "互斥选项",
  independent: "独立判断",
  numeric: "数值预测",
};
const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;
type Values = Omit<CreateMarketInput, "deadline" | "examAt"> & {
  deadline: Dayjs;
  examAt?: Dayjs;
};
export default function CreateMarketForm({
  busy,
  send,
}: {
  busy: boolean;
  send: Send;
}) {
  const [form] = Form.useForm<Values>();
  const structure = Form.useWatch("structure", form);
  const deadline = Form.useWatch("deadline", form);
  const examAt = Form.useWatch("examAt", form);
  const local = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const timezone = (value?: Dayjs) =>
    local ? `UTC${(value ?? dayjs()).format("Z")}` : "UTC+00:00";
  const retry = useRef<{ body: string; key: string } | null>(null);
  function submit(values: Values) {
    const input = {
      ...values,
      bounds: values.structure === "numeric" ? values.bounds : undefined,
      deadline: values.deadline.valueOf(),
      examAt: values.examAt?.valueOf(),
      choices:
        values.structure === "numeric" ? ["看高", "看低"] : values.choices,
    };
    const body = JSON.stringify(input);
    const key =
      retry.current?.body === body ? retry.current.key : crypto.randomUUID();
    retry.current = { body, key };
    void send(() => createMarket({ ...input, key }));
  }
  return (
    <Form
      form={form}
      disabled={busy}
      layout="vertical"
      initialValues={{
        structure: "single",
        category: categories[0],
        choices: ["是", "否"],
      }}
      onFinish={submit}
    >
      <Form.Item label="市场标题" name="title" rules={[{ required: true }]}>
        <Input maxLength={120} />
      </Form.Item>
      <Form.Item label="市场类型" name="structure">
        <Select
          options={options(kinds)}
          onChange={(value) =>
            form.setFieldValue(
              "choices",
              value === "single" ? ["是", "否"] : ["", ""],
            )
          }
        />
      </Form.Item>
      <Form.Item label="赛事" name="category">
        <Select
          options={categories.map((value) => ({ value, label: value }))}
        />
      </Form.Item>
      <Space wrap>
        <Form.Item label={`开考时间 (${timezone(examAt)})`} name="examAt">
          <DatePicker showTime format="YYYY-MM-DD HH:mm" />
        </Form.Item>
        <Form.Item
          label={`截止时间 (${timezone(deadline)})`}
          name="deadline"
          rules={[{ required: true }]}
        >
          <DatePicker showTime format="YYYY-MM-DD HH:mm" />
        </Form.Item>
      </Space>
      <Form.Item
        label="结算规则"
        name="description"
        rules={[{ required: true }]}
      >
        <Input.TextArea rows={4} maxLength={2000} />
      </Form.Item>
      {structure === "numeric" ? (
        <Space wrap align="start">
          <Form.Item
            label="下限"
            name={["bounds", "min"]}
            initialValue={0}
            rules={[{ required: true }]}
          >
            <InputNumber min={-1000000} max={1000000} precision={2} />
          </Form.Item>
          <Form.Item
            label="上限"
            name={["bounds", "max"]}
            initialValue={600}
            dependencies={[["bounds", "min"]]}
            rules={[
              { required: true },
              () => ({
                validator: (_, value) =>
                  value > form.getFieldValue(["bounds", "min"])
                    ? Promise.resolve()
                    : Promise.reject(new Error("上限必须大于下限")),
              }),
            ]}
          >
            <InputNumber min={-1000000} max={1000000} precision={2} />
          </Form.Item>
          <Form.Item
            label="单位"
            name={["bounds", "unit"]}
            initialValue="分"
            rules={[{ required: true }]}
          >
            <Input maxLength={8} />
          </Form.Item>
        </Space>
      ) : (
        <Form.List name="choices">
          {(fields, { add, remove }) => (
            <>
              {fields.map(({ key, name }) => (
                <Space.Compact block key={key}>
                  <Form.Item
                    name={name}
                    rules={[{ required: true }]}
                    style={{ flex: 1 }}
                  >
                    <Input
                      aria-label={`选项 ${name + 1}`}
                      placeholder={
                        structure === "independent" ? "独立判断项" : "选项"
                      }
                      maxLength={60}
                    />
                  </Form.Item>
                  <Button
                    disabled={busy || fields.length <= 2}
                    onClick={() => remove(name)}
                  >
                    移除
                  </Button>
                </Space.Compact>
              ))}
              <Form.Item>
                <Button
                  disabled={busy || fields.length >= 16}
                  onClick={() => add("")}
                >
                  添加选项
                </Button>
              </Form.Item>
            </>
          )}
        </Form.List>
      )}
      <Button type="primary" loading={busy} htmlType="submit">
        确认创建
      </Button>
    </Form>
  );
}
