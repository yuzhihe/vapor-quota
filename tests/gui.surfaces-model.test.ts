import { describe, expect, it, vi } from "vite-plus/test";
import type { QuotaSnapshot } from "../src/core/types.js";
import { surfaceSettings } from "../src/gui/surface-settings.js";
import {
  barPositions,
  composerPillShows,
  currentModelPick,
  groupTone,
  levelCss,
  levelTone,
  pickedGroups,
  pickedText,
  roleCss,
} from "../src/gui/surfaces-model.js";
import { ROLE_THEME, settingsFromValues } from "../src/settings/display.js";
import type { ClientSettings } from "../src/settings/index.js";
import { defaultSettings } from "../src/settings/schema.js";
import { listenForTurns, type SessionEvent } from "../src/tui/turn-events.js";
import { providerSnapshot, quotaRow as row } from "./helpers/fake-answers.js";

const NOW = Date.parse("2026-10-27T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

const SNAPSHOT: QuotaSnapshot = {
  version: 6,
  providers: [
    providerSnapshot(
      "anthropic",
      "Anthropic",
      [
        // An hour of five left: even use leaves 20%, and 30% is left.
        row("anthropic.five_hour", {
          label: "5h",
          window: "five_hour",
          percentRemaining: 30,
          resetsAt: new Date(NOW + HOUR).toISOString(),
        }),
        // Half the week gone, 10% left: it runs out before the reset.
        row("anthropic.week", {
          label: "Weekly",
          window: "week",
          percentRemaining: 10,
          resetsAt: new Date(NOW + 84 * HOUR).toISOString(),
        }),
      ],
      { checkedAtMs: NOW - 60_000 },
    ),
    providerSnapshot(
      "openai",
      "OpenAI",
      [
        row("openai.week", {
          label: "Weekly",
          window: "week",
          percentRemaining: 80,
          resetsAt: new Date(NOW + 84 * HOUR).toISOString(),
        }),
      ],
      { checkedAtMs: NOW - 60_000 },
    ),
    providerSnapshot("zai", "Z.ai", [], { error: { code: "login_expired" } }),
  ],
  currentModelProviderIds: ["openai"],
  sessionTokens: { input: 12_300, cachedInput: 0, output: 2_100 },
  resetNotices: [],
  generatedAtMs: NOW,
  serverId: "server-1",
  revision: 1,
};

function withValues(values: Record<string, unknown>): QuotaSnapshot {
  const settings: ClientSettings = { values, fromFile: [], providers: [], custom: [] };
  return { ...SNAPSHOT, settings };
}

function settingsWith(values: Record<string, unknown>) {
  const snapshot = withValues(values);
  return { snapshot, settings: surfaceSettings(snapshot) };
}

describe("shared display settings", () => {
  it("uses defaults for missing values", () => {
    const settings = settingsFromValues({});
    expect(Object.keys(settings).sort()).toEqual(
      ["sidebar", "collapsed", "statusLine", "toast", "colors", "layout", "words"].sort(),
    );
    expect(settings.sidebar.show).toBe(true);
    expect(settings.statusLine.withSidebar).toBe(false);
    expect(settings.statusLine.composerPill).toBe(false);
    expect(settings.toast.seconds).toBe(9);
    expect(settings.colors).toMatchObject({ levelBy: "left", warningBelow: 50, lowBelow: 20 });
    expect(settings.colors.provider).toBeUndefined();
    expect(settings.layout.separator).toBe(" · ");
    expect(settings.words.percent).toBe("left");
  });

  it("lets saved values win over defaults, including false, zero and empty strings", () => {
    const settings = settingsFromValues({
      "sidebar.show": false,
      "sidebar.names": { "openai.week": "Weekly budget" },
      "statusLine.window": { openai: "week" },
      "toast.afterReply": "off",
      "colors.provider": "#123abc",
      "layout.indent": 0,
      "layout.separator": "",
      "words.percent": "used",
    });
    expect(settings.sidebar.show).toBe(false);
    expect(settings.sidebar).not.toHaveProperty("names");
    expect(settings.statusLine.window).toEqual({ openai: "week" });
    expect(settings.toast).not.toHaveProperty("afterReply");
    expect(settings.colors.provider).toBeUndefined();
    expect(settings.layout.indent).toBe(1);
    expect(settings.layout.separator).toBe(" · ");
    expect(settings.words.percent).toBe("left");
  });

  it("maps every color role to its theme color", () => {
    expect(ROLE_THEME).toEqual({
      good: "green",
      warning: "yellow",
      low: "red",
      empty: "muted",
      title: "text",
      provider: "text",
      account: "muted",
      label: "text",
      percent: "bar",
      reset: "muted",
      value: "muted",
      error: "red",
      statusName: "muted",
      separator: "muted",
      arrows: "accent",
    });
  });
});

describe("GUI surface settings", () => {
  it("puts the snapshot's values over the defaults, and only into the surface groups", () => {
    const settings = surfaceSettings(
      withValues({
        "sidebar.show": false,
        "statusLine.window": { anthropic: "week" },
        "providers.off": ["zai"],
        "constructor.name": "x",
      }),
    );
    expect(settings.sidebar.show).toBe(false);
    expect(settings.statusLine.window).toEqual({ anthropic: "week" });
    expect(settings.toast.seconds).toBe(9);
    expect("providers" in settings).toBe(false);
    expect(surfaceSettings(undefined).layout.bar).toBe("rounded-blocks");
  });
});

describe("GUI bars", () => {
  it("fill by the share the words show, and turn the even-use mark around with them", () => {
    const left = defaultSettings().words;
    const used = { ...left, percent: "used" as const };
    expect(barPositions(left, { percent: 70, evenLeft: 40 })).toEqual({ fill: 70, even: 40 });
    expect(barPositions(used, { percent: 70, evenLeft: 40 })).toEqual({ fill: 30, even: 60 });
    expect(barPositions(used, { percent: 70 })).toEqual({ fill: 30 });
    expect(barPositions(left, { percent: 130, evenLeft: 0 })).toEqual({ fill: 100, even: 0 });
  });
});

describe("GUI one-row surfaces", () => {
  it("picks each provider's row by the statusLine window, else the lowest", () => {
    const { snapshot, settings } = settingsWith({ "statusLine.hidden": ["zai"] });
    const lowest = pickedGroups(snapshot, settings, NOW);
    expect(lowest.map((group) => [group.providerId, group.row?.id])).toEqual([
      ["anthropic", "anthropic.week"],
      ["openai", "openai.week"],
    ]);
    const windowed = settingsWith({ "statusLine.window": { anthropic: "five_hour" } });
    const [anthropic] = pickedGroups(windowed.snapshot, windowed.settings, NOW);
    expect(anthropic?.row).toMatchObject({ id: "anthropic.five_hour", value: "30%" });
  });

  it("shows runs-out only when the surface's runsOut is on", () => {
    const off = settingsWith({});
    expect(pickedGroups(off.snapshot, off.settings, NOW)[0]?.row?.pace).toBeUndefined();
    const on = settingsWith({ "statusLine.runsOut": true });
    expect(pickedGroups(on.snapshot, on.settings, NOW)[0]?.row?.pace).toBeDefined();
  });

  it("writes a group's text: its percent, its pace, its error or not checked", () => {
    const { snapshot, settings } = settingsWith({ "statusLine.runsOut": true });
    const groups = pickedGroups(snapshot, settings, NOW);
    expect(pickedText(groups[0]!, "not checked yet")).toMatch(
      /^Anthropic 10% \(runs out in .+\)$/u,
    );
    expect(pickedText(groups[1]!, "not checked yet", true)).toBe("OpenAI 7d 80%");
    expect(pickedText(groups[2]!, "not checked yet")).toBe(`Z.ai ${groups[2]?.error}`);
    expect(pickedText({ ...groups[2]!, error: undefined, unchecked: true }, "not checked")).toBe(
      "Z.ai not checked",
    );
  });

  it("gives the composer pill the current model's provider, as the status line shows it", () => {
    const { snapshot, settings } = settingsWith({});
    const pick = currentModelPick(snapshot, settings, NOW);
    expect(pick).toMatchObject({ providerId: "openai", row: { value: "80% left", level: "good" } });
    expect(pick?.row?.pace?.words).toBe("plenty to spare");
    expect(levelTone(pick?.row?.level)).toBe("success");
    const hidden = settingsWith({ "statusLine.hidden": ["openai"] });
    expect(currentModelPick(hidden.snapshot, hidden.settings, NOW)).toBeUndefined();
    const noModel = { ...snapshot, currentModelProviderIds: undefined };
    expect(currentModelPick(noModel, settings, NOW)).toBeUndefined();
  });

  it("gives the composer pill a failed provider's error, in the danger tone", () => {
    const { snapshot, settings } = settingsWith({});
    const failed = { ...snapshot, currentModelProviderIds: ["zai"] };
    const pick = currentModelPick(failed, settings, NOW);
    expect(pick).toMatchObject({ providerId: "zai", error: expect.any(String) });
    expect(pickedText(pick!, "not checked yet", true)).toBe(`Z.ai ${pick?.error}`);
    expect(groupTone(pick!)).toBe("danger");
    expect(groupTone(currentModelPick(snapshot, settings, NOW)!)).toBe("success");
  });
});

describe("Desktop composer", () => {
  it("is opt-in and respects the session header switch", () => {
    const shows = (values: Record<string, unknown>) =>
      composerPillShows(surfaceSettings(withValues(values)));
    expect(shows({})).toBe(false);
    expect(shows({ "statusLine.composerPill": true })).toBe(true);
    expect(shows({ "statusLine.composerPill": false })).toBe(false);
    expect(shows({ "statusLine.show": false })).toBe(false);
    expect(shows({ "statusLine.show": false, "statusLine.composerPill": true })).toBe(false);
  });
});

describe("GUI surface colors", () => {
  it("ignores legacy color overrides and uses theme levels", () => {
    const settings = surfaceSettings(
      withValues({ "colors.provider": "#ff0000", "colors.low": "blue", "colors.label": "bar" }),
    );
    expect(roleCss(settings, "provider")).toBe("var(--oq-n-text)");
    expect(roleCss(settings, "reset")).toBe("var(--oq-n-muted)");
    expect(levelCss(settings, 10)).toBe("var(--oq-n-red)");
    expect(levelCss(settings, 30)).toBe("var(--oq-n-yellow)");
    expect(roleCss(settings, "percent", 90)).toBe("var(--oq-n-green)");
    expect(roleCss(settings, "percent", 5)).toBe("var(--oq-n-red)");
    const odd = surfaceSettings(withValues({ "colors.provider": "#zzz;x" }));
    expect(roleCss(odd, "provider")).toBe("var(--oq-n-text)");
  });
});

it("refreshes on steps and replies and releases both listeners", () => {
  const hooks = new Map<string, (event: SessionEvent) => void>();
  const refresh = vi.fn();
  const stop = listenForTurns((type, handler) => {
    hooks.set(type, handler);
    return () => {
      hooks.delete(type);
    };
  }, refresh);
  expect([...hooks.keys()].sort()).toEqual(["session.execution.succeeded", "session.step.ended"]);
  for (const handler of hooks.values()) {
    handler({ data: {} });
    handler({ data: { sessionID: "session" } });
  }
  expect(refresh.mock.calls).toEqual([["session"], ["session"]]);
  stop();
  expect(hooks.size).toBe(0);
});
