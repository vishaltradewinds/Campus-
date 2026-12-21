import type { NextFunction, Request, Response, RequestHandler } from "express";
import { safeErrorCode } from "../src/lib/safeError";
import { firebaseTokenIsRevoked } from "./authToken";

interface VerifiedIdentity { uid: string; email?: string | null }
interface FirebaseLookupResponse {
  users?: Array<{ localId?: string; email?: string; validSince?: string; disabled?: boolean }>;
}

export interface FirebaseTokenMiddlewareOptions {
  getApiKey?: () => string | undefined;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export function createFirebaseIdTokenMiddleware(
  options: FirebaseTokenMiddlewareOptions = {},
): RequestHandler {
  const getApiKey = options.getApiKey ?? (() => process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY);
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5_000;

  return async (req: Request, res: Response, next: NextFunction) => {
    const authorization = req.header("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const apiKey = getApiKey();
    if (!token || !apiKey) return res.status(401).json({ error: "Authentication required" });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: token }),
          signal: controller.signal,
        },
      );
      // Invalid credentials are client errors. Throttling and upstream failures
      // are availability failures and must not be misreported as bad credentials.
      if (!response.ok) {
        if (response.status === 429 || response.status >= 500) {
          return res.status(503).json({ error: "Authentication service unavailable" });
        }
        return res.status(401).json({ error: "Invalid or revoked authentication token" });
      }

      let data: FirebaseLookupResponse;
      try {
        data = await response.json() as FirebaseLookupResponse;
      } catch {
        return res.status(503).json({ error: "Authentication service unavailable" });
      }
      const firebaseUser = data.users?.[0];
      if (!firebaseUser?.localId) return res.status(401).json({ error: "Invalid authentication token" });
      if (firebaseTokenIsRevoked(token, firebaseUser.validSince, firebaseUser.disabled)) {
        return res.status(401).json({ error: "Authentication token has been revoked or account is disabled" });
      }

      res.locals.identity = { uid: firebaseUser.localId, email: firebaseUser.email } satisfies VerifiedIdentity;
      res.locals.firebaseIdToken = token;
      return next();
    } catch (error) {
      console.error("Firebase token verification failed", safeErrorCode(error));
      return res.status(503).json({ error: "Authentication service unavailable" });
    } finally {
      clearTimeout(timeout);
    }
  };
}
