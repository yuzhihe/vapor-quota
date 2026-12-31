/** Read only quota metadata from an existing model response. No request or body reads. */
import { isRecord } from "../lib/json-guards.js";
import type { QuotaRow, QuotaWindow } from "./types.js";
import { WINDOWS } from "./windows.js";

type Provider = "openai" | "anthropic";
type HeaderReader = { get(name: string): string | null };

function numeric(input: unknown): number | undefined {
  if (typeof input === "string" && /^\d+(?:\.\d+)?$/.test(input.trim())) input = Number(input);
  return typeof input === "number" && Number.isFinite(input) ? input : undefined;
}

function period(value: unknown): QuotaWindow | undefined {
  const minutes = numeric(value);
  if (minutes === undefined) return;
  // Some endpoints truncate remaining seconds down to the nearest minute.
  for (const window of ["hour", "five_hour", "day", "week"] as const) {
    const length = WINDOWS[window].lengthMs! / 60_000;
    if (minutes === length || minutes === length - 1) return window;
  }
  if (minutes === 43_200 || minutes === 43_199) return "month";
}

function reading(
  providerId: Provider,
  window: QuotaWindow | undefined,
  usage: unknown,
  reset: unknown,
): QuotaRow[] {
  const value = numeric(usage);
  if (!window || value === undefined || value < 0) return [];
  const used = providerId === "anthropic" ? value * 100 : value;
  if (used > 100) return [];
  const seconds = numeric(reset);
  const resetMs = seconds === undefined ? undefined : seconds * 1_000;
  const key = window === "week" ? "weekly" : window === "month" ? "monthly" : window;
  return [
    {
      id: `${providerId}.${key}`,
      providerId,
      type: "quota",
      label: WINDOWS[window].label,
      window,
      method: "remote_api",
      authority: "provider_reported",
      prominence: "primary",
      percentRemaining: Math.round((100 - used) * 10_000) / 10_000,
      ...(resetMs !== undefined && resetMs > 0 && resetMs <= 8.64e15
        ? { resetsAt: new Date(resetMs).toISOString() }
        : {}),
    },
  ];
}

/** Never choose arbitrarily between two buckets claiming the same period. */
function distinct(rows: QuotaRow[]) {
  return rows.filter((row) => rows.filter((other) => other.id === row.id).length === 1);
}

export function responseLimits(provider: Provider, headers: HeaderReader): QuotaRow[] {
  if (provider === "anthropic") {
    return (["five_hour", "week"] as const).flatMap((window) => {
      const prefix = `anthropic-ratelimit-unified-${WINDOWS[window].short}`;
      return reading(
        provider,
        window,
        headers.get(`${prefix}-utilization`),
        headers.get(`${prefix}-reset`),
      );
    });
  }
  return distinct(
    ["primary", "secondary"].flatMap((slot) => {
      const prefix = `x-codex-${slot}`;
      return reading(
        provider,
        period(headers.get(`${prefix}-window-minutes`)),
        headers.get(`${prefix}-used-percent`),
        headers.get(`${prefix}-reset-at`),
      );
    }),
  );
}

export function socketLimits(frame: string): QuotaRow[] {
  if (frame.length > 65_536 || !frame.includes('"codex.rate_limits"')) return [];
  let event: unknown;
  try {
    event = JSON.parse(frame);
  } catch {
    return [];
  }
  if (!isRecord(event) || event.type !== "codex.rate_limits" || !isRecord(event.rate_limits))
    return [];
  const name = event.metered_limit_name ?? event.limit_name;
  if (name != null && name !== "codex") return [];
  return distinct(
    [event.rate_limits.primary, event.rate_limits.secondary].flatMap((slot) =>
      isRecord(slot)
        ? reading("openai", period(slot.window_minutes), slot.used_percent, slot.reset_at)
        : [],
    ),
  );
}
