import z from "zod";

import jsonCodec from "./jsonCodec";

const oauthStateZ = jsonCodec(
  z.object({
    nonce: z.uuid(),
    to: z
      .string()
      .refine(
        (v) =>
          v.startsWith("/") &&
          !v.startsWith("//") &&
          !v.includes("\\") &&
          Array.from(v).every((c) => c.charCodeAt(0) >= 32),
      ),
    origin: z.url(),
  }),
);

export default oauthStateZ;
