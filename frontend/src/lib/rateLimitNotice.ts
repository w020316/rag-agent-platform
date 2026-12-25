export interface RateLimitNoticeState {
  until: number;
  autoRetry: boolean;
}

type Listener = (state: RateLimitNoticeState | null) => void;

const listeners = new Set<Listener>();
let current: RateLimitNoticeState | null = null;

export function pushRateLimitRetry(seconds: number, autoRetry = true) {
  const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 2;
  current = { until: Date.now() + safeSeconds * 1000, autoRetry };
  for (const fn of listeners) fn(current);
}

export function clearRateLimitRetry() {
  if (!current) return;
  current = null;
  for (const fn of listeners) fn(null);
}

export function subscribeRateLimitNotice(fn: Listener) {
  listeners.add(fn);
  fn(current);
  return () => {
    listeners.delete(fn);
  };
}
