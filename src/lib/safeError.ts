const SAFE_ERROR_CODES = new Set([
  'permission-denied', 'unauthenticated', 'unavailable', 'deadline-exceeded',
  'not-found', 'already-exists', 'failed-precondition', 'resource-exhausted',
  'internal', 'unknown', 'invalid-argument', 'aborted', 'cancelled',
  'auth/invalid-user-token', 'auth/id-token-expired', 'auth/user-disabled',
]);

export function safeErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object' || !('code' in error)) return 'unknown';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && SAFE_ERROR_CODES.has(code) ? code : 'unknown';
}
