import { cache } from "react";

import prisma from "~/db";

import { getSession } from "./sessions";

export const getUser = cache(async () => {
  const session = getSession();
  const uid = session.get("user")?.id;
  const user =
    uid === undefined
      ? undefined
      : await prisma.user
          .findUnique({ where: { id: BigInt(uid) } })
          .then((u) => {
            if (!u)
              throw new Error(`Internal Error: User with id ${uid} not found`);
            return u;
          });
  return user;
});
