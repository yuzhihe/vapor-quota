import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { SETTINGS_SCHEMA } from "../src/settings/schema.js";
import { answer, first, host, keyed, named, props, settle } from "./helpers/rune-host.js";
import { REPORT } from "./helpers/usage-report.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

for (const theme of ["light", "dark"] as const) {
  it(`anchors and resizes the ${theme} panel without disturbing its menus or refreshing`, async () => {
    const OpenAsync = vi.fn(async () => null);
    const h = host(first, null, "", theme, { OpenAsync }, true);
    h.calls[0].finish(answer("Orchid"));
    await settle();
    const press = () => keyed(h.strip({ ...props, width: 900 })!, "quota-header").onPress!();
    const panel = () => h.choices()!;
    press();
    expect(h.placement()).toMatchObject({
      id: "quota-panel",
      side: "bottom",
      align: "end",
      gap: 5,
      anchorKey: "quota-header",
      triggerKey: "quota-header",
    });
    expect(h.open).not.toHaveBeenCalled();
    expect(panel()).toMatchObject({ key: "panel.anchor", w: 480, shadow: "floating" });
    expect(panel().enter).toMatch(/^fade slide-down spring:[\d.]+:0$/u);
    expect(panel().exit).toMatch(/^fade slide-up spring:[\d.]+:0$/u);
    h.call("refresh").finish(answer("Orchid", 2));
    await settle();
    named(panel(), "Settings").onPress!();
    panel();
    await settle();
    h.call("settingsSchema").reply({ rules: SETTINGS_SCHEMA, path: "/example/settings.jsonc" });
    await settle();
    h.call("settings").reply(answer("Orchid").settings);
    await settle();
    keyed(panel(), "layout.panelWidth.1").onPress!();
    expect(panel().w).toBe(360);
    named(panel(), "Back").onPress!();
    keyed(panel(), "view.usage").onPress!();
    h.call("usage").reply({ report: REPORT });
    await settle();
    keyed(panel(), "filter.range").onPress!();
    await settle();
    expect(OpenAsync).toHaveBeenCalledOnce();
    expect(panel().key).toBe("panel.anchor");
    h.strip({ ...props, width: 342 });
    expect(panel().w).toBe(310);
    press();
    expect(h.choices()).toBeNull();
    expect(h.calls.filter((c) => c.method === "refresh")).toHaveLength(1);
    press();
    expect(panel().w).toBe(360);
    Object.assign(h.view, { reducedMotion: true });
    expect(panel()).toMatchObject({ enter: "none", exit: "none", key: "panel.anchor" });
    h.dismissPopover();
    expect(h.choices()).toBeNull();
    expect(h.calls.filter((c) => c.method === "refresh")).toHaveLength(2);
    h.commands.quota.run();
    expect(h.open).toHaveBeenCalledWith("quota");
    h.dispose();
  });
}
