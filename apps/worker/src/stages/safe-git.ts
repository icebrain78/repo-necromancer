/** Git helpers must never abort a job (e.g. test fakes leave no git repo behind). */
export async function safeGit<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.error('[worker] git helper failed:', err instanceof Error ? err.message : err);
    return fallback;
  }
}
