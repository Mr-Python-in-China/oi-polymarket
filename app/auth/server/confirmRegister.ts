"use server";

import { register } from "~prisma/sql";

import prisma from "~/db";

import { getSession } from "./sessions";

export default async function confirmRegister() {
  const session = getSession();
  const registerConfirmationInfo = session.get("registerConfirmation");
  if (!registerConfirmationInfo)
    throw new Error("No register confirmation info in session");
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(21086)`;
    return tx.$queryRawTyped(
      register(
        registerConfirmationInfo.codeforcesHandle,
        registerConfirmationInfo.codeforcesAvatar,
        registerConfirmationInfo.codeforcesSub,
        BigInt(registerConfirmationInfo.initialMoney),
      ),
    );
  });
  const id = result[0]?.id as bigint | undefined;
  if (id === undefined) throw new Error("Failed to register user");
  session.set("user", { id: String(id) });
  session.unset("registerConfirmation");
}
