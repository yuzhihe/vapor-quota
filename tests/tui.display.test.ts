import { describe, expect, it } from "vite-plus/test";
import {
  checkSetting,
  defaultSettings,
  SETTINGS_SCHEMA,
  type SettingRule,
} from "../src/settings/schema.js";
import {
  type DisplaySettings,
  FIELDS,
  type Field,
  resetKeys,
  setIn,
  stepIn,
  valueAt,
} from "../src/tui/display.js";

describe("the Settings tabs' field table", () => {
  const field = (path: string) => FIELDS.find((item) => item.path === path) as Field;
  /** ‹ or › on a line, as the Settings tab does it. */
  const cycled = (settings: DisplaySettings, item: Field, delta: number) => {
    const values = item.choices?.(settings) ?? item.values;
    return setIn(
      settings,
      item.path.split("."),
      stepIn(values, valueAt(settings, item.path), delta),
    );
  };
  it.each(FIELDS.map((item) => [item.path, item] as const))(
    "%s edits a window setting, starts at its default and steps through values it accepts",
    (path, item) => {
      const rule: SettingRule = SETTINGS_SCHEMA[path];
      expect(rule.fileOnly).toBeUndefined();
      if (item.values.length > 0) expect(item.values).toContain(rule.default);
      for (const value of item.values) expect(checkSetting(path, value).issues).toEqual([]);
    },
  );

  it("shows an example of every reset style", () => {
    const reset = field("words.reset");
    expect(reset.values.map((value) => reset.show(value))).toEqual([
      "2h 14m · 5.1d",
      "2h 14m · 5d 3h 20m",
      "2h14m · 5d3h20m",
      "2h · 5d 3h",
      "2.2h · 5.1d",
      "62% · 5d",
    ]);
  });

  it.each([
    { path: "statusLine.detail", delta: 1, expected: "one" },
    { path: "statusLine.runsOut", delta: 1, expected: true },
    { path: "sidebar.runsOut", delta: 1, expected: false },
    // Warning stays at or above low, so each goes round through the levels that keep it so.
    { path: "colors.warningBelow", delta: -1, expected: 60, from: 20 },
    { path: "colors.lowBelow", delta: 1, expected: 10, from: 20 },
  ])("‹ › on $path by $delta gives $expected", ({ path, delta, expected, from }) => {
    const start =
      from === undefined
        ? defaultSettings()
        : setIn(defaultSettings(), ["colors"], {
            ...defaultSettings().colors,
            warningBelow: from,
            lowBelow: from,
          });
    const next = cycled(start, field(path), delta);
    expect(valueAt(next, path)).toBe(expected);
    // The rest stays as it was.
    expect(setIn(next, path.split("."), valueAt(start, path))).toEqual(start);
  });

  it("offers only supported controls and keeps reset reminders independent", () => {
    const settings = defaultSettings();
    expect(settings.toast).toMatchObject({ show: true, seconds: 9 });
    expect(cycled(settings, field("toast.seconds"), 1).toast.seconds).toBe(15);
    for (const key of [
      "layout.barWidth",
      "colors.good",
      "words.percent",
      "toast.afterReply",
      "providers.checking.requestTimeoutMs",
      "system.oldCommands",
      "sidebar.names",
    ]) {
      expect(field(key)).toBeUndefined();
      expect(SETTINGS_SCHEMA).not.toHaveProperty([key]);
    }
  });

  it("resets only the tab's lines, its surface and its windows", () => {
    expect(resetKeys("collapsed")).toEqual([
      "collapsed.show",
      "collapsed.runsOut",
      "collapsed.hidden",
      "collapsed.providerOrder",
      "collapsed.rowOrder",
      "collapsed.window",
    ]);
    expect(resetKeys("sidebar")).toEqual([
      "sidebar.show",
      "sidebar.sessionTokens",
      "sidebar.showPlan",
      "sidebar.resetCredits",
      "sidebar.runsOut",
      "sidebar.hidden",
      "sidebar.providerOrder",
      "sidebar.rowOrder",
    ]);
    expect(resetKeys("layout").every((key) => /^(layout|words)\./.test(key))).toBe(true);
  });

  it("leaves Desktop's own setting to Desktop when the Status line tab resets", () => {
    expect(resetKeys("statusLine")).toContain("statusLine.withSidebar");
    expect(resetKeys("statusLine")).not.toContain("statusLine.withSidePanel");
    expect(resetKeys("statusLine")).not.toContain("statusLine.composerPill");
  });
});
