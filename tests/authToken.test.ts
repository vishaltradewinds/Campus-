import { test } from "node:test";
import assert from "node:assert/strict";
import { firebaseTokenCacheExpiry } from "../server/authToken";

const tokenWithExp = (exp: number) => `header.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.signature`;

test("Firebase token cache never outlives the signed token expiry", () => {
  const now = 1_000_000;
  assert.equal(firebaseTokenCacheExpiry(tokenWithExp(1_120), now), 1_120_000);
});

test("Firebase token cache is capped at five minutes", () => {
  const now = 1_000_000;
  assert.equal(firebaseTokenCacheExpiry(tokenWithExp(9_999), now), now + 300_000);
});

test("expired or malformed tokens are not cached", () => {
  const now = 1_000_000;
  assert.equal(firebaseTokenCacheExpiry(tokenWithExp(999), now), null);
  assert.equal(firebaseTokenCacheExpiry("not-a-jwt", now), null);
  assert.equal(firebaseTokenCacheExpiry("a.e30.c", now), null);
});
