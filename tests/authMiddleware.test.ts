import { test } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response, NextFunction } from "express";
import { createFirebaseIdTokenMiddleware } from "../server/authMiddleware";

const token = `header.${Buffer.from(JSON.stringify({ auth_time: 1_700 })).toString("base64url")}.signature`;

function harness(authorization = `Bearer ${token}`) {
  const state: { status?: number; body?: unknown; identity?: unknown; idToken?: unknown; nextCalls: number } = { nextCalls: 0 };
  const req = { header: (name: string) => name.toLowerCase() === "authorization" ? authorization : undefined } as unknown as Request;
  const res = {
    locals: {},
    status(code: number) { state.status = code; return this; },
    json(body: unknown) { state.body = body; return this; },
  } as unknown as Response;
  Object.defineProperty(res, "locals", { get: () => ({ set identity(value: unknown) { state.identity = value; }, set firebaseIdToken(value: unknown) { state.idToken = value; } }) });
  const next = (() => { state.nextCalls += 1; }) as NextFunction;
  return { req, res, next, state };
}

test("Firebase Express middleware accepts a valid account and attaches verified identity", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({
    getApiKey: () => "test-key",
    fetcher: async () => new Response(JSON.stringify({ users: [{ localId: "user-1", email: "u@example.test", validSince: "1700", disabled: false }] }), { status: 200 }),
  });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.nextCalls, 1);
  assert.equal(h.state.identity && (h.state.identity as { uid: string }).uid, "user-1");
  assert.equal(h.state.idToken, token);
});

test("Firebase Express middleware rejects disabled accounts", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({
    getApiKey: () => "test-key",
    fetcher: async () => new Response(JSON.stringify({ users: [{ localId: "user-disabled", validSince: "1700", disabled: true }] }), { status: 200 }),
  });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.status, 401);
  assert.equal(h.state.nextCalls, 0);
});

test("Firebase Express middleware rejects tokens authenticated before the revocation boundary", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({
    getApiKey: () => "test-key",
    fetcher: async () => new Response(JSON.stringify({ users: [{ localId: "user-revoked", validSince: "1701", disabled: false }] }), { status: 200 }),
  });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.status, 401);
  assert.equal(h.state.nextCalls, 0);
});

test("Firebase Express middleware fails closed when Firebase omits revocation metadata", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({
    getApiKey: () => "test-key",
    fetcher: async () => new Response(JSON.stringify({ users: [{ localId: "user-metadata-missing" }] }), { status: 200 }),
  });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.status, 401);
  assert.equal(h.state.nextCalls, 0);
});

test("Firebase Express middleware rejects invalid credentials with 401", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({ getApiKey: () => "test-key", fetcher: async () => new Response("{}", { status: 400 }) });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.status, 401);
  assert.equal(h.state.nextCalls, 0);
});

test("Firebase Express middleware maps throttling and upstream failures to 503", async () => {
  for (const status of [429, 500, 503]) {
    const h = harness();
    const middleware = createFirebaseIdTokenMiddleware({ getApiKey: () => "test-key", fetcher: async () => new Response("{}", { status }) });
    await middleware(h.req, h.res, h.next);
    assert.equal(h.state.status, 503);
    assert.equal(h.state.nextCalls, 0);
  }
});

test("Firebase Express middleware fails closed on malformed lookup responses", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({ getApiKey: () => "test-key", fetcher: async () => new Response("not-json", { status: 200 }) });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.status, 503);
  assert.equal(h.state.nextCalls, 0);
});

test("Firebase Express middleware returns 503 when the bounded lookup times out", async () => {
  const h = harness();
  const middleware = createFirebaseIdTokenMiddleware({
    getApiKey: () => "test-key",
    timeoutMs: 5,
    fetcher: async (_input, init) => new Promise<globalThis.Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }),
  });
  await middleware(h.req, h.res, h.next);
  assert.equal(h.state.status, 503);
  assert.equal(h.state.nextCalls, 0);
});

test("Firebase Express middleware requires a bearer token and configured API key", async () => {
  const noToken = harness("");
  await createFirebaseIdTokenMiddleware({ getApiKey: () => "test-key" })(noToken.req, noToken.res, noToken.next);
  assert.equal(noToken.state.status, 401);
  const noKey = harness();
  await createFirebaseIdTokenMiddleware({ getApiKey: () => undefined })(noKey.req, noKey.res, noKey.next);
  assert.equal(noKey.state.status, 401);
});
