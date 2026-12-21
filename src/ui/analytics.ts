// Product analytics hook. Calls are no-ops until a provider is installed with setAnalyticsProvider()
// (e.g. Plausible, PostHog or a web game portal SDK), so features can report events from day one
// without depending on any vendor. Never send personal data: event names and small, non-identifying
// properties only.

export type AnalyticsProps = Record<string, string | number | boolean>;
export type AnalyticsProvider = (event: string, props?: AnalyticsProps) => void;

let provider: AnalyticsProvider | null = null;
const queue: [string, AnalyticsProps | undefined][] = [];

export function setAnalyticsProvider(p: AnalyticsProvider | null): void {
  provider = p;
  if (p) for (const [event, props] of queue.splice(0)) p(event, props);
}

/** records a product event (queued, max 50, until a provider is installed) */
export function track(event: string, props?: AnalyticsProps): void {
  try {
    if (provider) provider(event, props);
    else if (queue.length < 50) queue.push([event, props]);
  } catch {
    // analytics must never break the game
  }
}
