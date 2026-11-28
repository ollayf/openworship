export function reconnectDelay(n: number): number {
  return Math.min(10_000, 1000 * 2 ** Math.max(0, n));
}
