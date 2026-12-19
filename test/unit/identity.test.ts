import { randomUUID } from "node:crypto";

import { SignJWT } from "jose";
import { it, expect } from "vitest";

import state from "../../app/auth/oauthState";
import { verifyCodeforces } from "../../app/auth/server/codeforces";

const testKey = randomUUID();
async function issue(exp = "1h") {
  return {
    id_token: await new SignJWT({
      sub: "af".repeat(32),
      handle: "Example",
      avatar: "https://example.org/avatar.png",
      rating: 1520,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("https://codeforces.com")
      .setAudience("local-test")
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(new TextEncoder().encode(testKey)),
  };
}
it("accepts a signed profile with the correct audience", async () => {
  expect(
    await verifyCodeforces(await issue(), "local-test", testKey),
  ).toMatchObject({ handle: "Example", rating: 1520 });
});
it("rejects invalid signatures, expired claims and other recipients", async () => {
  const token = await issue();
  await expect(
    verifyCodeforces(token, "local-test", randomUUID()),
  ).rejects.toThrow(/signature/i);
  await expect(verifyCodeforces(token, "unrelated", testKey)).rejects.toThrow(
    /aud/i,
  );
  await expect(
    verifyCodeforces(await issue("-120s"), "local-test", testKey),
  ).rejects.toThrow(/exp/i);
});
it.each(["https://example.org", "//example.org", "/\\invalid", "/\t/invalid"])(
  "requires a same-site destination: %s",
  (to) => {
    expect(
      state.safeDecode(
        JSON.stringify({
          nonce: randomUUID(),
          origin: "https://example.org",
          to,
        }),
      ).success,
    ).toBe(false);
  },
);
