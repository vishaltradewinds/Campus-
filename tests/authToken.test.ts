import { test } from "node:test";
import assert from "node:assert/strict";
import { firebaseTokenCacheExpiry, firebaseTokenIsRevoked } from "../server/authToken";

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


const tokenWithAuthTime = (auth_time: number) => `header.${Buffer.from(JSON.stringify({ auth_time })).toString("base64url")}.signature`;

test("Firebase revocation boundary accepts a token authenticated at or after validSince", () => {
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_700), "1700", false), false);
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_701), 1700, false), false);
});

test("Firebase revocation boundary rejects a token authenticated before validSince", () => {
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_699), "1700", false), true);
});

test("Firebase revocation boundary rejects disabled accounts", () => {
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_701), "1700", true), true);
});

test("Firebase revocation boundary fails closed for missing or malformed metadata", () => {
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_701), undefined, false), true);
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_701), "not-a-number", false), true);
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_701), "   ", false), true);
  assert.equal(firebaseTokenIsRevoked(tokenWithAuthTime(1_701), "1700", undefined), true);
  assert.equal(firebaseTokenIsRevoked("not-a-jwt", "1700", false), true);
  assert.equal(firebaseTokenIsRevoked("header.e30.signature", "1700", false), true);
});
