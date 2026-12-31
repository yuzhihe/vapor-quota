import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { QuotaSnapshot } from "../src/core/types.js";
import type { QuotaRpcSaveSettingsInput, QuotaRpcSettingsOutput } from "../src/rpc.js";
import { checkSetting } from "../src/settings/index.js";
import { CHANGED_SINCE_REVIEW } from "../src/settings/schema.js";
import type { QuotaClient } from "../src/tui/client.js";
import { createFileDisplay, FIELDS, type Field, typedNumber } from "../src/tui/display.js";
import {
  createServerSettings,
  isTicked,
  settingsPatch,
  withTick,
} from "../src/tui/server-settings.js";
import { SidebarPanel } from "../src/tui/sidebar.tsx";
import { DEFAULT_WORDS } from "../src/view/format.js";
import { stubJsx } from "./helpers/fake-tui-host.js";
import { textLines, THEME } from "./helpers/jsx-tree.js";

const field = (path: string) => FIELDS.find((item) => item.path === path) as Field;

describe("the Settings tabs' lines", () => {
  it("derives each field's page from its first key, the words lines on All places, and excludes System lines", () => {
    for (const item of FIELDS) {
      const page = item.path.startsWith("words.") ? "layout" : item.path.split(".")[0];
      expect([item.path, item.tab]).toEqual([item.path, page]);
      expect(item.path).not.toMatch(/^system\./);
    }
    expect(FIELDS.map((item) => item.path)).not.toContain("words.runsOut");
    expect(FIELDS.map((item) => item.path)).not.toContain("quickLook");
  });

  it.each([
    { key: "providers.cursor.includedApiUsd", text: "$25", value: 25 },
    { key: "providers.cursor.includedApiUsd", text: " ", value: null },
    { key: "providers.cursor.includedApiUsd", text: "-3", value: undefined },
    { key: "providers.cursor.includedApiUsd", text: "lots", value: undefined },
    { key: "providers.cursor.billingCycleStartDay", text: "28", value: 28 },
    { key: "providers.cursor.billingCycleStartDay", text: "29", value: undefined },
    { key: "providers.cursor.billingCycleStartDay", text: "1.5", value: undefined },
    { key: "providers.opencode.monthlyLimitUsd", text: "40.5", value: 40.5 },
  ])("reads $text typed into $key as $value", ({ key, text, value }) => {
    const parsed = typedNumber(field(key), text);
    expect(parsed).toBe(value);
    if (parsed !== undefined) expect(checkSetting(key, parsed).issues).toEqual([]);
  });

  it("shows each value in words", () => {
    expect(field("words.reset").show("compact")).toBe("2h14m · 5d3h20m");
    expect(field("words.rowNames").values.map(field("words.rowNames").show)).toEqual([
      "5h, 7d, 30d",
      "Weekly, Daily, …",
    ]);
    expect(field("providers.cursor.includedApiUsd").show(null)).toBe("from the plan");
    // Each Cursor plan says the API use it includes, as the Cursor provider counts it.
    expect(field("providers.cursor.plan").values.map(field("providers.cursor.plan").show)).toEqual([
      "not set",
      "Pro: $20 a month",
      "Pro Plus: $70 a month",
      "Ultra: $400 a month",
    ]);
    expect(field("providers.opencode.monthlyLimitUsd").show(null)).toBe("from the Console");
  });
});

describe("provider ticks", () => {
  it("checks found providers and providers found later unless switched off", () => {
    expect(isTicked([], "copilot")).toBe(true);
    const off = withTick([], "copilot", false);
    expect(off).toEqual(["copilot"]);
    expect(isTicked(off, "copilot")).toBe(false);
    expect(isTicked(off, "cursor")).toBe(true);
    expect(withTick(off, "copilot", true)).toEqual([]);
  });

  it("nests the changes into the patch saveSettings takes", () => {
    expect(
      settingsPatch({
        "words.rowNames": "full",
        "providers.off": ["copilot"],
        "providers.cursor.includedApiUsd": null,
      }),
    ).toEqual({
      words: { rowNames: "full" },
      providers: { off: ["copilot"], cursor: { includedApiUsd: null } },
    });
  });
});

describe("the server settings this window edits", () => {
  const SAVED: QuotaRpcSettingsOutput = {
    values: { "words.rowNames": "short", "providers.off": [] },
    providers: [{ id: "copilot", label: "Copilot" }],
    custom: [{ id: "gw", label: "Gateway", enabled: false, request: null, fingerprint: "fp-a" }],
  };

  /** The server; a save waits for `gate` when set. */
  function fakeRpc(
    answer = { ok: true, issues: [] as Array<{ key: string; message: string }> },
    gate?: Promise<void>,
  ) {
    let saved = structuredClone(SAVED);
    const rpc = {
      settings: vi.fn(async () => structuredClone(saved)),
      saveSettings: vi.fn(async (input: QuotaRpcSaveSettingsInput) => {
        await gate;
        if (!answer.ok) return answer;
        const words = input.patch.words as { rowNames?: string } | undefined;
        saved = {
          ...saved,
          values: { ...saved.values, "words.rowNames": words?.rowNames },
          custom: saved.custom.map((entry) => ({ ...entry, enabled: true })),
        };
        return answer;
      }),
    };
    return rpc;
  }

  it("counts only values that differ from the saved ones, and saves them with the switches", async () => {
    const rpc = fakeRpc();
    const server = createServerSettings(rpc);
    await server.load();

    server.set("words.rowNames", "full");
    server.set("words.rowNames", "short");
    expect(server.dirty()).toBe(false);
    server.set("words.rowNames", "full");
    server.switchCustom("gw", true);
    expect([server.dirty(), server.customOn("gw"), server.value("words.rowNames")]).toEqual([
      true,
      true,
      "full",
    ]);

    await server.save();

    expect(rpc.saveSettings).toHaveBeenCalledWith({
      patch: { words: { rowNames: "full" } },
      customEnabled: { gw: { enabled: true, fingerprint: "fp-a" } },
    });
    expect([server.dirty(), server.value("words.rowNames"), server.customOn("gw")]).toEqual([
      false,
      "full",
      true,
    ]);
  });

  it("keeps the changes and says why when the server refuses them", async () => {
    const rpc = fakeRpc({ ok: false, issues: [{ key: "words.rowNames", message: "expected …" }] });
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");

    await expect(server.save()).rejects.toThrow("words.rowNames: expected …");
    expect(server.value("words.rowNames")).toBe("full");
    server.discard();
    expect([server.dirty(), server.value("words.rowNames")]).toEqual([false, "short"]);
  });

  it("keeps a change back to the saved value made while Save waits, unsaved", async () => {
    let answer = () => {};
    const rpc = fakeRpc(
      undefined,
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");

    const saving = server.save();
    server.set("words.rowNames", "short");
    answer();
    await saving;

    expect(server.saved()?.values["words.rowNames"]).toBe("full");
    expect([server.value("words.rowNames"), server.dirty()]).toEqual(["short", true]);
  });

  it("keeps the edit back to short when a tab load supersedes the Save read", async () => {
    const rpc = fakeRpc();
    const server = createServerSettings(rpc);
    await server.load();
    const committed = { ...SAVED, values: { ...SAVED.values, "words.rowNames": "full" } };
    const read = Promise.withResolvers<QuotaRpcSettingsOutput>();
    const tab = Promise.withResolvers<QuotaRpcSettingsOutput>();
    rpc.settings.mockReturnValueOnce(read.promise).mockReturnValueOnce(tab.promise);
    server.set("words.rowNames", "full");
    const saving = server.save();
    server.set("words.rowNames", "short");
    await vi.waitFor(() => expect(rpc.settings).toHaveBeenCalledTimes(2));
    const loading = server.load();
    read.resolve(committed);
    await saving;
    tab.resolve(committed);
    await loading;
    expect([server.value("words.rowNames"), server.dirty()]).toEqual(["short", true]);
    await server.save();
    expect(rpc.saveSettings).toHaveBeenLastCalledWith({ patch: { words: { rowNames: "short" } } });
  });

  it("keeps a committed patch and switch clean when the Save read fails", async () => {
    const rpc = fakeRpc();
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");
    server.switchCustom("gw", true);
    rpc.settings.mockRejectedValueOnce(new Error("disconnected"));
    await server.save();
    expect([server.value("words.rowNames"), server.customOn("gw"), server.dirty()]).toEqual([
      "full",
      true,
      false,
    ]);
    await server.save();
    expect(rpc.saveSettings).toHaveBeenCalledTimes(1);
  });

  it.each(["draft", "switch"])(
    "merges overlapping writes when both reads fail (first write: %s)",
    async (first) => {
      const rpc = fakeRpc();
      const server = createServerSettings(rpc);
      await server.load();
      const read = Promise.withResolvers<QuotaRpcSettingsOutput>();
      rpc.settings.mockReturnValueOnce(read.promise).mockRejectedValueOnce(new Error("offline"));
      server.set("words.rowNames", "full");
      const saving = first === "draft" ? server.save() : server.saveNow("system.telemetry", true);
      server.set("words.rowNames", "short");
      await vi.waitFor(() => expect(rpc.settings).toHaveBeenCalledTimes(2));
      await server.saveNow("system.exportFile", true);
      read.reject(new Error("offline"));
      await saving;

      expect(server.value("system.exportFile")).toBe(true);
      if (first === "draft") {
        expect(server.saved()?.values["words.rowNames"]).toBe("full");
        expect([server.value("words.rowNames"), server.dirty()]).toEqual(["short", true]);
      } else {
        expect([server.value("system.telemetry"), server.dirty()]).toEqual([true, false]);
      }
    },
  );

  it("reloads and marks a custom provider whose definition changed since the window showed it", async () => {
    const issue = { key: "providers.custom.gw", message: CHANGED_SINCE_REVIEW };
    const rpc = fakeRpc({ ok: false, issues: [issue] });
    const server = createServerSettings(rpc);
    await server.load();
    server.switchCustom("gw", true);
    const now = {
      url: "https://other.example/quota",
      key: "environment variable OTHER",
      insecure: false,
    };
    rpc.settings.mockResolvedValue({
      ...SAVED,
      custom: [{ id: "gw", label: "Gateway", enabled: false, request: now, fingerprint: "fp-b" }],
    });

    await expect(server.save()).rejects.toThrow(CHANGED_SINCE_REVIEW);

    expect(rpc.saveSettings).toHaveBeenCalledWith({
      patch: {},
      customEnabled: { gw: { enabled: true, fingerprint: "fp-a" } },
    });
    expect(server.saved()?.custom[0]?.request).toEqual(now);
    expect([server.customOn("gw"), server.changedSinceReview("gw"), server.dirty()]).toEqual([
      false,
      true,
      false,
    ]);
    // Switching it on again, after looking at the new details, sends their fingerprint.
    server.switchCustom("gw", true);
    expect(server.changedSinceReview("gw")).toBe(false);
    await expect(server.save()).rejects.toThrow();
    expect(rpc.saveSettings).toHaveBeenLastCalledWith({
      patch: {},
      customEnabled: { gw: { enabled: true, fingerprint: "fp-b" } },
    });
  });
  it("sends the definition fingerprint reviewed at the switch, even after a live update", async () => {
    const rpc = fakeRpc({
      ok: false,
      issues: [{ key: "providers.custom.gw", message: CHANGED_SINCE_REVIEW }],
    });
    const server = createServerSettings(rpc);
    await server.load();
    server.switchCustom("gw", true);
    server.receive({ ...SAVED, custom: [{ ...SAVED.custom[0]!, fingerprint: "fp-b" }] });
    await expect(server.save()).rejects.toThrow(CHANGED_SINCE_REVIEW);
    expect(rpc.saveSettings).toHaveBeenCalledWith({
      patch: {},
      customEnabled: { gw: { enabled: true, fingerprint: "fp-a" } },
    });
  });

  it("shares one Save request when Save is pressed twice", async () => {
    let release = () => {};
    const rpc = fakeRpc(
      undefined,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");
    const first = server.save();
    const second = server.save();
    expect(first).toBe(second);
    server.set("words.rowNames", "bare");
    release();
    await first;
    expect(rpc.saveSettings).toHaveBeenCalledTimes(1);
    expect([server.value("words.rowNames"), server.dirty()]).toEqual(["bare", true]);
  });

  it("can retry a transport failure without losing drafts", async () => {
    const rpc = fakeRpc();
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");
    rpc.saveSettings.mockRejectedValueOnce(new Error("disconnected"));
    await expect(server.save()).rejects.toThrow("disconnected");
    server.set("words.rowNames", "bare");
    await server.save();
    expect([server.value("words.rowNames"), server.dirty()]).toEqual(["bare", false]);
  });

  it("keeps a custom switch reverted while Save is waiting", async () => {
    let release = () => {};
    const rpc = fakeRpc(
      undefined,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const server = createServerSettings(rpc);
    await server.load();
    server.switchCustom("gw", true);
    const saving = server.save();
    server.switchCustom("gw", false);
    release();
    await saving;
    expect([server.customOn("gw"), server.dirty()]).toEqual([false, true]);
  });

  it("keeps a newer live update when the Save follow-up read answers late", async () => {
    let answer = (_next: QuotaRpcSettingsOutput) => {};
    const rpc = fakeRpc();
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");
    rpc.settings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const saving = server.save();
    await vi.waitFor(() => expect(rpc.settings).toHaveBeenCalledTimes(2));
    server.receive({
      ...SAVED,
      values: { ...SAVED.values, "words.rowNames": "bare", "layout.barWidth": 12 },
    });
    answer({
      ...SAVED,
      values: { ...SAVED.values, "words.rowNames": "full", "layout.barWidth": 8 },
    });
    await saving;
    expect([
      server.value("words.rowNames"),
      server.value("layout.barWidth"),
      server.dirty(),
    ]).toEqual(["bare", 12, false]);
  });

  /** A server whose file sets `values`, and a save that waits for the returned `release`. */
  function heldSave(values: Record<string, unknown>) {
    const held = { release: () => {} };
    const saved = {
      ...SAVED,
      values: { ...SAVED.values, ...values },
      fromFile: Object.keys(values),
    };
    const rpc = {
      settings: vi.fn(async () => structuredClone(saved)),
      saveSettings: vi.fn(async (_input: QuotaRpcSaveSettingsInput) => {
        await new Promise<void>((resolve) => {
          held.release = resolve;
        });
        return { ok: true, issues: [] };
      }),
    };
    return { rpc, held };
  }

  it("keeps a record Reset made while Save waits when one of its entries changes after it", async () => {
    const { rpc, held } = heldSave({ "collapsed.window": { anthropic: "weekly" } });
    const server = createServerSettings(rpc);
    await server.load();
    server.set("words.rowNames", "full");

    const saving = server.save();
    server.reset("collapsed.window");
    server.set("collapsed.window", { openai: "five_hour" });
    held.release();
    await saving;

    expect(server.value("collapsed.window")).toEqual({ openai: "five_hour" });
    const next = server.save();
    held.release();
    await next;
    expect(rpc.saveSettings.mock.calls[1]?.[0].patch).toEqual({
      collapsed: { window: { anthropic: null, openai: "five_hour" } },
    });
  });

  it("keeps a Reset of a key the file sets to its default when the line goes away and back", async () => {
    const { rpc, held } = heldSave({ "statusLine.show": true });
    const server = createServerSettings(rpc);
    await server.load();

    server.reset("statusLine.show");
    server.set("statusLine.show", false);
    server.set("statusLine.show", true);
    const saving = server.save();
    held.release();
    await saving;

    expect(rpc.saveSettings.mock.calls[0]?.[0].patch).toEqual({ statusLine: { show: null } });
  });

  it("treats timeout overrides as retired even when an older server supplies them", async () => {
    const rpc = fakeRpc();
    const key = "providers.checking.requestTimeoutMs";
    rpc.settings.mockResolvedValue({ ...SAVED, values: { ...SAVED.values, [key]: 5000 } });
    const server = createServerSettings(rpc);
    await server.load();
    expect(FIELDS.some((field) => field.path === key)).toBe(false);
    expect(server.dirty()).toBe(false);
  });

  it("resets a changed value when an older server sends no file keys", async () => {
    const rpc = fakeRpc();
    rpc.settings.mockResolvedValue({
      ...SAVED,
      values: { ...SAVED.values, "words.rowNames": "full" },
    });
    const server = createServerSettings(rpc);
    await server.load();

    server.reset("words.rowNames");
    server.reset("providers.off");

    expect(server.value("words.rowNames")).toBe("short");
    await server.save();
    expect(rpc.saveSettings).toHaveBeenCalledWith({ patch: { words: { rowNames: null } } });
  });

  it("rebases a window change made during Save over another TUI's windows", async () => {
    let release = () => {};
    const next: QuotaRpcSettingsOutput = {
      ...SAVED,
      values: { ...SAVED.values, "statusLine.window": { first: "week", other: "month" } },
    };
    const rpc = {
      settings: vi
        .fn()
        .mockResolvedValueOnce({ ...SAVED, values: { ...SAVED.values, "statusLine.window": {} } })
        .mockResolvedValue(next),
      saveSettings: vi.fn(async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { ok: true, issues: [] };
      }),
    };
    const server = createServerSettings(rpc);
    await server.load();
    server.set("statusLine.window", { first: "week" });
    const saving = server.save();
    server.set("statusLine.window", { first: "day" });
    server.receive(next);
    release();
    await saving;
    expect(server.value("statusLine.window")).toEqual({ first: "day", other: "month" });
    expect(server.dirty()).toBe(true);
  });

  describe("words on the surfaces", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    /** The server's last snapshot: it still has the words from before Save. */
    const SNAPSHOT: QuotaSnapshot = {
      version: 6,
      providers: [
        {
          providerId: "copilot",
          label: "Copilot",
          rows: [
            {
              id: "copilot.weekly",
              providerId: "copilot",
              label: "Weekly",
              type: "quota",
              method: "remote_api",
              authority: "provider_reported",
              window: "week",
              prominence: "primary",
              percentRemaining: 80,
            },
          ],
          okAtMs: 0,
          checkedAtMs: 0,
          refreshing: false,
          debug: [],
        },
      ],
      resetNotices: [],
      generatedAtMs: 0,
      serverId: "server",
      revision: 1,
      words: { ...DEFAULT_WORDS, rowNames: "short" },
    };

    it("keeps showing the saved words between Save and the server's changed event", async () => {
      // The sidebar's minute clock never runs here.
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      stubJsx();
      const server = createServerSettings(fakeRpc());
      await server.load();
      const display = createFileDisplay(server).shown;
      // The snapshot carries the unsaved words too, so while editing both places agree; only
      // after Save, before the changed event, do the snapshot's words fall back to the old ones.
      const snapshot = (): QuotaSnapshot =>
        server.dirty() ? { ...SNAPSHOT, words: display().words } : SNAPSHOT;
      const host = {
        theme: () => THEME,
        display,
        quota: { watch: () => () => {}, snapshot } as unknown as QuotaClient,
        editing: {
          marked: () => undefined,
          panelOpen: () => undefined,
          sidebarShown: () => () => {},
          sidebarOnScreen: () => true,
          tabOpen: () => false,
        },
      };
      const sidebar = () =>
        textLines(SidebarPanel({ host, sessionID: "ses_1", open: () => true, setOpen: () => {} }))
          .map((line) => line.replace(/\s+/gu, " ").trim())
          .join(" | ");
      const LEFT = "▼ Quota left | Copilot | 7d ████████████████░░░░ 80%";
      const FULL = LEFT.replace("7d", "Weekly");

      expect(sidebar()).toBe(LEFT);
      server.set("words.rowNames", "full");
      expect(sidebar()).toBe(FULL);
      await server.save();
      // The draft is gone and no changed event came yet: the saved words show, not the old ones.
      expect(server.dirty()).toBe(false);
      expect(sidebar()).toBe(FULL);
    });
  });
});
