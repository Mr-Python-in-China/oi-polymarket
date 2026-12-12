import { jwtVerify } from "jose";
import { z } from "zod";

const profile = z.object({
  sub: z.hex().length(64),
  handle: z.string().trim().min(1).max(128),
  avatar: z.url({ protocol: /^https?$/ }),
  rating: z.number().int().min(-2000).max(100000).optional(),
});
export async function verifyCodeforces(
  body: unknown,
  clientId: string,
  secret: string,
) {
  const { id_token } = z.object({ id_token: z.string().min(1) }).parse(body);
  // Provider metadata: https://codeforces.com/.well-known/openid-configuration
  const { payload } = await jwtVerify(
    id_token,
    new TextEncoder().encode(secret),
    {
      algorithms: ["HS256"],
      issuer: "https://codeforces.com",
      audience: clientId,
      requiredClaims: ["sub", "exp", "iat"],
      clockTolerance: 15,
    },
  );
  if (!payload.iat || payload.iat > Math.floor(Date.now() / 1000) + 15)
    throw Error("Invalid issuance time");
  return profile.parse(payload);
}
