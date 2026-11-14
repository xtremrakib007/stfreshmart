/** The message of a thrown value (Firebase errors included), or the fallback. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as {message?: unknown}).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

/**
 * Records an error that the user has been told about (or that is safe to
 * continue past) so it can still be investigated. Today this writes to the
 * browser console; an error-reporting service can be connected here.
 */
export function reportError(context: string, error: unknown): void {
  console.error(`[${context}]`, error);
}
