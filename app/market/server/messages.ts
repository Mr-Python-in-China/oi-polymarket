import "server-only";

export function orderMessage(status: string | null) {
  switch (status) {
    case "FILLED":
      return "全部成交";
    case "PARTIALLY_FILLED":
      return "已部分成交，其余份额已挂单";
    case "OPEN":
      return "挂单成功";
    case "CANCELLED":
      return "原订单已撤销，未重新挂单";
    default:
      return "请在我的订单中核对状态";
  }
}

const errors: Record<string, string> = {
  "Market not found": "找不到市场",
  "Settlement required": "仅全部结算后才可隐藏市场",
  "Invalid market edit": "请检查市场类型及选项归属",
  "Duplicate subject": "同组判断项标题不能重复",
  "Insufficient balance": "可用金牌不足",
  "Insufficient holdings": "可用持仓不足",
  closed: "已截止，无法下单",
  "Exam already started": "已开考或没有设置开考时间",
  "Invalid numeric result": "结算结果不在有效范围内",
  "Expected numeric settlement": "此市场须按数值结算",
  "Still open": "截止后才可结算",
  "Permission denied": "没有操作权限",
  "Already settled": "该市场已结算",
  "already filled": "订单已全部成交",
  Idempotency: "请求已处理，请刷新后再试",
};

export function commandError(e: unknown) {
  const msg = String(e);
  const expected = Object.entries(errors).find(([k]) => msg.includes(k))?.[1];
  if (expected) return { error: expected };
  return { uncertain: true, error: "未收到确认，请先核对操作结果" };
}
