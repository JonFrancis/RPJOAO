export function sessionElapsedSeconds(startedAt, endedAt = null, now = Date.now(), pausedAt = null, pausedSeconds = 0) {
  const start = new Date(startedAt).getTime();
  const end = pausedAt ? new Date(pausedAt).getTime() : endedAt ? new Date(endedAt).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const paused = Number.isFinite(pausedSeconds) ? Math.max(0, Math.floor(pausedSeconds)) : 0;
  return Math.max(0, Math.floor((end - start) / 1000) - paused);
}
