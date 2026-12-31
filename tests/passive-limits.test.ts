import { expect, it } from "vite-plus/test";
import { responseLimits, socketLimits } from "../src/core/passive-limits.js";

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

it("reads OpenAI periods from actual window lengths and preserves zero usage", () => {
  const rows = responseLimits(
    "openai",
    headers({
      "x-codex-primary-window-minutes": "10079",
      "x-codex-primary-used-percent": "0",
      "x-codex-secondary-window-minutes": "300",
      "x-codex-secondary-used-percent": "37.5",
      "x-codex-secondary-reset-at": "1800000000",
    }),
  );
  expect(rows).toMatchObject([
    { id: "openai.weekly", percentRemaining: 100 },
    {
      id: "openai.five_hour",
      percentRemaining: 62.5,
      resetsAt: new Date(1800000000000).toISOString(),
    },
  ]);
});

it("reads Claude fractions without inventing an unseen period", () => {
  expect(
    responseLimits(
      "anthropic",
      headers({
        "anthropic-ratelimit-unified-7d-utilization": "0.28",
      }),
    ),
  ).toMatchObject([{ id: "anthropic.weekly", percentRemaining: 72 }]);
  expect(responseLimits("anthropic", headers({}))).toEqual([]);
});

it("rejects missing, ambiguous or malformed usage", () => {
  const raw = {
    "x-codex-primary-window-minutes": "300",
    "x-codex-secondary-window-minutes": "299",
  };
  expect(responseLimits("openai", headers(raw))).toEqual([]);
  expect(
    responseLimits(
      "openai",
      headers({
        ...raw,
        "x-codex-primary-used-percent": "101",
        "x-codex-secondary-used-percent": "",
      }),
    ),
  ).toEqual([]);
  expect(
    responseLimits(
      "openai",
      headers({
        ...raw,
        "x-codex-primary-used-percent": "10",
        "x-codex-secondary-used-percent": "13",
      }),
    ),
  ).toEqual([]);
});

it("only accepts Codex quota events and ignores unrelated meters", () => {
  const event = {
    type: "codex.rate_limits",
    rate_limits: {
      primary: { window_minutes: 299, used_percent: 100 },
    },
  };
  expect(socketLimits(JSON.stringify(event))).toMatchObject([
    { window: "five_hour", percentRemaining: 0 },
  ]);
  expect(socketLimits(JSON.stringify({ ...event, limit_name: "other" }))).toEqual([]);
  expect(socketLimits('{"type":"codex.rate_limits",')).toEqual([]);
  expect(socketLimits('{"type":"response.completed"}')).toEqual([]);
});
