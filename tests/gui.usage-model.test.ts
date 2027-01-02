import { describe, expect, it } from "vite-plus/test";
import type { UsageReport } from "../src/core/usage.js";
import {
  breakdownRows,
  chartMax,
  detailRows,
  modelDetail,
  niceMax,
  typeShares,
  usageProviders,
  usageQuery,
  usageView,
} from "../src/gui/usage-model.js";

import { REPORT, byType, model } from "./helpers/usage-report.js";

describe("Usage table", () => {
  const shared = model("p1", "shared", 4, byType(100, 300, 100, 50), []);
  const solo = model("p1", "solo", 10, byType(0, 0, 0, 100), []);
  solo.costByType = byType(0, 0, 0, 10);
  const unknown = model("p2", "shared", 0, byType(1500, 0, 0, 200), [], false);
  const report = { ...REPORT, models: [shared, solo, unknown] };
  const types = ["input", "cacheRead", "cacheWrite", "output"];
  for (const mode of ["tokens", "cost"] as const) {
    it(`orders models and contributors by ${mode} but keeps the four token categories in place`, () => {
      const expected =
        mode === "tokens" ? ["model:shared", "p1\nsolo"] : ["p1\nsolo", "model:shared"];
      const rows = detailRows(report, mode, undefined, "model").rows;
      expect(rows.map((r) => r.key)).toEqual(expected);
      expect(rows.find((r) => r.key === "model:shared")?.name).toBe("shared");
      const groups = detailRows(report, mode, undefined, "provider").rows;
      expect(groups.map((r) => r.key)).toEqual(mode === "tokens" ? ["p2", "p1"] : ["p1", "p2"]);
      expect(groups.find((r) => r.key === "p1")?.children.map((r) => r.key)).toEqual(
        mode === "tokens" ? ["p1\nshared", "p1\nsolo"] : ["p1\nsolo", "p1\nshared"],
      );
      const p1Children = groups.find((r) => r.key === "p1")?.children ?? [];
      expect(p1Children.map((r) => r.name).sort()).toEqual(["shared", "solo"]);
      expect(p1Children.every((r) => !r.name.startsWith("p1/"))).toBe(true);
      const parts = detailRows(report, mode, undefined, "type").rows;
      expect(parts.map((r) => r.key)).toEqual(types);
      expect(parts.map((r) => r.children.length)).toEqual([1, 1, 1, 2]);
      expect(parts[1].cacheHit).toBeCloseTo(0.15);
      expect(parts[3].children.map((r) => r.key)).toEqual(
        mode === "tokens" ? ["model:shared", "p1\nsolo"] : ["p1\nsolo", "model:shared"],
      );
    });
  }
  it("preserves implicit provider grouping and only forces Model for a single model", () => {
    const implicit = detailRows(
      { ...report, models: [shared, solo] },
      "cost",
      undefined,
      "provider",
    );
    expect(implicit).toMatchObject({
      by: "provider",
      single: false,
      groups: ["model", "provider", "type"],
    });
    const picked = detailRows(report, "tokens", "p1", "provider");
    expect(picked).toMatchObject({ by: "model", single: false, groups: ["model", "type"] });
    expect(picked.rows[0].children.map((r) => r.key)).toEqual(types);
    expect(picked.rows[0].children[1].cacheHit).toBeCloseTo(0.6);
    expect(picked.rows[1].children[1].cacheHit).toBeUndefined();
    expect(picked.rows[0].children[2]).toMatchObject({
      tokens: 100,
      costUsd: 0,
      unpricedTokens: 0,
    });
    const single = detailRows(report, "tokens", "p2", "type");
    expect(single).toMatchObject({ by: "model", single: true, groups: ["model"] });
    expect(single.rows[0].children[1].cacheHit).toBe(0);
    expect(single.rows[0].children[0]).toMatchObject({
      tokens: 1500,
      costUsd: 0,
      unpricedTokens: 1500,
    });
  });
  it("attributes missing prices to the relevant token types", () => {
    const mixed = { ...shared, unpricedByType: byType(50, 0, 0, 10), unpricedTokens: 60 };
    const rows = detailRows(
      { ...report, models: [mixed, unknown] },
      "cost",
      undefined,
      "type",
    ).rows;
    expect(rows.map((r) => r.unpricedTokens)).toEqual([1550, 0, 0, 210]);
  });
  it("uses the same calendar intervals for both metrics and preserves partial columns", () => {
    const history = Array.from({ length: 730 }, (_, i) => ({
      ...REPORT.days[0],
      date: new Date(Date.UTC(2026, 9, 25 + i)).toISOString().slice(0, 10),
    }));
    for (const span of [7, 30, 31, 42, 43, 90, 180, 184, 185, 365, 730]) {
      const days = history.slice(0, span);
      for (const mode of ["tokens", "cost"] as const) {
        const chart = usageView({ ...REPORT, range: "between", days }, mode, undefined).chart;
        if (span <= 42) expect(chart.dates).toEqual(days.map((d) => d.date));
        else if (span <= 184) {
          expect(chart.period).toBe("week");
          expect(chart.dates.slice(1).every((date) => new Date(date).getUTCDay() === 1)).toBe(true);
        } else {
          expect(chart.period).toBe("month");
          expect(chart.dates.slice(1).every((date) => date.endsWith("-01"))).toBe(true);
          if (span === 730) expect(chart.endDates).toContain("2028-02-29");
        }
        expect((chart.endDates ?? chart.dates).at(-1)).toBe(days.at(-1)?.date);
        expect(chart.series[1].values.reduce((a, b) => a + b, 0)).toBe(mode === "cost" ? 2 : 4000);
      }
    }
  });
  it("keeps empty weeks and the final partial week in a 90-day chart", () => {
    const history = Array.from({ length: 270 }, (_, i) => ({
      ...REPORT.days[0],
      date: new Date(Date.UTC(2026, 9, 25 + i)).toISOString().slice(0, 10),
    }));
    const days = history.slice(0, 90);
    const chart = usageView({ ...REPORT, range: "90d", days }, "cost", undefined).chart;
    expect(chart.dates).toHaveLength(14);
    expect(chart.endDates?.[0]).toBe("2026-10-25");
    expect(chart.endDates?.[13]).toBe(days[89].date);
    expect(chart.series[1].values.slice(0, 3)).toEqual([0, 2, 0]);
    expect(chart.series[1].pricing?.[1]).toEqual({ tokens: 4000, unpricedTokens: 1000 });
    const all = usageView({ ...REPORT, range: "all", days: history }, "tokens", undefined).chart;
    expect(all.period).toBe("month");
    expect(all.endDates?.[0]).toBe("2026-10-31");
    expect(all.endDates?.at(-1)).toBe(history.at(-1)?.date);
    expect(all.series[1].values[0]).toBe(4000);
  });
});

describe("Usage model aliases", () => {
  function aliasReport() {
    const vercel = model(
      "vercel",
      "deepseek/deepseek-v4.1-flash-1214",
      2,
      byType(100, 200, 0, 50),
      [],
    );
    vercel.costByType = byType(0.5, 0.25, 0, 1.25);
    const vercelFree = model(
      "vercel-free",
      "deepseek/deepseek-v4.1-flash-1214",
      1,
      byType(50, 50, 0, 0),
      [],
    );
    vercelFree.costByType = byType(0.5, 0.5, 0, 0);
    const opencode = model(
      "opencode",
      "deepseek-v4.1-flash-free",
      0,
      byType(20, 0, 0, 10),
      [],
      false,
    );
    const autodl = model("autodl", "DeepSeek-V4.1-Flash-1214", 4, byType(100, 100, 0, 100), []);
    autodl.costByType = byType(1, 1, 0, 2);
    autodl.unpricedTokens = 10;
    autodl.unpricedByType = byType(10, 0, 0, 0);
    return {
      ...REPORT,
      models: [
        vercel,
        vercelFree,
        { ...opencode, catalogModelID: "deepseek-v4.1-flash-1214" },
        autodl,
      ],
      providerNames: {
        ...REPORT.providerNames,
        vercel: "Vercel",
        "vercel-free": "Vercel Free",
        opencode: "OpenCode",
        autodl: "AutoDL",
      },
    };
  }

  it("merges confirmed provider aliases in Model and Token type rows, summing source values", () => {
    const report = aliasReport();
    const modelRows = detailRows(report, "cost", undefined, "model").rows;
    expect(modelRows).toHaveLength(1);
    expect(modelRows[0]).toMatchObject({
      key: "model:deepseek-v4.1-flash-1214",
      name: "DeepSeek V4.1 Flash 1214",
      tokens: 780,
      costUsd: 7,
      unpricedTokens: 40,
    });
    expect(
      modelRows[0].children.map((r) => [r.name, r.tokens, r.costUsd, r.unpricedTokens]),
    ).toEqual([
      ["input", 270, 2, 30],
      ["cacheRead", 350, 1.75, 0],
      ["cacheWrite", 0, 0, 0],
      ["output", 160, 3.25, 10],
    ]);
    // Cache ratio is weighted over all sources' input tokens, including unpriced sources.
    expect(modelRows[0].children[1].cacheHit).toBeCloseTo(350 / 620);

    const typeRows = detailRows(report, "cost", undefined, "type").rows;
    expect(typeRows.map((r) => r.children.length)).toEqual([1, 1, 0, 1]);
    expect(typeRows[0].children[0]).toMatchObject({
      key: "model:deepseek-v4.1-flash-1214",
      name: "DeepSeek V4.1 Flash 1214",
      tokens: 270,
      costUsd: 2,
      unpricedTokens: 30,
    });
    expect(typeRows[1].children[0]).toMatchObject({
      tokens: 350,
      costUsd: 1.75,
      unpricedTokens: 0,
    });
    expect(typeRows[3].children[0]).toMatchObject({
      tokens: 160,
      costUsd: 3.25,
      unpricedTokens: 10,
    });
    expect(typeRows[1].cacheHit).toBeCloseTo(350 / 620);
  });

  it("keeps Provider rows and source values separate without repeating the provider prefix", () => {
    const report = aliasReport();
    const rows = detailRows(report, "cost", undefined, "provider").rows;
    expect(rows.map((r) => r.key)).toEqual(["autodl", "vercel", "vercel-free", "opencode"]);
    const autodl = rows.find((row) => row.key === "autodl")!;
    expect(autodl).toMatchObject({ name: "AutoDL", tokens: 300, costUsd: 4, unpricedTokens: 10 });
    expect(autodl.children).toHaveLength(1);
    expect(autodl.children[0]).toMatchObject({
      key: "autodl\nDeepSeek-V4.1-Flash-1214",
      name: "DeepSeek-V4.1-Flash-1214",
      tokens: 300,
      costUsd: 4,
      unpricedTokens: 10,
    });
    const opencode = rows.find((row) => row.key === "opencode")!;
    expect(opencode.children[0]).toMatchObject({
      name: "deepseek-v4.1-flash-free",
      tokens: 30,
      costUsd: 0,
      unpricedTokens: 30,
    });
    for (const row of rows) {
      expect(row.children[0].name.startsWith(`${row.key}/`)).toBe(false);
    }
    const vercel = rows.find((row) => row.key === "vercel")!;
    expect(vercel).toMatchObject({ name: "Vercel", tokens: 350, costUsd: 2 });
    expect(vercel.children[0].name).toBe("deepseek/deepseek-v4.1-flash-1214");
    const vercelFree = rows.find((row) => row.key === "vercel-free")!;
    expect(vercelFree).toMatchObject({ name: "Vercel Free", tokens: 100, costUsd: 1 });
  });

  it("preserves single-model and provider-filter behavior after alias merging", () => {
    const report = aliasReport();
    const all = detailRows(report, "cost", undefined, "model");
    expect(all).toMatchObject({
      by: "model",
      single: false,
      groups: ["model", "provider", "type"],
    });
    expect(all.rows).toHaveLength(1);
    const picked = detailRows(report, "cost", "vercel", "provider");
    expect(picked).toMatchObject({ by: "model", single: true, groups: ["model"] });
    expect(picked.rows).toHaveLength(1);
    expect(picked.rows[0]).toMatchObject({
      key: "vercel\ndeepseek/deepseek-v4.1-flash-1214",
      name: "DeepSeek V4.1 Flash 1214",
      tokens: 350,
      costUsd: 2,
    });
    const free = detailRows(report, "tokens", "opencode", "type");
    expect(free).toMatchObject({ by: "model", single: true, groups: ["model"] });
    expect(free.rows[0]).toMatchObject({
      key: "opencode\ndeepseek-v4.1-flash-free",
      name: "DeepSeek V4.1 Flash 1214",
      tokens: 30,
      costUsd: 0,
      unpricedTokens: 30,
    });
  });

  it("does not merge different versions, fast/max/dated variants or unknown custom namespaces", () => {
    const report = {
      ...REPORT,
      models: [
        model("p1", "deepseek-v4.1-flash-1214", 1, byType(10, 0, 0, 0), []),
        model("p2", "DeepSeek-V4.1-Flash-1214", 1, byType(10, 0, 0, 0), []),
        model("p3", "deepseek/deepseek-v4.1-flash-1214", 1, byType(10, 0, 0, 0), []),
        model("p4", "deepseek/deepseek-v4.1-flash-fast", 1, byType(10, 0, 0, 0), []),
        model("p5", "deepseek-v4.1-flash-max", 1, byType(10, 0, 0, 0), []),
        model("p6", "deepseek-v4.1-flash-1214-20261214", 1, byType(10, 0, 0, 0), []),
        model("p7", "deepseek-v4.1-flash-1215", 1, byType(10, 0, 0, 0), []),
        model("p8", "myorg/custom-model", 1, byType(10, 0, 0, 0), []),
        model("p9", "custom-model", 1, byType(10, 0, 0, 0), []),
        model("p10", "myorg/custom-model", 1, byType(10, 0, 0, 0), []),
      ],
    };
    const rows = detailRows(report, "tokens", undefined, "model").rows;
    const names = rows.map((row) => row.name);
    expect(names.filter((name) => name === "DeepSeek V4.1 Flash 1214")).toHaveLength(1);
    expect(rows.find((row) => row.name === "DeepSeek V4.1 Flash 1214")?.tokens).toBe(30);
    for (const variant of [
      "deepseek/deepseek-v4.1-flash-fast",
      "deepseek-v4.1-flash-max",
      "deepseek-v4.1-flash-1214-20261214",
      "DeepSeek V4.1 Flash 1215",
    ]) {
      expect(names).toContain(variant);
    }
    expect(names.filter((name) => name === "myorg/custom-model")).toHaveLength(1);
    expect(rows.find((row) => row.name === "myorg/custom-model")?.tokens).toBe(20);
    expect(names).toContain("custom-model");
    expect(rows.find((row) => row.name === "custom-model")?.tokens).toBe(10);
  });

  it("keeps same-provider alias collisions separate and limits the free alias mapping", () => {
    const report = {
      ...REPORT,
      models: [
        {
          ...model("opencode", "deepseek-v4.1-flash-free", 1, byType(10, 0, 0, 0), []),
          catalogModelID: "deepseek-v4.1-flash-1214",
        },
        model("opencode", "deepseek-v4.1-flash-1214", 2, byType(20, 0, 0, 0), []),
        model("other", "deepseek-v4.1-flash-free", 3, byType(30, 0, 0, 0), []),
        model("gateway", "deepseek/deepseek-v4.1-flash-1214", 4, byType(40, 0, 0, 0), []),
      ],
    };
    const rows = detailRows(report, "cost", undefined, "model").rows;
    expect(rows.map((row) => [row.key, row.name, row.tokens])).toEqual([
      [
        "gateway\ndeepseek/deepseek-v4.1-flash-1214",
        "gateway/deepseek/deepseek-v4.1-flash-1214",
        40,
      ],
      ["other\ndeepseek-v4.1-flash-free", "deepseek-v4.1-flash-free", 30],
      ["opencode\ndeepseek-v4.1-flash-1214", "opencode/deepseek-v4.1-flash-1214", 20],
      ["opencode\ndeepseek-v4.1-flash-free", "opencode/deepseek-v4.1-flash-free", 10],
    ]);
  });

  it("does not guess a release for floating aliases or collapse unrelated custom names", () => {
    const models = [
      "openai/private",
      "anthropic/private",
      "Private",
      "private",
      "deepseek-v4.1-flash-free",
      "deepseek-v4.1-flash-1214",
    ].map((id, i) => model(i === 4 ? "opencode" : `p${i}`, id, 1, byType(10, 0, 0, 0), []));
    expect(detailRows({ ...REPORT, models }, "tokens", undefined, "model").rows).toHaveLength(6);
    models[4].catalogModelID = "deepseek-v4.1-flash-1215";
    expect(detailRows({ ...REPORT, models }, "tokens", undefined, "model").rows).toHaveLength(6);
  });

  it("sorts merged groups by their summed values in both modes", () => {
    const report = {
      ...REPORT,
      models: [
        model("p1", "deepseek/deepseek-v4.1-flash-1214", 3, byType(100, 0, 0, 0), []),
        model("p2", "deepseek/deepseek-v4.1-flash-1214", 4, byType(100, 0, 0, 0), []),
        model("p3", "solo-model", 6, byType(50, 0, 0, 0), []),
      ],
    };
    expect(detailRows(report, "cost", undefined, "model").rows.map((row) => row.name)).toEqual([
      "DeepSeek V4.1 Flash 1214",
      "solo-model",
    ]);
    expect(detailRows(report, "tokens", undefined, "model").rows.map((row) => row.name)).toEqual([
      "DeepSeek V4.1 Flash 1214",
      "solo-model",
    ]);
    report.models[2].tokensByType = byType(300, 0, 0, 0);
    report.models[2].tokens = 300;
    expect(detailRows(report, "tokens", undefined, "model").rows.map((row) => row.name)).toEqual([
      "solo-model",
      "DeepSeek V4.1 Flash 1214",
    ]);
    expect(detailRows(report, "cost", undefined, "model").rows.map((row) => row.name)).toEqual([
      "DeepSeek V4.1 Flash 1214",
      "solo-model",
    ]);
  });
});

describe("GUI usage question", () => {
  const base = { range: "7d", scope: "all", from: "2026-10-01", to: "2026-10-27" } as const;

  it("asks for the range, or the session with or without its subagents", () => {
    expect(usageQuery(base)).toEqual({ range: "7d" });
    expect(usageQuery({ ...base, scope: "tree", sessionID: "ses_1" })).toEqual({
      range: "session",
      sessionID: "ses_1",
    });
    expect(usageQuery({ ...base, scope: "session", sessionID: "ses_1" })).toEqual({
      range: "session",
      sessionID: "ses_1",
      subagents: false,
    });
    // No session on screen: nothing to ask.
    expect(usageQuery({ ...base, scope: "session" })).toBeUndefined();
  });

  it("asks for Between only with two dates in order", () => {
    expect(usageQuery({ ...base, range: "between" })).toEqual({
      range: "between",
      from: "2026-10-01",
      to: "2026-10-27",
    });
    expect(usageQuery({ ...base, range: "between", from: "2026-10-28" })).toBeUndefined();
    expect(usageQuery({ ...base, range: "between", to: "" })).toBeUndefined();
  });
});

describe("GUI usage view", () => {
  it("totals every provider in cost, with shares, token kinds and cache savings", () => {
    const view = usageView(REPORT, "cost", undefined);
    expect(view.total).toBe(8);
    expect(view.sessions).toBe(5);
    expect(view.requests).toBe(1_234);
    expect(view.providers.map((row) => [row.name, row.share, row.color])).toEqual([
      ["Anthropic", 0.75, 0],
      ["OpenAI", 0.25, 1],
    ]);
    expect(view.tokens).toEqual({
      processed: 5_000,
      cachedInput: 1_300,
      uncachedInput: 2_100,
      output: 1_600,
    });
    expect(view.byType).toEqual(byType(4, 2, 0, 2));
    expect(view.cacheSavingsUsd).toBe(1.5);
    expect(view.unpricedShare).toBe(0.2);
  });

  it("charts each provider's days over every day of the report", () => {
    const { chart } = usageView(REPORT, "tokens", undefined);
    expect(chart.dates).toEqual(["2026-10-25", "2026-10-26", "2026-10-27"]);
    expect(chart.series.map((series) => [series.providerID, series.values])).toEqual([
      ["anthropic", [400, 0, 600]],
      ["openai", [0, 3_000, 1_000]],
    ]);
    expect(chartMax(chart)).toBe(3_000);
  });

  it("charts sparse hours by provider and model, falling back to days for older reports", () => {
    const report = structuredClone(REPORT);
    const date = "2026-10-27";
    report.range = "today";
    report.hours = [0, 1, 2].map((h) => ({
      startMs: new Date(2026, 9, 27, h).getTime(),
      date,
      start: `0${h}:00`,
      end: `0${h + 1}:00`,
    }));
    const [opus, sol, free] = report.models;
    opus.hours = [
      { index: 0, costUsd: 2, tokens: 400, unpricedTokens: 0 },
      { index: 2, costUsd: 4, tokens: 600, unpricedTokens: 0 },
    ];
    sol.hours = [{ index: 2, costUsd: 2, tokens: 3_000, unpricedTokens: 0 }];
    free.hours = [{ index: 0, costUsd: 0, tokens: 1_000, unpricedTokens: 1_000 }];
    const cost = usageView(report, "cost", undefined);
    expect(cost.total).toBe(8);
    expect(cost.chart.hours).toEqual(report.hours);
    expect(cost.chart.series.map((s) => [s.providerID, s.values])).toEqual([
      ["anthropic", [2, 0, 4]],
      ["openai", [0, 0, 2]],
    ]);
    expect(chartMax(cost.chart)).toBe(6);
    const tokens = usageView(report, "tokens", undefined);
    expect(tokens.total).toBe(5_000);
    expect(chartMax(tokens.chart)).toBe(3_600);
    const picked = usageView(report, "tokens", "openai");
    expect(picked.total).toBe(4_000);
    expect(picked.chart.series.map((s) => s.values)).toEqual([[1_000, 0, 3_000]]);
    const detail = modelDetail(report, "tokens", "openai\nfree", "openai");
    expect(detail?.chart.series.map((s) => s.values)).toEqual([[1_000, 0, 0]]);

    delete free.hours;
    const fallback = usageView(report, "tokens", undefined).chart;
    expect(fallback.hours).toBeUndefined();
    expect(fallback.series.map((s) => s.values)).toEqual([
      [400, 0, 600],
      [0, 3_000, 1_000],
    ]);
  });

  it("lists providers by tokens in Tokens", () => {
    const view = usageView(REPORT, "tokens", undefined);
    expect(view.total).toBe(5_000);
    expect(view.providers.map((row) => [row.providerID, row.share])).toEqual([
      ["openai", 0.8],
      ["anthropic", 0.2],
    ]);
  });

  it("shows one provider's own numbers when it is picked, keeping its color", () => {
    const view = usageView(REPORT, "cost", "openai");
    expect(view.total).toBe(2);
    expect(view.sessions).toBe(4);
    expect(view.requests).toBe(234);
    expect(usageView(REPORT, "cost", "anthropic").requests).toBe(1_000);
    expect(view.providers.map((row) => [row.providerID, row.share, row.color])).toEqual([
      ["openai", 1, 1],
    ]);
    expect(view.tokens.processed).toBe(4_000);
    // The report's cache savings cover every provider.
    expect(view.cacheSavingsUsd).toBeUndefined();
    expect(view.chart.series.map((series) => series.providerID)).toEqual(["openai"]);
  });

  it("lists the providers it can filter by, with OpenCode's names", () => {
    expect(usageProviders(REPORT)).toEqual([
      ["anthropic", "Anthropic"],
      ["openai", "OpenAI"],
    ]);
  });
});

describe("GUI usage breakdown", () => {
  it("lists models most first, with shares, cache hits and the unpriced ones", () => {
    const rows = breakdownRows(REPORT, "tokens", "model", undefined);
    expect(rows.map((row) => [row.name, row.value, row.priced])).toEqual([
      ["sol", 3_000, true],
      ["opus", 1_000, true],
      ["free", 1_000, false],
    ]);
    expect(rows[0]?.share).toBe(0.6);
    // opus read 800 of its 900 input tokens from the cache.
    expect(rows[1]?.cache?.text).toBe("88%");
    // free has no cache numbers.
    expect(rows[2]?.cache).toBeUndefined();
  });

  it("lists providers, marking one whose tokens all lack a price", () => {
    const rows = breakdownRows(REPORT, "cost", "provider", undefined);
    expect(rows.map((row) => [row.key, row.value, row.share, row.priced])).toEqual([
      ["anthropic", 6, 0.75, true],
      ["openai", 2, 0.25, true],
    ]);
  });

  it("lists days with tokens, newest first, for the picked provider", () => {
    const rows = breakdownRows(REPORT, "tokens", "day", "openai");
    expect(rows.map((row) => [row.name, row.tokens, row.costUsd])).toEqual([
      ["2026-10-27", 1_000, 0],
      ["2026-10-26", 3_000, 2],
    ]);
    expect(rows[1]?.share).toBeCloseTo(0.75);
  });

  it("marks a day priced only when a model with a price used tokens on it", () => {
    const priced = (providerID: string | undefined) =>
      breakdownRows(REPORT, "cost", "day", providerID).map((row) => [row.name, row.priced]);
    // On the 27th, OpenAI used only its model without a price.
    expect(priced("openai")).toEqual([
      ["2026-10-27", false],
      ["2026-10-26", true],
    ]);
    expect(priced(undefined)).toEqual([
      ["2026-10-27", true],
      ["2026-10-26", true],
      ["2026-10-25", true],
    ]);
  });

  it("marks each day of a model priced by its own prompts, when the price depends on prompt size", () => {
    // Cursor's grok: the 25th's prompt was over 200k tokens, without a price; the 26th's was priced.
    const grok = {
      ...model("cursor", "grok", 3, byType(301_000, 0, 0, 0), [
        { date: "2026-10-25", costUsd: 0, tokens: 300_000, priced: false },
        { date: "2026-10-26", costUsd: 3, tokens: 1_000, priced: true },
      ]),
      unpricedTokens: 300_000,
    };
    const report: UsageReport = { ...REPORT, models: [grok] };
    expect(
      breakdownRows(report, "cost", "day", "cursor").map((row) => [row.name, row.priced]),
    ).toEqual([
      ["2026-10-26", true],
      ["2026-10-25", false],
    ]);
  });

  it("gives a model's popup its share, cost per million tokens and own chart", () => {
    const detail = modelDetail(REPORT, "cost", "anthropic\nopus", undefined);
    expect(detail?.share).toBe(0.75);
    expect(detail?.perMillionUsd).toBe(6_000);
    expect(detail?.chart.series.map((series) => series.values)).toEqual([[2, 0, 4]]);
    expect(modelDetail(REPORT, "cost", "openai\nfree", undefined)?.perMillionUsd).toBeUndefined();
    expect(modelDetail(REPORT, "cost", "nobody\nnothing", undefined)).toBeUndefined();
  });
});

describe("GUI chart and by-type helpers", () => {
  it("rounds the axis up to 1, 2 or 5 times a power of ten", () => {
    expect([0, 0.3, 1, 1.2, 3_000, 7_100].map(niceMax)).toEqual([1, 0.5, 1, 2, 5_000, 10_000]);
  });

  it("splits the by-type values into shares", () => {
    expect(typeShares(byType(1, 2, 0, 1)).map((part) => [part.type, part.share])).toEqual([
      ["input", 0.25],
      ["cacheRead", 0.5],
      ["cacheWrite", 0],
      ["output", 0.25],
    ]);
    expect(typeShares(byType(0, 0, 0, 0)).every((part) => part.share === 0)).toBe(true);
  });
});
