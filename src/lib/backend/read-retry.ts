/**
 * Reads (GET) are tried once more after a short pause when the network dropped the request or
 * Cloudflare answered that the Worker was briefly unreachable (502, 503, 504). Phones on a weak
 * mobile network lose single requests often; one quiet retry spares the person a "Retry" button.
 * Changes (POST, PATCH, DELETE) are never repeated here: a swap or a payment may have gone through.
 * A read that ran into its time limit is not repeated either: the person has waited long enough.
 */
export const READ_RETRY_DELAYS_MS: readonly number[] = [700];

/** Gateway answers that mean the request did not reach a working Worker. */
export const RETRY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isAbort(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
}

export async function withReadRetry(
  attempt: () => Promise<Response>,
  { delays = READ_RETRY_DELAYS_MS, wait = sleep }: { delays?: readonly number[]; wait?: (ms: number) => Promise<void> } = {},
): Promise<Response> {
  for (let i = 0; ; i++) {
    const last = i >= delays.length;
    try {
      const res = await attempt();
      if (last || !RETRY_STATUSES.has(res.status)) return res;
    } catch (err) {
      if (last || isAbort(err)) throw err;
    }
    await wait(delays[i]);
  }
}
