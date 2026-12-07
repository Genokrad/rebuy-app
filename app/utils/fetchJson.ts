// Fetch for our own /api/* routes from the embedded admin. App Bridge adds the
// session token to every same-origin fetch; the routes authenticate with it.
export async function fetchJson<Result>(url: string, init?: RequestInit): Promise<Result> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (HTTP ${response.status})`);
  }
  return (await response.json()) as Result;
}
