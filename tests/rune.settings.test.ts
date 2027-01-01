import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { clientSettings, defaultSettings, SETTINGS_SCHEMA } from "../src/settings/schema.js";
import { CHANGED_SINCE_REVIEW } from "../src/settings/shared.js";
import { answer, changed, first, host, keyed, named, nodes, settle } from "./helpers/rune-host.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
const path = "/home/example/opencode-quota/settings.jsonc";
async function loaded(file = path, custom = true, enabled = false, store?: Map<string, boolean>) {
  const h = host(undefined, undefined, undefined, undefined, undefined, false, store);
  const saved = clientSettings({ settings: defaultSettings(), fromFile: [], issues: [] });
  if (custom)
    saved.custom.push({
      id: "sample",
      label: "Sample",
      enabled,
      fingerprint: "reviewed",
      request: { key: "SAMPLE_KEY", url: "http://example.test/quota", insecure: true },
    });
  const snapshot = answer("OpenAI");
  snapshot.settings = saved;
  snapshot.providers.push({
    ...snapshot.providers[0],
    providerId: "cursor",
    label: "Cursor",
    rows: [],
  });
  h.calls[0].finish(snapshot);
  await settle();
  named(h.status(), "Settings").onPress!();
  expect(JSON.stringify(h.status())).toContain("Loading settings");
  await settle();
  h.call("settingsSchema").reply({ rules: SETTINGS_SCHEMA, path: file });
  await settle();
  h.call("settings").reply(saved);
  await settle();
  h.call("status").reply({ text: "Local setup report" });
  h.call("noticeList").reply({ notices: [{ id: "test", message: "Current notice" }] });
  await settle();
  const control = (key: string) => keyed(h.status(), key);
  const writes = () => h.calls.filter((c) => c.method === "saveSettings");
  const replace = () => {
    const latest = { ...saved, custom: [{ ...saved.custom[0], fingerprint: "replacement" }] };
    h.emit(
      changed,
      { snapshot: { ...snapshot, revision: 2, settings: latest } },
      { directory: "/one" },
    );
    return latest;
  };
  return { ...h, saved, control, writes, replace };
}

describe("Vapor settings", () => {
  it("confirms custom provider tests, prevents concurrent requests, and shows results", async () => {
    const h = await loaded(path, true, true);
    const tests = () => h.calls.filter((c) => c.method === "testProvider");
    h.control("disclose.custom.sample").onPress!();
    named(h.status(), "Test").onPress!();
    const cancelled = named(h.status(), "Run test");
    named(h.status(), "Cancel").onPress!();
    cancelled.onPress!();
    expect(tests()).toHaveLength(0);

    named(h.status(), "Test").onPress!();
    const run = named(h.status(), "Run test");
    run.onPress!();
    run.onPress!();
    expect(tests()).toHaveLength(1);
    expect(tests()[0].input).toEqual({ id: "sample", fingerprint: "reviewed" });
    expect(named(h.status(), "Testing…")).toBeDefined();
    tests()[0].reply({ ok: true, message: "Test passed · 72% remaining" });
    await settle();
    expect(named(h.status(), "Test passed · 72% remaining")).toBeDefined();
    named(h.status(), "Test again").onPress!();
    named(h.status(), "Run test").onPress!();
    expect(tests()).toHaveLength(2);
    expect(tests()[1].input).toEqual({ id: "sample", fingerprint: "reviewed" });
    tests()[1].reply({ ok: false, message: "Test failed" });
    await settle();
    expect(named(h.status(), "Test failed")).toBeDefined();
    expect(named(h.status(), "Test again")).toBeDefined();
    h.dispose();
  });
  it("does not test a disabled custom provider", async () => {
    const h = await loaded();
    h.control("disclose.custom.sample").onPress!();
    const test = named(h.status(), "Test");
    test.onPress?.();
    expect(h.calls.filter((c) => c.method === "testProvider")).toHaveLength(0);
    h.dispose();
  });
  it("defaults to grayscale and saves only the palette toggle", async () => {
    const h = await loaded();
    const control = h.control("layout.mistChart");
    expect(control).toMatchObject({ role: "switch", w: 32, h: 32 });
    expect(keyed(control, "track")).toMatchObject({ w: 32, h: 18, fill: { hex: "#484848" } });
    expect(keyed(control, "thumb")).toMatchObject({ w: 12, h: 12, pin: { left: 3, top: 3 } });
    control.onPress!();
    expect(h.call("saveSettings").input).toEqual({ patch: { layout: { mistChart: true } } });
    expect(h.calls.map((c) => c.method)).not.toContain("refresh");
    h.dispose();
  });
  it("remembers Refresh on open as a desktop preference without refreshing", async () => {
    const store = new Map<string, boolean>();
    const h = await loaded(path, false, false, store);
    const control = h.control("layout.refreshOnOpen");
    expect(control).toMatchObject({ role: "switch", w: 32, h: 32 });
    expect(control.label).toBe("Refresh on open: On");
    control.onPress!();
    expect(store.get("refreshOnOpen")).toBe(false);
    expect(h.control("layout.refreshOnOpen").label).toBe("Refresh on open: Off");
    expect(h.calls.map((c) => c.method)).not.toContain("refresh");
    expect(h.writes()).toHaveLength(0);
    h.dispose();
    const restarted = await loaded(path, false, false, store);
    expect(restarted.control("layout.refreshOnOpen").label).toBe("Refresh on open: Off");
    expect(restarted.calls.map((c) => c.method)).not.toContain("refresh");
    restarted.dispose();
  });
  it("uses the same sections in both locations and scopes search to live controls", async () => {
    const h = await loaded();
    for (const { id } of h.settings.entries) expect(keyed(h.page(id), id)).toBeDefined();
    expect(h.settings.entries.some(({ id }) => /sidebar|collapsed|studio|colors/.test(id))).toBe(
      false,
    );
    expect(h.calls.map((c) => c.method)).not.toContain("refresh");
    expect(h.writes()).toHaveLength(0);
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("defaults to Wide and shares the desktop width without saving a server setting", async () => {
    const h = await loaded();
    expect(h.control("layout.panelWidth.0").label).toBe("Wide, selected");
    h.control("layout.panelWidth.1").onPress!();
    expect(h.control("panel.content").w).toBe(360);
    expect(keyed(h.page(), "layout.panelWidth.1").label).toBe("Narrow, selected");
    named(h.status(), "Back").onPress!();
    expect(h.control("view.usage").w).toBe(55);
    named(h.status(), "Settings").onPress!();
    h.control("layout.panelWidth").onKey!({ keyName: "Home" });
    expect(h.control("layout.panelWidth.0").label).toBe("Wide, selected");
    expect(nodes(h.status()).some((node) => node.key === "panel.frame")).toBe(false);
    expect(h.writes()).toHaveLength(0);
    expect(h.calls.some((c) => c.method === "refresh")).toBe(false);
    h.dispose();
  });
  it("keeps a single provider open and prevents invalid writes", async () => {
    const h = await loaded();
    const key = "providers.cursor.billingCycleStartDay";
    h.control("disclose.cursor").onPress!();
    const invalid = h.control(key).editor!;
    invalid.type("31");
    invalid.blur();
    h.control("disclose.openai").onPress!();
    expect(nodes(h.status()).some((n) => n.id === key)).toBe(false);
    expect(h.control("providers.openai.resetCredits")).toBeDefined();
    expect(keyed(h.page(key), key).invalid).toBe(true);
    expect(h.writes()).toHaveLength(0);
    const valid = keyed(h.page(key), key).editor!;
    valid.type("18");
    valid.Submitted.emit("18");
    expect(h.call("saveSettings").input).toEqual({
      patch: { providers: { cursor: { billingCycleStartDay: 18 } } },
    });
    h.dispose();
  });
  it("serializes quick changes and reports a refusal without applying the failed change", async () => {
    const h = await loaded();
    const field = h.control("toast.seconds").editor!;
    field.type("15");
    field.blur();
    h.control("toast.show").onPress!();
    expect(h.writes()).toHaveLength(1);
    expect(h.writes()[0].input).toEqual({ patch: { toast: { seconds: 15 } } });
    h.call("saveSettings").reply({ ok: true, issues: [] });
    await settle();
    h.call("settings").reply({ ...h.saved, values: { ...h.saved.values, "toast.seconds": 15 } });
    await settle();
    expect(h.writes()).toHaveLength(2);
    expect(h.writes()[1].input).toEqual({ patch: { toast: { show: false } } });
    h.call("saveSettings").fail("write refused");
    await settle();
    expect(JSON.stringify(h.status())).toContain("write refused");
    expect(keyed(h.control("toast.show"), "thumb").pin?.left).toBe(17);
    expect(h.control("toast.seconds").editor!.Text()).toBe("15");
    h.dispose();
  });
  it("defers partial numbers, cancels with Escape and commits only once on Enter and blur", async () => {
    const h = await loaded();
    const field = h.control("toast.seconds").editor!;
    field.type("1");
    field.type("12");
    field.type("124");
    expect(h.writes()).toHaveLength(0);
    expect(h.control("toast.seconds").invalid).toBe(true);
    field.KeyPressed.emit("Escape");
    expect(field.Text()).toBe("9");
    expect(h.writes()).toHaveLength(0);
    field.type("12");
    field.Submitted.emit("12");
    expect(field.Focused()).toBe(true);
    field.blur();
    expect(h.writes()).toHaveLength(1);
    expect(h.writes()[0].input).toEqual({ patch: { toast: { seconds: 12 } } });
    h.dispose();
  });
  it("discloses custom requests and binds the change to the reviewed fingerprint", async () => {
    const h = await loaded();
    expect(JSON.stringify(h.status())).not.toContain("SAMPLE_KEY");
    expect(h.control("row.custom.sample").fill).toBeUndefined();
    expect(JSON.stringify(h.control("row.custom.sample"))).toContain("Custom");
    h.control("disclose.custom.sample").onPress!();
    expect(
      nodes(h.control("options.custom.sample"))
        .map((n) => n.text)
        .join(" "),
    ).toMatch(/http:\/\/example.test\/quota.*unencrypted/u);
    h.control("custom.sample").onPress!();
    expect(
      nodes(h.status())
        .map((n) => n.text)
        .join(" ")
        .replaceAll("\u200b", ""),
    ).toMatch(/SAMPLE_KEY.*http:\/\/example.test\/quota.*unencrypted/u);
    expect(h.writes()).toHaveLength(0);
    named(h.status(), "Enable").onPress!();
    expect(h.call("saveSettings").input).toEqual({
      patch: {},
      customEnabled: { sample: { enabled: true, fingerprint: "reviewed" } },
    });
    const latest = h.replace();
    h.call("saveSettings").reply({
      ok: false,
      issues: [{ key: "providers.custom.sample", message: CHANGED_SINCE_REVIEW }],
    });
    await settle();
    h.call("settings").reply(latest);
    await settle();
    expect(keyed(h.control("custom.sample"), "thumb").pin?.left).toBe(3);
    expect(JSON.stringify(h.page())).toContain("Changed since your review");
    h.dispose();
  });
  it("ignores a stale disclosure after a provider definition changes", async () => {
    const h = await loaded();
    const old = h.control("custom.sample");
    old.onPress!();
    const enable = named(h.status(), "Enable");
    h.replace();
    enable.onPress!();
    old.onPress!();
    expect(h.writes()).toHaveLength(0);
    expect(nodes(h.status()).some((n) => n.text === "Enable")).toBe(false);
    h.dispose();
  });
  it("shows the price controls only when expanded and saves the selected source", async () => {
    const h = await loaded();
    const key = "providers.pricing.source";
    expect(nodes(h.status()).some((n) => n.key === key)).toBe(false);
    named(h.status(), "Expand API pricing").onPress!();
    expect(h.control(key).options?.map((o) => o.label)).toEqual([
      "Automatic",
      "Bundled",
      "Downloaded",
    ]);
    expect(h.control("options.pricing")).toMatchObject({
      layout: true,
      enter: expect.stringContaining("fade"),
      exit: expect.stringContaining("fade"),
    });
    h.control(key).onChange!({ value: "bundled" });
    expect(h.call("saveSettings").input).toEqual({
      patch: { providers: { pricing: { source: "bundled" } } },
    });
    expect(nodes(h.status()).some((n) => n.key === "providers.pricing.autoRefreshDays")).toBe(
      false,
    );
    h.dispose();
  });
  it("keeps provider disclosure separate from its toggle and animates the new group", async () => {
    const h = await loaded();
    const trigger = h.control("disclose.openai");
    expect(trigger).toMatchObject({ role: "button", grow: 1 });
    expect(trigger.hover).toBeUndefined();
    expect(h.control("row.openai")).toMatchObject({
      hoverTransition: 0.12,
      hover: { hex: "#373737" },
    });
    expect(h.control("row.toast.show").hover).toBeUndefined();
    expect(h.control("resets.rows").fill).toBeUndefined();
    expect(h.control("data.rows").fill).toBeUndefined();
    expect(keyed(trigger, "chevron").children?.[0]).toMatchObject({ name: "quota-down" });
    trigger.onPress!();
    expect(keyed(h.control("disclose.openai"), "chevron").children?.[0]).toMatchObject({
      name: "quota-up",
    });
    expect(h.control("options.openai").layout).toBe(true);
    expect(
      named(h.control("row.providers.openai.codexCliSource"), "Use Codex CLI credentials"),
    ).toBeDefined();
    expect(
      named(h.control("row.providers.openai.resetCredits"), "Show available resets"),
    ).toBeDefined();
    h.control("disclose.cursor").onPress!();
    expect(nodes(h.status()).some((n) => n.key === "options.openai")).toBe(false);
    expect(h.writes()).toHaveLength(0);
    h.dispose();
  });
  it("makes switch rows clickable and overlays separators without increasing layout height", async () => {
    const h = await loaded();
    const row = h.control("row.toast.show");
    expect(row.onPress).toBeTypeOf("function");
    const separators = nodes(h.control("provider-list")).filter(
      (n) =>
        n.h === 0 &&
        n.children?.some((child) =>
          child.children?.some((line) => line.h === 1 && line.pin?.top === 0),
        ),
    );
    expect(separators.length).toBeGreaterThan(0);
    row.onPress!();
    expect(h.call("saveSettings").input).toEqual({ patch: { toast: { show: false } } });
    h.dispose();
  });
  it("keeps the empty custom guide outside the provider background and independent of data", async () => {
    const h = await loaded(path, false);
    expect(JSON.stringify(h.control("provider-list"))).not.toContain("custom-guide");
    h.control("disclose.custom-guide").onPress!();
    expect(h.control("options.custom")).toBeDefined();
    named(h.status(), "Expand API pricing").onPress!();
    expect(h.control("options.custom")).toBeDefined();
    expect(h.control("options.pricing")).toBeDefined();
    h.dispose();
  });
  it("uses compact settings geometry and hides the custom badge at narrow widths", async () => {
    const h = await loaded();
    h.side.narrow = true; // The host's narrow dialog reports a 320-point frame.
    const tree = h.status();
    expect(keyed(tree, "row.toast.show")).toMatchObject({ px: 10, gap: 8 });
    expect(keyed(tree, "row.toast.seconds").wrap).toBe(true);
    expect(named(tree, "One second less").w).toBe(22);
    expect(JSON.stringify(keyed(tree, "row.toast.seconds"))).not.toContain("quota-bell");
    expect(JSON.stringify(keyed(tree, "row.custom.sample"))).not.toContain('"text":"Custom"');
    h.dispose();
  });
  it("reviews sensitive changes and rejects a cancelled action even from a stale button", async () => {
    const h = await loaded();
    named(h.status(), "Expand Advanced").onPress!();
    h.control("system.telemetry").onPress!();
    const stale = named(h.status(), "Enable");
    named(h.status(), "Cancel").onPress!();
    stale.onPress!();
    expect(h.writes()).toHaveLength(0);
    h.control("system.telemetry").onPress!();
    named(h.status(), "Enable").onPress!();
    expect(h.call("saveSettings").input).toEqual({ patch: { system: { telemetry: true } } });
    h.dispose();
  });
  it("steps duration within its schema and hides the preview with notifications off", async () => {
    const h = await loaded();
    const more = named(h.status(), "One second more");
    more.onPress!();
    expect(h.control("toast.seconds").editor!.Text()).toBe("10");
    more.onPress!();
    expect(h.control("toast.seconds").editor!.Text()).toBe("11");
    named(h.status(), "One second less").onPress!();
    named(h.status(), "One second less").onPress!();
    expect(h.control("toast.seconds").editor!.Text()).toBe("9");
    h.control("toast.seconds").editor!.type("120");
    const disabled = named(h.status(), "One second more");
    expect(disabled).toMatchObject({ opacity: 0.4, cursor: "default" });
    disabled.onPress!();
    expect(h.control("toast.seconds").editor!.Text()).toBe("120");
    h.control("row.toast.show").onPress!();
    expect(nodes(h.status()).some((n) => n.text === "Preview")).toBe(false);
    expect(h.calls.some((c) => c.method === "refresh")).toBe(false);
    h.dispose();
  });
  it.each([true, false])(
    "keeps long paths out of settings and copies them exactly (narrow: %s)",
    async (narrow) => {
      const file = `C:\\Users\\${"long-profile-".repeat(9)}\\.config\\opencode\\opencode-quota\\settings.jsonc`;
      const h = await loaded(file, true, true);
      h.side.narrow = narrow;
      h.control("disclose.custom.sample").onPress!();
      const endpoint = named(h.status(), "http://example.test/quota");
      expect(endpoint).toMatchObject({ truncate: true, help: endpoint.text, minW: 0 });
      expect(JSON.stringify(h.status())).not.toContain("long-profile");
      named(h.status(), "Test").onPress!();
      expect(JSON.stringify(h.status())).toContain("SAMPLE_KEY");
      named(h.status(), "Cancel").onPress!();
      named(h.status(), "Expand Advanced").onPress!();
      expect(JSON.stringify(h.status())).not.toContain("long-profile");
      named(h.status(), "Copy path").onPress!();
      expect(h.copy).toHaveBeenCalledWith(file);
      h.dispose();
    },
  );
  it("copies only validated paths and diagnostics", async () => {
    const h = await loaded();
    named(h.page("system.telemetry"), "Copy path").onPress!();
    expect(h.copy).toHaveBeenCalledWith(path);
    named(h.page(), "Copy diagnostics").onPress!();
    expect(h.copy).toHaveBeenCalledWith("Local setup report");
    expect(JSON.stringify(h.page())).toContain("Current notice");
    h.dispose();
    const bad = await loaded("./settings.jsonc");
    expect(JSON.stringify(bad.page("system.telemetry"))).not.toContain("Copy path");
    bad.dispose();
  });
  it("drops stale schema requests across routes and retries failures", async () => {
    const h = host();
    h.page();
    await settle();
    const old = h.call("settingsSchema");
    h.route({ ...first, id: "next", directory: "/two" });
    h.page();
    await settle();
    h.call("settingsSchema").fail("offline");
    await settle();
    old.reply({ rules: SETTINGS_SCHEMA, path });
    await settle();
    expect(JSON.stringify(h.page())).toContain("offline");
    expect(h.calls.some((c) => c.method === "settings")).toBe(false);
    named(h.page(), "Retry").onPress!();
    expect(h.call("settingsSchema").options).toMatchObject({ directory: "/two" });
    h.dispose();
  });
});
