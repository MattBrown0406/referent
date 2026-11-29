import { OfflineError } from '../../lib/errors';
import { isServerUnreachable } from '../../lib/store';
import { newUuid } from '../../lib/cases';

// Every table's PK is a Postgres `uuid` column, so client-generated ids MUST be
// valid UUIDs — a prefixed string like `p-1785096121092-t1etoz4` is rejected with
// "invalid input syntax for type uuid" on sync. The prefix argument is kept so
// call sites read the same, but it is intentionally unused.
export function makeId(_prefix?: string) {
  return newUuid();
}

// A create that failed on the way (no signal, a timeout), not one the server
// refused: worth retrying as is, with the same ids (the server treats a
// same-id retry that already landed as a success). The data layer says so
// with OfflineError; anything else is a refusal.
export function isRetryable(error: unknown): boolean {
  return error instanceof OfflineError || isServerUnreachable(error);
}

export async function withTimeout<T>(operation: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(`${label} after ${timeoutMs / 1000} seconds.`)), timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
