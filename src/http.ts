const TIMEOUT_MS = 30_000;

/** GET a JSON document. `source` names the service in error messages. */
export async function fetchJson(
  source: string,
  url: string,
  headers: Record<string, string> = {}
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (res.status === 400) {
      throw new Error(`${source} didn't understand the request (400). Check the IDs and the date.`);
    }
    if (!res.ok) throw new Error(`${source} returned ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`${source} timed out after ${TIMEOUT_MS / 1000}s. Try again in a moment.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
