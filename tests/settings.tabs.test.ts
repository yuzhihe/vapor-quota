import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { QuotaRow, QuotaSnapshot } from "../src/core/types.js";
import { quotaReportLines } from "../src/lib/quota-dialog-commands.js";
import {
  clientSettings,
  defaultSettings,
  loadSettings,
  type SettingsWatch,
  saveSettings,
  settingsPath,
  watchSettings,
} from "../src/settings/index.js";
import { checkSetting } from "../src/settings/schema.js";
import { createFileDisplay, setIn } from "../src/tui/display.js";
import { createServerSettings } from "../src/tui/server-settings.js";
import { limitsLines } from "../src/tui/window/limits.js";
import { resetPage } from "../src/tui/window/settings-page.js";
import { DEFAULT_WORDS, levelOf } from "../src/view/format.js";
import { pickRow, visibleGroups } from "../src/view/select.js";
import { collapsedLines, lineText, statusLayout } from "../src/view/text.js";
import { providerSnapshot, quotaRow } from "./helpers/fake-answers.js";

const EXPECTED = {
  version: 6,
  sidebar: {
    show: true,
    resetCredits: "compact",
    sessionTokens: true,
    showPlan: true,
    runsOut: true,
    hidden: [],
    providerOrder: [],
    rowOrder: {},
  },
  collapsed: {
    show: true,
    runsOut: false,
    hidden: [],
    providerOrder: [],
    rowOrder: {},
    window: {},
  },
  statusLine: {
    show: true,
    position: "below",
    resetCredits: "off",
    withSidebar: false,
    composerPill: false,
    showPlan: true,
    runsOut: false,
    hidden: [],
    providerOrder: [],
    rowOrder: {},
    window: {},
    detail: "auto",
    width: 0,
    autoScrollSeconds: 0,
    home: false,
  },
  toast: {
    show: true,
    hidden: [],
    providerOrder: [],
    rowOrder: {},
    seconds: 9,
  },
  colors: {
    good: undefined,
    warning: undefined,
    low: undefined,
    empty: undefined,
    title: undefined,
    provider: undefined,
    account: undefined,
    label: undefined,
    percent: undefined,
    reset: undefined,
    value: undefined,
    error: undefined,
    statusName: undefined,
    separator: undefined,
    arrows: undefined,
    levelBy: "left",
    warningBelow: 50,
    lowBelow: 20,
  },
  layout: {
    bar: "blocks",
    barWidth: "fill",
    evenUse: true,
    mistChart: false,
    indent: 1,
    labelWidth: 8,
    providerGap: 1,
    separator: " · ",
  },
  words: {
    percent: "left",
    reset: "smart",
    resetDecimals: 1,
    rowNames: "short",
    detail: "summary",
    onlyCurrentModel: false,
    customProviderPrefix: true,
    sessionTokens: "current",
  },
  providers: {
    off: [],
    custom: [],
    anthropic: { binaryPath: "claude" },
    cursor: { plan: "none", includedApiUsd: null, billingCycleStartDay: null },
    opencode: { monthlyLimitUsd: null },
    openai: { codexCliSource: false, resetCredits: false },
    checking: { waitForQuotaReset: true },
    pricing: { source: "auto", autoRefreshDays: 7, refreshConnectedProviders: false },
  },
  system: {
    exportFile: false,
    exportPath: "",
    telemetry: false,
    settingsMenu: "new",
  },
};

// The independent default object fixes the complete key set, including empty maps and colors.
describe("one file section per Settings tab", () => {
  it("has exactly the requested sections and defaults", () => {
    expect(defaultSettings()).toEqual(EXPECTED);
    expect(Object.keys(defaultSettings()).sort()).toEqual(Object.keys(EXPECTED).sort());
    // The words the view uses until the server sends its own.
    expect(DEFAULT_WORDS).toEqual(EXPECTED.words);
  });
  it("accepts only session status line positions", () => {
    const key = "statusLine.position";
    for (const value of ["below", "above"])
      expect(checkSetting(key, value)).toEqual({ value, issues: [] });
    expect(checkSetting(key, "top").issues).toHaveLength(1);
  });
  it("accepts only booleans for connected provider prices", () => {
    const key = "providers.pricing.refreshConnectedProviders";
    expect(checkSetting(key, true)).toEqual({ value: true, issues: [] });
    expect(checkSetting(key, "true").issues).toHaveLength(1);
  });
  it.each([
    "checking.minIntervalMs",
    "pricing.source",
    "announcements.enabled",
    "export.enabled",
    "telemetry.enabled",
    "providers.enabled",
    "words.runsOut",
    "quickLook",
    "surfaces.sidebar.enabled",
    "labels",
    "window",
    "thresholds.warningBelow",
  ])("rejects the removed key %s", (key) => {
    expect(checkSetting(key, true)).toEqual({ issues: [{ key, message: "unknown setting" }] });
  });
});

function quotaSnapshot(
  providers: QuotaSnapshot["providers"],
  extra: Partial<QuotaSnapshot> = {},
): QuotaSnapshot {
  return {
    version: 6,
    providers,
    resetNotices: [],
    generatedAtMs: NOW,
    serverId: "settings-test",
    revision: 1,
    ...extra,
  };
}

const NOW = Date.parse("2026-10-10T12:00:00Z");
const rows: [QuotaRow, QuotaRow] = [
  quotaRow("anthropic.five_hour", { label: "5h", window: "five_hour", percentRemaining: 70 }),
  quotaRow("anthropic.weekly", { label: "Weekly", window: "week", percentRemaining: 20 }),
];
const snapshot = quotaSnapshot([providerSnapshot("anthropic", "Claude", rows)], {
  generatedAtMs: NOW,
});

it("uses provider labels consistently in the sidebar and Limits", () => {
  const display = defaultSettings();
  for (const surface of ["sidebar", "collapsed", "statusLine"] as const)
    expect(visibleGroups(snapshot, display, surface, DEFAULT_WORDS)[0]?.rows[0]?.label).toBe("5h");
  expect(
    limitsLines({ snapshot, display, nowMs: NOW, width: 100 }).map(lineText).join("\n"),
  ).toContain("5h");
});

it("picks separate windows in the collapsed sidebar and the status line", () => {
  const settings = defaultSettings();
  settings.collapsed.window.anthropic = "five_hour";
  settings.statusLine.window.anthropic = "week";
  const display = settings;
  const groups = visibleGroups(snapshot, display, "collapsed", DEFAULT_WORDS);
  expect(groups.map((group) => pickRow(group, display.collapsed.window.anthropic)?.row.id)).toEqual(
    [rows[0].id],
  );
  expect(
    groups.map((group) => pickRow(group, display.statusLine.window.anthropic)?.row.id),
  ).toEqual([rows[1].id]);
  const input = { groups, layout: display.layout, words: DEFAULT_WORDS, nowMs: NOW };
  expect(
    collapsedLines({ ...input, width: 100, window: display.collapsed.window })
      .map(lineText)
      .join("\n"),
  ).toContain("70%");
  expect(
    statusLayout({ ...input, window: display.statusLine.window }, 100, 0, "numbers")
      .shown.map(lineText)
      .join("\n"),
  ).toContain("20%");
});

it("CLI quota text shows pace without a words switch", () => {
  const row = quotaRow("anthropic.five_hour", {
    label: "5h",
    window: "five_hour",
    percentRemaining: 50,
    windowStartedAt: new Date(NOW - 60 * 60000).toISOString(),
    resetsAt: new Date(NOW + 3 * 60 * 60000).toISOString(),
  });
  expect(
    quotaReportLines(
      quotaSnapshot([providerSnapshot("anthropic", "Claude", [row])], {
        words: defaultSettings().words,
      }),
      NOW,
    ).join("\n"),
  ).toContain("runs out in 1h");
});

let root: string;
const watches: SettingsWatch[] = [];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "quota-tab-settings-"));
  vi.stubEnv("OPENCODE_CONFIG_DIR", join(root, "config"));
  vi.stubEnv("XDG_STATE_HOME", join(root, "state"));
});
afterEach(async () => {
  for (const watch of watches.splice(0)) watch.close();
  await rm(root, { recursive: true, force: true });
});

async function file(text: string) {
  await mkdir(dirname(settingsPath()), { recursive: true });
  await writeFile(settingsPath(), text);
}
async function connect() {
  const server = createServerSettings({
    settings: async () => clientSettings(await loadSettings()),
    saveSettings: async (input) =>
      saveSettings(input.patch, { customEnabled: input.customEnabled }),
  });
  await server.load();
  watches.push(
    await watchSettings((loaded) => server.receive(clientSettings(loaded)), {
      debounceMs: 20,
    }),
  );
  return { server, display: createFileDisplay(server) };
}

it("validates the TUI menu and saves both choices without touching the draft", async () => {
  const key = "system.settingsMenu";
  await file('// keep\n{ "version": 6 }');
  const { server } = await connect();
  expect(server.value(key)).toBe("new");
  server.set("toast.seconds", 12);
  for (const menu of ["classic", "new"]) {
    expect(checkSetting(key, menu).issues).toEqual([]);
    await server.saveNow(key, menu);
    expect((await loadSettings()).settings.system.settingsMenu).toBe(menu);
    expect(server.dirty()).toBe(true);
    expect(server.value("toast.seconds")).toBe(12);
  }
  const text = await readFile(settingsPath(), "utf8");
  expect(text).toContain("// keep");
  expect(text).not.toContain("seconds");
  expect((await saveSettings({ system: { settingsMenu: "old" } })).ok).toBe(false);
  expect(await readFile(settingsPath(), "utf8")).toBe(text);
});

it("a hand edit reaches two TUI settings clients and leaves a draft on top", async () => {
  await file('{ "version": 6 }');
  const first = await connect();
  const second = await connect();
  first.display.edit((settings) => setIn(settings, ["toast", "seconds"], 12));
  await file(
    JSON.stringify({
      sidebar: { show: false, hidden: ["anthropic.five_hour"] },
      collapsed: { window: { anthropic: "week" } },
      statusLine: { home: true },
      toast: { show: false },
      colors: { lowBelow: 15 },
      layout: { evenUse: false },
      words: { reset: "short" },
      providers: { off: ["copilot"] },
    }),
  );
  // The folder watch can miss a change; the stat poll that catches it runs every 2 s.
  await vi.waitFor(() => expect(second.display.shown().sidebar.show).toBe(false), {
    timeout: 5_000,
  });
  await vi.waitFor(() => expect(first.display.shown().statusLine.home).toBe(true), {
    timeout: 5_000,
  });
  expect(first.display.shown()).toMatchObject({
    sidebar: { hidden: ["anthropic.five_hour"] },
    collapsed: { window: { anthropic: "week" } },
    toast: { show: false },
    colors: { lowBelow: 15 },
    layout: { evenUse: false },
    words: { reset: "short" },
    providers: { off: ["copilot"] },
  });
  first.server.discard();
  expect(first.display.shown().toast.seconds).toBe(9);
});

it("Save writes file settings with comments kept and reaches another TUI", async () => {
  await file(
    '// my settings\n{ "sidebar": { "names": { /* keep this name */ "anthropic.weekly": "Week" } }, "layout": { /* keep this width */ "barWidth": 8 } }',
  );
  const first = await connect();
  const second = await connect();
  first.server.set("sidebar.hidden", ["anthropic.five_hour"]);
  second.server.set("sidebar.showPlan", false);
  await second.server.save();
  // The folder watch can miss a change; the stat poll that catches it runs every 2 s.
  await vi.waitFor(() => expect(first.display.shown().sidebar.showPlan).toBe(false), {
    timeout: 5_000,
  });
  first.display.edit((settings) => setIn(settings, ["toast", "seconds"], 12));
  await first.server.save();
  await vi.waitFor(() => expect(second.display.shown().toast.seconds).toBe(12), {
    timeout: 5_000,
  });

  expect((await loadSettings()).settings.sidebar).toMatchObject({
    hidden: ["anthropic.five_hour"],
    showPlan: false,
  });
  const text = await readFile(settingsPath(), "utf8");
  for (const comment of ["// my settings", "/* keep this name */", "/* keep this width */"])
    expect(text).toContain(comment);
  expect(first.server.dirty()).toBe(false);
});

it("Save writes the window for all providers next to a provider's own", async () => {
  await file('{ "collapsed": { "window": { "openai": "week" } } }');
  const { server, display } = await connect();
  display.edit((settings) => setIn(settings, ["collapsed", "window", "*"], "five_hour"));
  await server.save();
  expect((await loadSettings()).settings.collapsed.window).toEqual({
    openai: "week",
    "*": "five_hour",
  });
  display.edit((settings) => setIn(settings, ["collapsed", "window", "*"], undefined));
  await server.save();
  expect((await loadSettings()).settings.collapsed.window).toEqual({ openai: "week" });
});

it("Reset page removes the page's keys from the file, so they follow their defaults again", async () => {
  await file(
    '{ "version": 6, "collapsed": { "show": true, "runsOut": true }, "sidebar": { "runsOut": false } }',
  );
  const { server, display } = await connect();
  display.edit((settings) => setIn(settings, ["collapsed", "providerOrder"], ["openai"]));

  resetPage(server, "collapsed");

  expect(display.shown().collapsed.runsOut).toBe(false);
  expect(display.shown().collapsed.providerOrder).toEqual([]);
  // collapsed.show already holds its default, but the file still sets it.
  expect(server.dirty()).toBe(true);
  await server.save();
  const loaded = await loadSettings();
  expect(loaded.fromFile.sort()).toEqual(["sidebar.runsOut", "version"]);
  expect(loaded.settings.collapsed).toEqual(defaultSettings().collapsed);
  expect(server.dirty()).toBe(false);
});

it("Reset page removes a record the file sets, and a later entry starts from the default", async () => {
  await file('{ "version": 6, "collapsed": { "window": { "anthropic": "weekly" } } }');
  const { server, display } = await connect();

  resetPage(server, "collapsed");
  expect(display.shown().collapsed.window).toEqual({});
  display.edit((settings) => setIn(settings, ["collapsed", "window", "openai"], "five_hour"));
  await server.save();

  const loaded = await loadSettings();
  expect(loaded.settings.collapsed.window).toEqual({ openai: "five_hour" });
  expect(server.dirty()).toBe(false);
});

it("Reset tab on Providers removes the switched-off providers and the request timeout", async () => {
  await file(
    '{ "version": 6, "providers": { "off": ["copilot"], "checking": { "requestTimeoutMs": 5000 } } }',
  );
  const { server } = await connect();

  resetPage(server, "providers");
  await server.save();

  expect((await loadSettings()).fromFile).toEqual(["version"]);
  expect(server.dirty()).toBe(false);
});

it("Reset page removes a value the file sets wrong, with its problem", async () => {
  await file('{ "version": 6, "collapsed": { "show": "yes" } }');
  const { server } = await connect();
  expect((await loadSettings()).issues.map((issue) => issue.key)).toEqual(["collapsed.show"]);

  resetPage(server, "collapsed");
  await server.save();

  const loaded = await loadSettings();
  expect([loaded.issues, loaded.fromFile]).toEqual([[], ["version"]]);
});

it("Reset page changes nothing for keys the file does not set", async () => {
  await file('{ "version": 6, "sidebar": { "runsOut": false } }');
  const { server, display } = await connect();
  display.edit((settings) => setIn(settings, ["collapsed", "runsOut"], true));

  resetPage(server, "collapsed");

  expect(server.dirty()).toBe(false);
});

it("preserves ignored legacy data while editing supported settings", async () => {
  await file(
    '{ "sidebar": { "names": { "anthropic.five_hour": "Session" } }, "colors": { "good": "blue" } }',
  );
  const { server } = await connect();
  server.set("colors.lowBelow", 10);
  await server.save();
  const loaded = await loadSettings();
  expect(loaded.issues).toEqual([]);
  expect(loaded.settings.sidebar).not.toHaveProperty("names");
  expect(loaded.settings.colors.good).toBeUndefined();
  expect(await readFile(settingsPath(), "utf8")).toContain("anthropic.five_hour");
});

it.each([
  { checking: { minIntervalMs: 1 } },
  { announcements: { enabled: true } },
  { providers: { enabled: [] } },
  { words: { runsOut: true } },
])("Save refuses removed settings: %j", async (patch) => {
  await file('// keep me\n{ "version": 6 }');
  const before = await readFile(settingsPath(), "utf8");
  const result = await saveSettings(patch);
  expect(result.ok).toBe(false);
  expect(result.issues.some((issue) => issue.message.startsWith("unknown setting"))).toBe(true);
  expect(await readFile(settingsPath(), "utf8")).toBe(before);
});

it.each([
  {
    input: { layout: { barWidth: 99, bar: "dots" } },
    expected: { layout: { barWidth: "fill", bar: "blocks" } },
  },
  { input: { layout: { barWidth: "wide" } }, expected: { layout: { barWidth: "fill" } } },
  { input: { layout: { bar: "zigzag" } }, expected: { layout: { bar: "blocks" } } },
  {
    input: { colors: { good: "#00ff00", low: "pink", reset: "accent" } },
    expected: { colors: { good: undefined, low: undefined, reset: undefined } },
  },
  {
    input: { sidebar: { hidden: "claude", rowOrder: { claude: ["a"], x: 3 } } },
    expected: { sidebar: { hidden: [], rowOrder: { claude: ["a"] } } },
  },
  {
    input: { collapsed: { window: { anthropic: "week", openai: "fortnight" } } },
    expected: { collapsed: { window: { anthropic: "week" } } },
  },
  {
    input: { statusLine: { window: { "*": "five_hour", openai: "lowest", copilot: 5 } } },
    expected: { statusLine: { window: { "*": "five_hour", openai: "lowest" } } },
  },
  {
    input: { collapsed: { window: { "*": "fortnight" } } },
    expected: { collapsed: { window: {} } },
  },
  {
    input: { toast: { afterReply: "sometimes", seconds: 0, afterQuestion: true } },
    expected: { toast: { seconds: 9 } },
  },
  {
    input: { toast: { layout: "classic", seconds: 5 } },
    expected: { toast: { seconds: 5 } },
  },
])("keeps valid entries and defaults invalid moved values: $input", async ({ input, expected }) => {
  await file(JSON.stringify(input));
  const loaded = await loadSettings();
  expect(loaded.settings).toMatchObject(expected);
  if ("layout" in input || "colors" in input || input.toast?.seconds === 5)
    expect(loaded.issues).toEqual([]);
  else expect(loaded.issues.length).toBeGreaterThan(0);
});

it("draws a 'getting low' level set below 'almost out' as 'almost out'", () => {
  const colors = { warningBelow: 10, lowBelow: 30 };
  expect([5, 20, 29, 30].map((percent) => levelOf(percent, colors))).toEqual([
    "low",
    "low",
    "low",
    "good",
  ]);
});

it("a hand edit keeps the saved warning level at or above the low level", async () => {
  await file('{ "colors": { "warningBelow": 10, "lowBelow": 30 } }');
  const { server, display } = await connect();
  expect(server.value("colors.warningBelow")).toBe(30);
  expect(display.shown().colors).toMatchObject({ warningBelow: 30, lowBelow: 30 });
});
