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

export function normalizeMarketCommand(raw: unknown) {
  if (typeof raw !== "object" || raw === null || !("event" in raw)) return raw;
  const { event, ...rest } = raw;
  if ("marketId" in rest && rest.marketId !== event) return null;
  return { ...rest, marketId: event };
}
