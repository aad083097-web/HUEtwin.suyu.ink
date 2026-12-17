export async function getCampusContent() {
  const url = new URL('echo-api/content', location.href);
  for (const timeout of [5000, 6000]) {
    try {
      const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(timeout) });
      if (response.ok) return await response.json();
      if (response.status < 500) break;
    } catch { /* A transient network failure gets one retry. */ }
  }
  return {placements:[], animals:[], story:[], types:[]};
}
