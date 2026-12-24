import test from "node:test";
import assert from "node:assert/strict";
import { isPaymentProcessingEnabled, resolveAiMode } from "../src/lib/costControls";

test("AI defaults to deterministic fallback when unset or invalid", () => {
  assert.equal(resolveAiMode({}), "fallback");
  assert.equal(resolveAiMode({ AI_MODE: "unexpected" }), "fallback");
  assert.equal(resolveAiMode({ AI_MODE: "gemini-free", AI_ZERO_COST_ACK: "true" }), "fallback");
});

test("hosted Gemini requires both explicit provider approval and zero-cost acknowledgement", () => {
  assert.equal(resolveAiMode({ AI_MODE: "gemini-free", AI_ZERO_COST_ACK: "true", AI_EXTERNAL_PROVIDER_APPROVED: "false" }), "fallback");
  assert.equal(resolveAiMode({ AI_MODE: "gemini-free", AI_ZERO_COST_ACK: "false", AI_EXTERNAL_PROVIDER_APPROVED: "true" }), "fallback");
  assert.equal(resolveAiMode({ AI_MODE: "gemini-free", AI_ZERO_COST_ACK: "true", AI_EXTERNAL_PROVIDER_APPROVED: "true" }), "gemini-free");
});

test("local Ollama mode does not require hosted-provider approval", () => {
  assert.equal(resolveAiMode({ AI_MODE: "ollama" }), "ollama");
});

test("live payment processing is disabled unless explicitly enabled", () => {
  assert.equal(isPaymentProcessingEnabled({}), false);
  assert.equal(isPaymentProcessingEnabled({ PAYMENTS_ENABLED: "false" }), false);
  assert.equal(isPaymentProcessingEnabled({ PAYMENTS_ENABLED: "TRUE" }), false);
  assert.equal(isPaymentProcessingEnabled({ PAYMENTS_ENABLED: "true" }), true);
});

test("Ollama is restricted to a loopback endpoint in strict zero-billing mode", async () => {
  const { isLocalOllamaEndpoint } = await import("../src/lib/costControls");
  assert.equal(isLocalOllamaEndpoint("http://127.0.0.1:11434"), true);
  assert.equal(isLocalOllamaEndpoint("http://localhost:11434"), true);
  assert.equal(isLocalOllamaEndpoint("http://[::1]:11434"), true);
  assert.equal(isLocalOllamaEndpoint("https://api.example.com"), false);
  assert.equal(isLocalOllamaEndpoint("http://10.0.0.5:11434"), false);
  assert.equal(isLocalOllamaEndpoint("http://localhost.attacker.example:11434"), false);
  assert.equal(isLocalOllamaEndpoint("https://127.0.0.1:11434"), false);
  assert.equal(isLocalOllamaEndpoint("file:///tmp/ollama"), false);
  assert.equal(isLocalOllamaEndpoint("not-a-url"), false);
});
