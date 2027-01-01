export function canLoadDashboardData(loadEnabled, signal) {
  return Boolean(loadEnabled && !signal?.aborted);
}
