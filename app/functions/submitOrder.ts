"use server";

import { placeOrder } from "~/market/server/commands/trading";
import { orderInput } from "~/market/server/validation/order";
import { getUser } from "~/utils/getUser";

export default async function submitOrder(unsafeData: unknown) {
  const user = await getUser();
  if (!user) throw new Error("Permission denied");
  return placeOrder(user.id, orderInput.parse(unsafeData));
}
