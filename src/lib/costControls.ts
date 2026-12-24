export type AiMode = "fallback" | "gemini-free" | "ollama";

export type CostControlEnvironment = Record<string, string | undefined>;

/** Unknown AI modes fail closed to deterministic parsing. Hosted AI requires two explicit acknowledgements. */
export function resolveAiMode(env: CostControlEnvironment): AiMode {
  const requested = env.AI_MODE;
  if (requested === "ollama") return "ollama";
  if (requested === "gemini-free" && env.AI_EXTERNAL_PROVIDER_APPROVED === "true" && env.AI_ZERO_COST_ACK === "true") return "gemini-free";
  return "fallback";
}

/** Live payment order creation is off unless the operator explicitly enables it. */
export function isPaymentProcessingEnabled(env: CostControlEnvironment): boolean {
  return env.PAYMENTS_ENABLED === "true";
}

/** Prevent an "ollama" setting from silently calling a remote/hosted endpoint. */
export function isLocalOllamaEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}
