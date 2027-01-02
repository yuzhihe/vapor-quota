import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  answer,
  first,
  host,
  keyed,
  named,
  nodes,
  props,
  settle,
  type Tree,
} from "./helpers/rune-host.js";
import { REPORT } from "./helpers/usage-report.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
const text = (tree: Tree) =>
  nodes(tree)
    .map((node) => node.text)
    .join(" ");
async function loaded(report = REPORT, mode = "cost") {
  const h = host();
  h.calls[0].finish(answer("OpenAI"));
  await settle();
  h.commands.usage.run();
  h.call("usage").reply({ report });
  await settle();
  if (mode === "cost") nodes(h.status()).find((n) => n.key === "view.cost")?.onPress!();
  return h;
}
describe("Rune usage dialog", () => {
  it("matches the measured template geometry across the container breakpoints", async () => {
    const report = structuredClone(REPORT);
    report.days = Array.from({ length: 7 }, (_, i) => ({
      ...REPORT.days[0],
      date: `2026-10-${21 + i}`,
    }));
    const h = await loaded(report, "tokens");
    for (const [width, pad, tab, filters, ruler, plot, details, valueSize] of [
      [480, 16, 64, 10, 42, 280, 8, 20],
      [441, 16, 64, 10, 42, 241, 8, 20],
      [440, 13, 55, 7, 39, 371, 9, 20],
      [360, 11, 55, 7, 34, 300, 7, 18],
      [328, 11, 55, 7, 34, 268, 7, 18],
      [288, 11, 55, 7, 34, 228, 7, 17],
    ]) {
      h.strip({ ...props, width: width + 32 });
      const tree = h.status();
      expect(tree).toMatchObject({ pt: 13, pb: 16, radius: 5, gap: 29 });
      expect(keyed(tree, "views")).toMatchObject({ gap: 2, pad: 2, radius: 4 });
      expect(keyed(tree, "view.usage")).toMatchObject({ w: tab, h: 26, radius: 2 });
      expect(keyed(tree, "filters")).toMatchObject({
        px: filters,
        gap: width > 440 ? 22 : width > 360 ? 7 : 4,
      });
      expect(keyed(tree, "report")).toMatchObject({
        pl: pad,
        pr: pad + 4,
        pt: width > 440 ? 32 : 28,
        kind: width > 440 ? "row" : "col",
      });
      expect(keyed(tree, "view.tokens").children?.[1]).toMatchObject({
        size: valueSize,
        noWrap: true,
      });
      expect(keyed(tree, "ruler")).toMatchObject({ w: ruler, h: 132 });
      expect(keyed(tree, "plot").w).toBe(plot);
      expect(keyed(tree, "plot.inner").children?.[1].children).toHaveLength(7);
      expect(keyed(tree, "details")).toMatchObject({ px: details, pt: width > 440 ? 32 : 28 });
      expect(nodes(tree).some((n) => n.key === "time.pointer" || n.key?.startsWith("fade."))).toBe(
        false,
      );
      const bar = keyed(tree, "day.2026-10-25");
      expect(bar.children?.[0].w).toBeCloseTo(Math.min(23, (plot / 7) * 0.49));
      bar.onHover!({ entered: true });
      const tip = keyed(h.status(), "tip.day.2026-10-25");
      expect(tip.pin!.left + Number(tip.w)).toBeLessThanOrEqual(plot + ruler);
      expect(tip.pin!.left).toBeGreaterThanOrEqual(ruler);
      bar.onHover!({ entered: false });
    }
    expect(h.calls.map((c) => c.method)).toEqual(["snapshot", "usage"]);
    h.dispose();
  });
  it("switches keyboard groups and collapses the open breakdown before closing", async () => {
    const h = await loaded(REPORT, "tokens");
    keyed(h.status(), "metrics").onKey!({ keyName: "ArrowDown" });
    expect(keyed(h.status(), "view.cost").fill).toBeDefined();
    keyed(h.status(), "metrics").onKey!({ keyName: "Home" });
    expect(keyed(h.status(), "view.tokens").fill).toBeDefined();
    keyed(h.status(), "breakdown.openai\nsol").onPress!();
    expect(keyed(h.status(), "part.input")).toBeDefined();
    h.status().onKey!({ keyName: "Escape" });
    expect(nodes(h.status()).some((n) => n.key === "part.input")).toBe(false);
    keyed(h.status(), "views").onKey!({ keyName: "ArrowLeft" });
    expect(keyed(h.status(), "view.limits").fill).toBeDefined();
    expect(h.calls.map((c) => c.method)).toEqual(["snapshot", "usage"]);
    h.dispose();
  });
  it("uses stationary refresh feedback and instantaneous panning with reduced motion", async () => {
    const report = structuredClone(REPORT);
    report.range = "30d";
    report.days = Array.from({ length: 30 }, (_, i) => ({
      ...REPORT.days[0],
      date: `2026-10-${String(i + 1).padStart(2, "0")}`,
    }));
    const h = await loaded(report);
    Object.assign(h.view, { reducedMotion: true });
    const left = () => keyed(h.status(), "plot.inner").pin!.left;
    const start = left();
    keyed(h.status(), "earlier").onPress!();
    expect(left()).toBe(start + 54);
    expect(keyed(h.status(), "view.cost").matched).toBeUndefined();
    expect(keyed(h.status(), "view.usage").matched).toBeUndefined();
    named(h.status(), "Refresh").onPress!();
    expect(keyed(h.status(), "busy").children?.[0].name).toBe("quota-loading");
    h.call("usage").reply({ report });
    await settle();
    vi.advanceTimersByTime(900);
    expect(keyed(h.status(), "done").enter).toBeUndefined();
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps a large token total fully visible and uses one paired arrow icon", async () => {
    const report = structuredClone(REPORT);
    report.models[0].tokensByType.input = 151_295_000;
    report.models[0].tokens = 151_295_000;
    const h = await loaded(report, "tokens");
    for (const width of [1280, 440, 360]) {
      h.strip({ ...props, width });
      const total = keyed(h.status(), "view.tokens");
      const value = total.children?.find((child) => child.text?.endsWith("M"));
      expect(value?.text).toBe("151.3M");
      expect(value).toMatchObject({ noWrap: true });
      expect(value).not.toMatchObject({ truncate: true });
      if (width === 1280) expect(total.w).toBe(108);
      else expect(Number(total.minW)).toBeGreaterThanOrEqual(90);
    }
    h.dispose();
  });
  it.each([
    [1_000, "1.0K"],
    [12_345, "12.3K"],
    [999_949, "999.9K"],
    [999_950, "1.0M"],
    [1_234_567, "1.2M"],
    [999_949_999, "999.9M"],
    [999_950_000, "1.0B"],
    [1_234_567_890, "1.2B"],
  ])("formats %i tokens as %s throughout the readout", async (count, expected) => {
    const report = structuredClone(REPORT);
    report.models = [report.models[0]];
    report.models[0].tokens = count;
    report.models[0].tokensByType = { input: count, cacheRead: 0, cacheWrite: 0, output: 0 };
    report.models[0].days[0].tokens = count;
    const h = await loaded(report, "tokens");
    expect(text(keyed(h.status(), "view.tokens"))).toContain(expected);
    const bar = keyed(h.status(), "day.2026-10-25");
    expect(bar.help).toContain(`Total ${expected} (${count.toLocaleString("en-US")})`);
    bar.onHover!({ entered: true });
    expect(text(keyed(h.status(), "tip.day.2026-10-25"))).toContain(expected);
    h.dispose();
  });
  it.each([
    [0, "$0.00"],
    [0.0468, "$0.05"],
    [2, "$2.00"],
    [12.345, "$12.35"],
  ])("formats cost %s as %s in the chart and total", async (cost, expected) => {
    const report = structuredClone(REPORT);
    report.models = [report.models[0]];
    report.models[0].costUsd = cost;
    report.models[0].days[0].costUsd = cost;
    const h = await loaded(report);
    expect(text(keyed(h.status(), "view.cost"))).toContain(expected);
    const bar = keyed(h.status(), "day.2026-10-25");
    expect(bar.help).toContain(`Total ${expected}`);
    bar.onHover!({ entered: true });
    expect(text(keyed(h.status(), "tip.day.2026-10-25"))).toContain(expected);
    h.dispose();
  });
  it("reserves space for long costs without moving the plot when switching units", async () => {
    const report = structuredClone(REPORT);
    report.models[0].days[0].costUsd = 1_234;
    const h = await loaded(report, "tokens");
    const tokenRuler = Number(keyed(h.status(), "ruler").w);
    const tokenPlot = Number(keyed(h.status(), "plot").w);
    keyed(h.status(), "view.cost").onPress!();
    const costRuler = Number(keyed(h.status(), "ruler").w);
    const costPlot = Number(keyed(h.status(), "plot").w);
    expect(costRuler).toBeGreaterThan(50);
    expect(costRuler).toBe(tokenRuler);
    expect(costPlot).toBe(tokenPlot);
    h.dispose();
  });
  it("uses one paired arrow rather than two clipped chevrons", async () => {
    const h = host(first, null, "", "dark", { OpenAsync: async () => null });
    h.calls[0].finish(answer("OpenAI"));
    await settle();
    h.commands.usage.run();
    h.call("usage").reply({ report: REPORT });
    await settle();
    const pair = nodes(keyed(h.status(), "filter.range")).filter((node) => node.kind === "icon");
    expect(pair).toMatchObject([{ name: "quota-pair" }]);
    h.dispose();
  });
  it("shows calendar months with years and the actual selected date bounds", async () => {
    const report = structuredClone(REPORT);
    report.range = "all";
    report.days = Array.from({ length: 365 }, (_, i) => ({
      ...REPORT.days[0],
      date: new Date(Date.UTC(2026, 9, 25 + i)).toISOString().slice(0, 10),
    }));
    const h = await loaded(report);
    expect(keyed(h.status(), "trend").label).toBe("Monthly cost");
    expect(keyed(h.status(), "day.2026-10-25").help).toContain("Oct 25–31, 2026");
    expect(keyed(h.status(), "day.2027-10-01").help).toContain("Oct 1–24, 2027");
    keyed(h.status(), "view.tokens").onPress!();
    expect(keyed(h.status(), "trend").label).toBe("Monthly tokens");
    expect(text(keyed(h.status(), "plot.inner"))).toContain("Oct ’27");
    h.dispose();
  });
  it("enables panning for overflowing daily ranges and hides arrows at the edges", async () => {
    const report = structuredClone(REPORT);
    report.range = "30d";
    report.days = Array.from({ length: 30 }, (_, i) => ({
      ...REPORT.days[0],
      date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    }));
    const h = await loaded(report);
    h.strip({ ...props, width: 512 });
    const fullWidth = keyed(h.status(), "plot").w;
    expect(fullWidth).toBeLessThan(540);
    expect(keyed(h.status(), "plot.inner").w).toBe(540);
    expect(keyed(h.status(), "time.pointer")).toBeDefined();
    keyed(h.status(), "view.tokens").onPress!();
    expect(keyed(h.status(), "plot.inner").w).toBe(540);
    expect(keyed(h.status(), "plot").w).toBe(fullWidth);
    h.strip({ ...props, width: 360 });
    const plot = () => keyed(h.status(), "plot");
    expect(keyed(plot(), "time.pointer")).toBeDefined();
    expect(keyed(plot(), "earlier")).toBeDefined();
    expect(nodes(plot()).some((node) => node.key === "later")).toBe(false);
    keyed(plot(), "earlier").onPress!();
    vi.advanceTimersByTime(160);
    expect(keyed(plot(), "later")).toBeDefined();
    expect(keyed(plot(), "fade.right").gradient).toBeDefined();
    plot().onKey!({ keyName: "Home" });
    expect(nodes(plot()).some((node) => node.key === "earlier")).toBe(false);
    expect(keyed(plot(), "later")).toBeDefined();
    plot().onKey!({ keyName: "End" });
    expect(nodes(plot()).some((node) => node.key === "later")).toBe(false);
    h.dispose();
  });
  it.each(["light", "dark"] as const)(
    "draws the %s menu and discards old choices on navigation",
    async (theme) => {
      const h = host(first, null, "", theme, undefined, true);
      h.calls[0].finish(answer("OpenAI"));
      await settle();
      h.commands.usage.run();
      h.call("usage").reply({ report: REPORT });
      await settle();
      keyed(h.status(), "filter.range").onPress!();
      const list = h.choices()!;
      expect(list).toMatchObject({
        pad: 5,
        gap: 2,
        focusGroup: true,
        fill: { hex: theme === "dark" ? "#303030" : "#ffffff" },
      });
      expect(list.children?.every((row) => row.h === 32)).toBe(true);
      expect(
        list.children?.filter((row) => row.label?.endsWith(", selected")).map((row) => row.label),
      ).toEqual(["7 days, selected"]);
      keyed(list, "filter.range.0").onPress!();
      await settle();
      expect(h.choices()).toBeNull();
      expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
      keyed(h.status(), "filter.range").onPress!();
      const stale = keyed(h.choices()!, "filter.range.2");
      h.route({ ...first, id: "other" });
      await settle();
      const afterNavigation = h.calls.length;
      stale.onPress!();
      await settle();
      expect(h.choices()).toBeNull();
      expect(h.calls).toHaveLength(afterNavigation);
      h.dispose();
    },
  );
  it("opens a paired filter menu at the trigger, checks the selection and ignores cancellation", async () => {
    const OpenAsync = vi.fn(async () => null as string | null);
    const h = host(first, null, "", "light", { OpenAsync });
    h.calls[0].finish(answer("OpenAI"));
    await settle();
    h.commands.usage.run();
    h.call("usage").reply({ report: REPORT });
    await settle();
    const range = keyed(h.status(), "filter.range");
    expect(range).toMatchObject({ menuTrigger: true, label: "Date range: 7 days" });
    expect(text(range).trim()).toBe("7 days");
    range.onPress!();
    await settle();
    expect(OpenAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        anchorKey: "filter.range",
        items: expect.arrayContaining([
          expect.objectContaining({ title: "7 days", checked: true }),
        ]),
      }),
    );
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(1);
    OpenAsync.mockResolvedValueOnce("filter.range.0");
    range.onPress!();
    await settle();
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
    expect(h.calls.some((c) => c.method === "refresh")).toBe(false);
    h.dispose();
  });
  it("keeps a full rotation visible on a fast reply without delaying the data", async () => {
    const h = await loaded();
    named(h.status(), "Refresh").onPress!();
    const glyph = () => keyed(h.status(), "busy").children?.[0].name;
    expect(glyph()).toBe("quota-refresh");
    named(h.status(), "Refresh").onPress!();
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
    h.call("usage").reply({ report: REPORT });
    await settle();
    vi.advanceTimersByTime(210);
    expect(glyph()).toBe("quota-refresh-7");
    vi.advanceTimersByTime(240);
    expect(glyph()).toBe("quota-refresh");
    vi.advanceTimersByTime(449);
    expect(glyph()).toBe("quota-refresh-14");
    expect(text(h.status())).not.toContain("Reading OpenCode");
    named(h.status(), "Refresh").onPress!();
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(named(h.status(), "Refresh").help).toBe("Refreshed");
    vi.advanceTimersByTime(800);
    expect(named(h.status(), "Refresh").help).toBe("Refresh usage history");
    expect(h.calls.some((c) => c.method === "refresh")).toBe(false);
    h.dispose();
  });
  it("does not report success on failure or leak the timer into another tab", async () => {
    const h = await loaded();
    named(h.status(), "Refresh").onPress!();
    h.call("usage").fail("history unavailable");
    await settle();
    expect(text(h.status())).toContain("history unavailable");
    vi.advanceTimersByTime(900);
    expect(named(h.status(), "Refresh").help).toBe("Refresh usage history");
    named(h.status(), "Refresh").onPress!();
    h.call("usage").reply({ report: REPORT });
    await settle();
    keyed(h.status(), "view.limits").onPress!();
    vi.advanceTimersByTime(900);
    expect(named(h.status(), "Refresh").help).toBe("Refresh account limits");
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("clears the drawn readout on filter, metric and settings changes", async () => {
    const h = await loaded(REPORT, "tokens");
    const hover = () => keyed(h.status(), "day.2026-10-27").onHover!({ entered: true });
    const tips = () => nodes(h.status()).filter((n) => n.key?.startsWith("tip."));
    hover();
    expect(tips()).toHaveLength(1);
    keyed(h.status(), "view.cost").onPress!();
    expect(tips()).toHaveLength(0);
    hover();
    keyed(h.status(), "filter.provider").onChange!({ value: "openai" });
    expect(tips()).toHaveLength(0);
    hover();
    named(h.status(), "Settings").onPress!();
    named(h.status(), "Back").onPress!();
    expect(tips()).toHaveLength(0);
    h.dispose();
  });
  it.each(["dark", "light"] as const)(
    "uses short dates and compact token units in the %s readout",
    async (theme) => {
      for (const mist of [false, true]) {
        const h = host(first, null, "", theme);
        h.calls[0].finish(answer("OpenAI", 1, mist ? { "layout.mistChart": true } : {}));
        await settle();
        h.commands.usage.run();
        h.call("usage").reply({ report: REPORT });
        await settle();
        const bar = keyed(h.status(), "day.2026-10-25");
        expect(nodes(h.status()).some((n) => n.key?.startsWith("tip."))).toBe(false);
        bar.onHover!({ entered: true });
        const tip = keyed(h.status(), "tip.day.2026-10-25");
        expect(tip).toMatchObject({
          kind: "row",
          shadow: "floating",
          pin: { left: expect.any(Number), bottom: expect.any(Number) },
          px: 8,
          py: 5,
        });
        expect(nodes(keyed(h.status(), "plot")).some((n) => n.key === tip.key)).toBe(false);
        expect(bar.help).toBeUndefined();
        expect(tip.children).toHaveLength(2);
        const [date, value] = tip.children!;
        expect(date.text).toBe("Oct 25");
        expect(value).toMatchObject({ tabular: true, size: 12, weight: "semibold" });
        expect(value.text).toMatch(/^(?:\d+|\d+\.\d[KMB])$/);
        expect(tip.maxW).toBeLessThan(180);
        const palette =
          theme === "dark" ? (mist ? "#9eb3ca" : "#9e9e9e") : mist ? "#526e8e" : "#7b7b7b";
        expect(bar.children![0].fill).toEqual({ hex: palette });
        const next = keyed(h.status(), "day.2026-10-26");
        next.onHover!({ entered: true });
        bar.onHover!({ entered: false });
        expect(text(keyed(h.status(), "tip.day.2026-10-26"))).toContain("Oct 26");
        next.onHover!({ entered: false });
        expect(nodes(h.status()).some((n) => n.key?.startsWith("tip."))).toBe(false);
        expect(h.calls).toHaveLength(2);
        h.dispose();
      }
    },
  );
  it("opens Usage on Tokens and switches both metrics without reloading", async () => {
    const h = await loaded(REPORT, "tokens");
    const tabs = () => keyed(h.status(), "views").children!;
    expect(tabs().map(({ label, fill }) => [label, !!fill])).toEqual([
      ["Limits", false],
      ["Usage", true],
    ]);
    const count = h.calls.length;
    expect(keyed(h.status(), "view.tokens").fill).toEqual({ hex: "#404040" });
    expect(text(keyed(h.status(), "view.cost"))).toContain("API estimate $8.00");
    keyed(h.status(), "view.cost").onPress!();
    expect(h.calls).toHaveLength(count);
    keyed(h.status(), "view.tokens").onPress!();
    expect(h.calls).toHaveLength(count);
    expect(tabs().map((tab) => !!tab.fill)).toEqual([false, true]);
    keyed(h.status(), "view.limits").onPress!();
    expect(tabs().map((tab) => !!tab.fill)).toEqual([true, false]);
    h.dispose();
  });
  it("keeps sibling keys unique throughout the dialog including Rune's default pill key", async () => {
    const h = await loaded();
    const usage = h.status();
    h.commands.quota.run();
    for (const tree of [usage, h.status()]) {
      for (const node of nodes(tree)) {
        const keys = (node.children ?? []).map((child) => child.key).filter(Boolean);
        expect(new Set(keys).size, keys.join(", ")).toBe(keys.length);
        expect(keys).not.toContain("pill");
      }
    }
    h.dispose();
  });
  it("keeps a fitting timeline stationary and shows the month only on the first date", async () => {
    const h = await loaded();
    const plot = keyed(h.status(), "plot");
    expect(plot.scrollX).toBeUndefined();
    expect(plot.onDrag).toBeUndefined();
    expect(plot.w).toBe(280);
    expect(plot.children).toHaveLength(1);
    const inner = keyed(plot, "plot.inner");
    expect(inner).toMatchObject({ kind: "col", gap: 6 });
    const [bars, ticks] = inner.children!;
    expect(bars).toMatchObject({ kind: "row", w: inner.w });
    expect(ticks).toMatchObject({ kind: "row", w: inner.w });
    expect(ticks.children?.map((node) => node.text)).toEqual(["Oct 25", "26", "27"]);
    expect(Number(plot.h)).toBeGreaterThanOrEqual(Number(bars.h) + 22);
    h.dispose();
  });
  it("renders rolling hours with aligned ticks, empty intervals and filtered model hints", async () => {
    const report = structuredClone(REPORT);
    report.range = "24h";
    const start = new Date(2026, 9, 26, 12, 20).getTime();
    const clock = (i: number) => String((12 + i) % 24).padStart(2, "0") + ":00";
    report.hours = Array.from({ length: 25 }, (_, i) => ({
      startMs: start + i * 3_600_000 - (i ? 20 * 60_000 : 0),
      date: i < 12 ? "2026-10-26" : "2026-10-27",
      start: i ? clock(i) : "12:20",
      end: i === 24 ? "12:20" : clock(i + 1),
    }));
    for (const model of report.models) {
      const { costUsd, tokens, unpricedTokens } = model;
      model.hours = [{ index: model.priced ? 24 : 0, costUsd, tokens, unpricedTokens }];
    }
    const h = await loaded(report);
    expect(keyed(h.status(), "trend").label).toBe("Hourly cost");
    const [bars, ticks] = keyed(h.status(), "plot.inner").children!;
    expect(bars.children).toHaveLength(25);
    expect(bars.w).toBe(450);
    expect(bars.children![24].children![0].w).toBe(10);
    expect(keyed(h.status(), "time.pointer")).toBeDefined();
    expect(ticks.w).toBe(bars.w);
    function checkAxis() {
      const inner = keyed(h.status(), "plot.inner");
      const visible = inner.children![1].children!;
      expect(visible.length).toBeGreaterThanOrEqual(3);
      const left = -(inner.pin?.left ?? 0);
      const right = left + Number(keyed(h.status(), "plot").w);
      for (const [index, tick] of visible.entries()) {
        expect(text(tick).trim()).toMatch(/^(00|04|08|12|16|20):00$/u);
        expect(tick.pin!.left).toBeGreaterThanOrEqual(left);
        expect(tick.pin!.left + Number(tick.w)).toBeLessThanOrEqual(right);
        if (index) expect(tick.pin!.left - visible[index - 1].pin!.left).toBe(72);
      }
    }
    checkAxis();
    expect(text(ticks)).toContain("12:00");
    expect(bars.children![0].help).toContain("Oct 26 12:20–13:00");
    expect(bars.children![0].help).toMatch(/OpenAI —.*Total —/u);
    expect(bars.children![1].children).toHaveLength(0);
    expect(bars.children![1].help).toContain("Total $0.00");
    expect(bars.children![24].help).toMatch(/Oct 27 12:00–12:20.*Total \$8\.00/u);
    expect(bars.children![24].onPress).toBeUndefined();
    keyed(h.status(), "view.tokens").onPress!();
    expect(keyed(h.status(), "trend").label).toBe("Hourly tokens");
    const latest = "hour." + report.hours[24].startMs;
    expect(keyed(h.status(), latest).help).toContain("Total 4.0K");
    keyed(h.status(), "filter.provider").onChange!({ value: "openai" });
    expect(keyed(h.status(), latest).help).toContain("Total 3.0K");
    h.strip({ ...props, width: 360 });
    expect(keyed(h.status(), "report").kind).toBe("col");
    checkAxis();
    const plot = () => keyed(h.status(), "plot");
    expect(nodes(plot()).some((n) => n.key === "later")).toBe(false);
    const wheel = () => keyed(plot(), "time.scroll");
    const left = () => keyed(plot(), "plot.inner").pin!.left;
    const initial = left();
    expect(initial).toBeLessThan(0);
    wheel().onScroll!({ dx: -3, dy: 0, precise: true });
    expect(left()).toBe(initial + 3);
    expect(keyed(plot(), latest)).toBeDefined();
    wheel().onScroll!({ dx: -8, dy: 0, precise: true });
    expect(left()).toBe(initial + 11);
    checkAxis();
    expect(keyed(plot(), "fade.right")).toBeDefined();
    wheel().onScroll!({ dx: 0, dy: 1, shift: true });
    expect(keyed(plot(), latest)).toBeDefined();
    wheel().onScroll!({ dx: -2, dy: 10, precise: true });
    expect(keyed(plot(), latest)).toBeDefined();
    keyed(plot(), "earlier").onPress!();
    vi.advanceTimersByTime(80);
    expect(left()).toBeGreaterThan(initial);
    expect(left()).toBeLessThan(initial + 54);
    vi.advanceTimersByTime(80);
    expect(nodes(plot()).find((n) => n.key?.startsWith("hour."))?.key).toBeDefined();
    expect(left()).toBe(initial + 54);
    expect(keyed(plot(), "fade.right")).toBeDefined();
    keyed(plot(), "later").onPress!();
    vi.advanceTimersByTime(160);
    expect(left()).toBe(initial);
    expect(keyed(plot(), latest)).toBeDefined();
    plot().onKey!({ keyName: "Home" });
    expect(Math.abs(left())).toBe(0);
    checkAxis();
    expect(nodes(plot()).some((n) => n.key === "fade.left")).toBe(false);
    expect(keyed(plot(), "hour." + start)).toBeDefined();
    const pointer = () => keyed(plot(), "time.pointer");
    pointer().onPointerMove!({ x: 9, buttons: 0, inside: true });
    expect(text(keyed(h.status(), "tip.hour." + start))).toContain("1.0K");
    pointer().onPointerDown!({ x: 160, button: "left" });
    expect(nodes(h.status()).some((n) => n.key?.startsWith("tip."))).toBe(false);
    expect(plot().cursor).toBe("grabbing");
    pointer().onPointerMove!({ x: 158.5, buttons: 1, inside: true });
    expect(Math.abs(left())).toBe(0);
    pointer().onPointerMove!({ x: 80, buttons: 1, inside: true });
    pointer().onPointerUp!();
    expect(plot().cursor).toBe("default");
    expect(left()).toBeCloseTo(-80);
    expect(keyed(plot(), "fade.left")).toBeDefined();
    plot().onKey!({ keyName: "End" });
    h.strip({ ...props, width: 1280 });
    expect(keyed(h.status(), "report").kind).toBe("row");
    expect(keyed(h.status(), "hour." + start).help).toContain("Total 1.0K");
    keyed(h.status(), "breakdown.openai\nsol").onPress!();
    expect(keyed(h.status(), "hour." + start).help).toContain("Total 1.0K");
    expect(keyed(h.status(), "part.input")).toBeDefined();
    expect(keyed(h.status(), latest).help).toContain("Total 3.0K");
    h.dispose();
  });
  it("places whole-hour ticks inside legacy rolling buckets without relabelling the data", async () => {
    const report = structuredClone(REPORT);
    report.range = "24h";
    report.hours = ["09:32", "10:32", "11:32"].map((start, i) => ({
      startMs: i * 3_600_000,
      date: "2026-10-27",
      start,
      end: `${10 + i}:32`,
    }));
    for (const model of report.models)
      model.hours = [
        {
          index: 0,
          tokens: model.tokens,
          costUsd: model.costUsd,
          unpricedTokens: model.unpricedTokens,
        },
      ];
    const h = await loaded(report);
    const [bars, ticks] = keyed(h.status(), "plot.inner").children!;
    expect(text(ticks)).toMatch(/10:00.*11:00.*12:00/u);
    expect(ticks.children![0].pin!.left + 17).toBeCloseTo(((28 / 60) * Number(bars.w)) / 3);
    expect(bars.children![0].help).toContain("09:32–10:32");
    h.dispose();
  });
  it("shows today's first partial hour even before two intervals exist", async () => {
    const report = structuredClone(REPORT);
    report.range = "today";
    report.hours = [{ startMs: 0, date: "2026-10-27", start: "00:00", end: "00:12" }];
    for (const model of report.models) {
      const { costUsd, tokens, unpricedTokens } = model;
      model.hours = [{ index: 0, costUsd, tokens, unpricedTokens }];
    }
    const h = await loaded(report);
    expect(keyed(h.status(), "hour.0").help).toContain("Oct 27 00:00–00:12");
    expect(keyed(h.status(), "hour.0").help).toContain("Total $8.00 (partial estimate)");
    expect(keyed(h.status(), "hour.0").children![0].w).toBe(23);
    const axis = keyed(h.status(), "plot.inner").children![1];
    expect(text(axis).trim()).toBe("00:00");
    expect(text(h.status())).not.toContain("two or more days");
    h.dispose();
  });
  it("combines the same DeepSeek release across routes and keeps provider details available", async () => {
    const report = structuredClone(REPORT);
    Object.assign(report.models[0], {
      providerID: "vercel",
      modelID: "deepseek/deepseek-v4.1-flash-1214",
    });
    Object.assign(report.models[2], {
      providerID: "opencode",
      modelID: "deepseek-v4.1-flash-free",
      catalogModelID: "deepseek-v4.1-flash-1214",
    });
    report.providers[0].providerID = "vercel";
    report.providers[1].tokens = 3_000;
    report.providers[1].unpricedTokens = 0;
    report.providers.push({
      ...report.providers[0],
      providerID: "opencode",
      costUsd: 0,
      unpricedTokens: 1_000,
    });
    report.providerNames = { vercel: "Vercel AI Gateway", opencode: "OpenCode", openai: "OpenAI" };
    const h = await loaded(report, "tokens");
    const details = () => keyed(h.status(), "details");
    const modelName = "DeepSeek V4.1 Flash 1214";
    for (const width of [480, 360]) {
      h.strip({ ...props, width: width + 32 });
      expect(nodes(details()).filter((n) => n.text === modelName)).toHaveLength(1);
      const row = named(details(), "Expand " + modelName);
      expect(text(row)).toMatch(/2\.0K \$6\.00/u);
      expect(named(row, "$6.00").help).toContain("partial estimate");
      row.onPress!();
      expect(text(keyed(details(), "part.input"))).toContain("600");
      named(details(), "Collapse " + modelName).onPress!();
    }
    keyed(details(), "group").onChange!({ value: "provider" });
    expect(text(details())).not.toContain(modelName);
    expect(text(keyed(details(), "breakdown.vercel"))).toContain("1.0K $6.00");
    expect(text(keyed(details(), "breakdown.opencode"))).toContain("1.0K —");
    keyed(details(), "group").onChange!({ value: "type" });
    keyed(details(), "breakdown.input").onPress!();
    expect(nodes(details()).filter((n) => n.text === modelName)).toHaveLength(1);
    h.dispose();
  });
  it("keeps unpriced usage distinct from zero spend in the total and detail", async () => {
    const report = structuredClone(REPORT);
    report.models = report.models.filter((model) => !model.priced);
    report.providers = [{ ...report.providers[1], tokens: 1_000, costUsd: 0 }];
    const h = await loaded(report);
    expect(text(h.status())).toContain("API estimate —");
    expect(text(keyed(h.status(), "breakdown.openai\nfree"))).toMatch(/free.*1\.0K —/u);
    h.dispose();
  });
  it("rounds floating-point costs in the daily tooltip without locking a date", async () => {
    const report = structuredClone(REPORT);
    report.models[0].days[0].costUsd = 0.24150000000000002;
    report.models[1].days[0].date = "2026-10-25";
    report.models[1].days[0].costUsd = 0.046799999999999994;
    const h = await loaded(report);
    const bar = keyed(h.status(), "day.2026-10-25");
    const summary = "Oct 25 · Anthropic $0.24 · OpenAI $0.05 · Total $0.29";
    expect(bar.help).toBe(summary);
    expect(bar.label).toBe(summary);
    bar.onHover!({ entered: true });
    expect(text(keyed(h.status(), "tip.day.2026-10-25")).trim()).toBe("Oct 25 $0.29");
    expect(bar.onPress).toBeUndefined();
    h.dispose();
  });
  it("opens Settings inside the panel and returns to the same Usage view", async () => {
    const h = await loaded();
    expect(h.open).toHaveBeenCalledWith("quota");
    expect(h.call("usage")).toMatchObject({
      input: { range: "7d" },
      options: { directory: "/one", server: "local" },
    });
    expect(keyed(h.status(), "view.cost").fill).toEqual({ hex: "#404040" });
    expect(text(h.status())).toContain("$8.00");
    expect(text(h.status())).not.toContain("*");
    expect(keyed(h.status(), "view.cost").help).toBeUndefined();
    expect(keyed(h.status(), "view.tokens").help).toBeUndefined();
    named(h.status(), "Refresh").onPress!();
    expect(h.calls.filter((c) => c.method === "refresh")).toHaveLength(0);
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
    expect(text(h.status())).not.toContain("Reading OpenCode");
    expect(text(h.status())).toContain("$8.00");
    h.call("usage").fail("history unavailable");
    await settle();
    expect(text(h.status())).toContain("history unavailable");
    named(h.status(), "Settings").onPress!();
    expect(h.close).not.toHaveBeenCalled();
    expect(h.openSettings).not.toHaveBeenCalled();
    named(h.status(), "Back").onPress!();
    expect(text(h.status())).toContain("history unavailable");
    named(h.status(), "Close").onPress!();
    expect(h.close).toHaveBeenCalled();
    h.commands.quota.run();
    expect(keyed(h.status(), "view.limits").fill).toEqual({ hex: "#232323" });
    named(h.status(), "Refresh").onPress!();
    expect(h.call("refresh").input).toEqual({ sessionID: "a", reason: "manual" });
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
    h.dispose();
  });
  it("reloads an expired report on the next switch", async () => {
    const h = await loaded();
    vi.setSystemTime(Date.now() + 30_000);
    keyed(h.status(), "view.tokens").onPress!();
    expect(h.calls.filter((c) => c.method === "usage")).toHaveLength(2);
    h.dispose();
  });
  it("drops earlier tab, scope, range and route answers including late errors", async () => {
    const h = await loaded();
    keyed(h.status(), "filter.range").onChange!({ value: "30d" });
    const a = h.call("usage");
    expect(a.input).toEqual({ range: "30d" });
    keyed(h.status(), "filter.scope").onChange!({ value: "session" });
    const b = h.call("usage");
    expect(b.input).toEqual({ range: "session", sessionID: "a", subagents: false });
    expect(text(h.status())).toContain("The whole session");
    keyed(h.status(), "filter.scope").onChange!({ value: "tree" });
    const c = h.call("usage");
    expect(c.input).toEqual({ range: "session", sessionID: "a" });
    keyed(h.status(), "view.tokens").onPress!();
    const d = h.call("usage");
    expect(d).toBe(c);
    d.reply({ report: REPORT });
    b.fail("stale");
    a.reply({ report: { ...REPORT, models: [] } });
    await settle();
    expect(text(h.status())).toContain("Tokens 5.0K");
    expect(keyed(h.status(), "trend").label).toBe("Daily tokens");
    expect(text(h.status())).not.toContain("stale");
    keyed(h.status(), "filter.scope").onChange!({ value: "all" });
    const old = h.call("usage");
    h.route({ ...first, id: "b", directory: "/two" });
    expect(h.call("usage").options).toMatchObject({ directory: "/two" });
    old.reply({ report: REPORT });
    await settle();
    expect(text(h.status())).not.toContain("5.0K");
    h.commands.quota.run();
    h.call("usage").fail("late");
    await settle();
    expect(text(h.status())).not.toContain("late");
    h.commands.usage.run();
    h.dispose();
    const count = h.redraw.mock.calls.length;
    h.call("usage").reply({ report: REPORT });
    await settle();
    expect(h.redraw).toHaveBeenCalledTimes(count);
  });
  it("rejects invalid calendar dates, reversed ranges and missing sessions without issuing requests", async () => {
    const h = host(null);
    h.commands.usage.run();
    keyed(h.status(), "filter.scope").onChange!({ value: "session" });
    expect(text(h.status())).toContain("Open a session");
    keyed(h.status(), "filter.scope").onChange!({ value: "all" });
    for (const range of ["today", "24h", "7d", "30d", "90d", "all"]) {
      keyed(h.status(), "filter.range").onChange!({ value: range });
      expect(h.call("usage").input).toEqual({ range });
    }
    const last = h.call("usage");
    keyed(h.status(), "filter.range").onChange!({ value: "between" });
    const from = keyed(h.status(), "range.from").editor!,
      to = keyed(h.status(), "range.to").editor!;
    from.type("2026-02-29");
    to.type("2026-03-02");
    expect(keyed(h.status(), "range.from").invalid).toBe(true);
    from.type("2026-03-03");
    expect(text(h.status())).toContain("Pick two dates");
    expect(h.call("usage")).toBe(last);
    from.type("9999-01-01");
    expect(text(h.status())).toContain("Choose dates on or before today.");
    expect(h.call("usage")).toBe(last);
    from.type("2026-03-01");
    const request = h.call("usage");
    expect(request.input).toEqual({ range: "between", from: "2026-03-01", to: "2026-03-02" });
    to.type("");
    request.reply({ report: REPORT });
    await settle();
    expect(text(h.status())).not.toContain("$8.00");
    expect(h.editors).toHaveLength(2);
    h.dispose();
  });
  it("includes exact counts alongside compact token units in chart hints", async () => {
    const report = structuredClone(REPORT);
    report.models[0].days[0].tokens = 999;
    report.models[0].days[1].tokens = 1_429_800;
    report.models[1].days[0].tokens = 229_251;
    const h = await loaded(report);
    keyed(h.status(), "view.tokens").onPress!();
    const plot = keyed(h.status(), "plot");
    expect(keyed(plot, "day.2026-10-25").help).toContain("Total 999");
    expect(keyed(plot, "day.2026-10-26").help).toContain("Total 229.3K");
    const day = keyed(plot, "day.2026-10-27");
    expect(day.help).toMatch(/1\.0K.*Total 1\.4M/u);
    expect(day.help).toContain("Total 1.4M (1,430,800)");
    expect(keyed(h.status(), "view.tokens").help).toBeUndefined();
    h.dispose();
  });
  it("renders one uninterrupted grayscale column and resizes the plot in both directions", async () => {
    const report = structuredClone(REPORT);
    report.models[1].days[0].date = "2026-10-25";
    const h = await loaded(report);
    const widths = [];
    for (const width of [1280, 340, 1280]) {
      h.strip({ ...props, width });
      const plot = keyed(h.status(), "plot");
      widths.push(plot.w);
      expect(Number(plot.w)).toBeLessThan(width - 64);
      const bar = keyed(plot, "day.2026-10-25");
      expect(bar.children?.map((n) => n.h)).toEqual([132]);
      expect(bar.children![0].fill).toEqual({ hex: "#9e9e9e" });
      expect(bar.help).toMatch(/Anthropic \$2\.00.*OpenAI \$2\.00.*Total \$4\.00/u);
      expect(bar.onPress).toBeUndefined();
      expect(bar.children![0].layout).toBe(true);
      expect(bar.children![0].children).toHaveLength(0);
      bar.onHover!({ entered: true });
      expect(keyed(h.status(), "day.2026-10-25").children![0].children?.[0]).toMatchObject({
        opacity: 0.53,
      });
      bar.onHover!({ entered: false });
      expect(text(h.status())).toMatch(/Oct 25.*26.*27/u);
    }
    expect(widths[0]).toEqual(widths[2]);
    expect(Number(widths[0])).toBeGreaterThan(Number(widths[1]));
    h.dispose();
  });
  it("retains the proportional provider stacks in Mist until the entire column is highlighted", async () => {
    const report = structuredClone(REPORT);
    report.models[1].days[0].date = "2026-10-25";
    const h = host();
    h.calls[0].finish(answer("OpenAI", 1, { "layout.mistChart": true }));
    await settle();
    h.commands.usage.run();
    h.call("usage").reply({ report });
    await settle();
    keyed(h.status(), "view.cost").onPress!();
    const bar = () => keyed(h.status(), "day.2026-10-25");
    expect(bar().children?.map((n) => n.h)).toEqual([66, 66]);
    expect(bar().children![0].fill).not.toEqual(bar().children![1].fill);
    bar().onHover!({ entered: true });
    expect(bar().children).toHaveLength(1);
    expect(bar().children![0]).toMatchObject({ h: 132, fill: { hex: "#c5cdd1" } });
    bar().onHover!({ entered: false });
    expect(bar().children).toHaveLength(2);
    h.dispose();
  });
  it("keeps group preferences through provider filtering and expands single-child groups in place", async () => {
    const h = await loaded();
    const select = (value: string) => keyed(h.status(), "filter.provider").onChange!({ value });
    const count = h.calls.length;
    keyed(h.status(), "group").onChange!({ value: "provider" });
    const anthropic = keyed(h.status(), "breakdown.anthropic");
    expect(anthropic.onPress).toBeTypeOf("function");
    expect(text(anthropic)).not.toContain("opus");
    anthropic.onPress!();
    expect(keyed(h.status(), "part.anthropic\nopus").onPress).toBeUndefined();
    keyed(h.status(), "breakdown.anthropic").onPress!();
    expect(nodes(h.status()).some((n) => n.key === "part.anthropic\nopus")).toBe(false);
    keyed(h.status(), "breakdown.openai").onPress!();
    expect(keyed(h.status(), "part.openai\nsol").onPress).toBeUndefined();
    select("openai");
    expect(text(h.status())).toContain("$2.00");
    expect(keyed(h.status(), "view.cost").help).toBeUndefined();
    expect(keyed(h.status(), "group").options?.map((o) => o.value)).toEqual(["model", "type"]);
    keyed(h.status(), "breakdown.openai\nsol").onPress!();
    expect(text(keyed(h.status(), "part.cacheRead"))).toMatch(/Cache read.*25.0%.*500/u);
    expect(keyed(h.status(), "trend").label).toBe("Daily cost");
    select("anthropic");
    expect(nodes(h.status()).some((n) => n.key === "group")).toBe(false);
    expect(text(keyed(h.status(), "part.cacheRead"))).toContain("88.9%");
    keyed(h.status(), "breakdown.anthropic\nopus").onPress!();
    expect(nodes(h.status()).some((n) => n.key === "part.cacheRead")).toBe(false);
    select("");
    expect(keyed(h.status(), "group").value).toBe("provider");
    keyed(h.status(), "group").onChange!({ value: "type" });
    expect(text(keyed(h.status(), "breakdown.cacheRead"))).toContain("38.2%");
    const cacheWrite = keyed(h.status(), "breakdown.cacheWrite");
    expect(cacheWrite.onPress).toBeTypeOf("function");
    expect(text(cacheWrite)).not.toContain("sol");
    cacheWrite.onPress!();
    expect(keyed(h.status(), "part.openai\nsol")).toBeDefined();
    expect(h.calls).toHaveLength(count);
    h.dispose();
  });
  it("preserves an empty filter and only clears it on request", async () => {
    const h = await loaded();
    keyed(h.status(), "filter.provider").onChange!({ value: "openai" });
    keyed(h.status(), "filter.range").onChange!({ value: "today" });
    h.call("usage").reply({
      report: {
        ...REPORT,
        providers: REPORT.providers.slice(0, 1),
        models: REPORT.models.slice(0, 1),
      },
    });
    await settle();
    expect(keyed(h.status(), "filter.provider").value).toBe("openai");
    expect(text(h.status())).toContain("No usage for OpenAI");
    const count = h.calls.length;
    named(h.status(), "Show all providers").onPress!();
    expect(text(h.status())).toContain("opus");
    expect(h.calls).toHaveLength(count);
    h.dispose();
  });
  it("keeps the totals without an empty graph or an extra one-day note", async () => {
    const h = await loaded({ ...REPORT, models: [], days: REPORT.days.slice(0, 1) });
    expect(text(h.status())).not.toMatch(/two or more days/u);
    expect(nodes(h.status()).some((n) => n.key === "trend")).toBe(false);
    expect(keyed(h.status(), "view.cost").help).toBeUndefined();
    keyed(h.status(), "filter.provider").onChange!({ value: "openai" });
    expect(keyed(h.status(), "view.cost").help).toBeUndefined();
    h.dispose();
  });
  it("shows the empty state only without tokens or requests", async () => {
    const h = await loaded({ ...REPORT, models: [], totals: { ...REPORT.totals, requests: 0 } });
    expect(text(h.status())).toContain("No tokens used in this range.");
    h.dispose();
  });
  it("reveals model rows in batches of 40", async () => {
    const models = Array.from({ length: 43 }, (_, index) => ({
      ...REPORT.models[0],
      modelID: "model-" + index,
      tokensByType: { ...REPORT.models[0].tokensByType, input: 400000 },
    }));
    const h = await loaded({ ...REPORT, models });
    expect(nodes(h.status()).filter((n) => n.key?.startsWith("breakdown."))).toHaveLength(40);
    named(h.status(), "Show more").onPress!();
    expect(nodes(h.status()).filter((n) => n.key?.startsWith("breakdown."))).toHaveLength(43);
    h.dispose();
  });
});
