export async function getCampusContent() {
  try {
    const response = await fetch(new URL('echo-api/content', location.href), {signal:AbortSignal.timeout(2500)});
    if (response.ok) return await response.json();
  } catch { /* the bundled campus stays available offline */ }
  return {placements:[], animals:[], story:[], types:[]};
}
