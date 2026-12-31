import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { surfaceSettings } from "../src/gui/surface-settings.js";
import { settingsFromValues } from "../src/settings/display.js";
import {
  loadSettings,
  saveSettings,
  settingsPath,
  SETTINGS_SCHEMA,
} from "../src/settings/index.js";

it("defaults to reset notices only and drops removed controls", () => {
  const settings = settingsFromValues({});
  expect(settings.toast).toMatchObject({ show: true, seconds: 9 });
  expect(settings.statusLine.composerPill).toBe(false);
  for (const key of [
    "system.oldCommands",
    "statusLine.withSidePanel",
    "toast.afterReply",
    "toast.afterQuestion",
    "toast.afterCompaction",
    "toast.whenAllFail",
    "toast.runsOut",
    "toast.sessionTokens",
    "toast.resetNotice",
    "toast.layout",
  ]) {
    expect(Object.hasOwn(SETTINGS_SCHEMA, key)).toBe(false);
  }
});

it("ignores old styles, keeps the original file for rollback and rejects new style patches", async () => {
  const root = mkdtempSync(join(tmpdir(), "phase1-"));
  vi.stubEnv("OPENCODE_CONFIG_DIR", root);
  vi.stubEnv("XDG_STATE_HOME", join(root, "state"));
  try {
    const path = settingsPath();
    expect(path.startsWith(root)).toBe(true);
    mkdirSync(dirname(path), { recursive: true });
    const old = JSON.stringify({
      colors: { good: "#123456", lowBelow: 17 },
      layout: { bar: "none", barWidth: 3 },
      words: { percent: "used", resetDecimals: 3 },
      toast: { show: false, afterReply: "always" },
      sidebar: { names: { "openai.weekly": "Old" } },
      system: { oldCommands: true },
      providers: { checking: { minIntervalMs: 1, requestTimeoutMs: 1, waitForQuotaReset: false } },
    });
    writeFileSync(path, old);
    const result = await loadSettings();
    expect(result.issues).toEqual([]);
    expect(result.settings).toMatchObject({
      providers: { checking: { waitForQuotaReset: false } },
      colors: { good: undefined, lowBelow: 17 },
      layout: { bar: "blocks", barWidth: "fill" },
      words: { percent: "left", resetDecimals: 1 },
      toast: { show: false },
    });
    expect(settingsFromValues({ "layout.bar": "none" }).layout.bar).toBe("blocks");
    expect(surfaceSettings(undefined, { "layout.bar": "none" }).layout.bar).toBe("rounded-blocks");
    expect(SETTINGS_SCHEMA).not.toHaveProperty(["colors.good"]);
    expect((await saveSettings({ layout: { bar: "dots" } })).issues.length).toBeGreaterThan(0);
    expect(readFileSync(path, "utf8")).toBe(old);
    await saveSettings({ colors: { lowBelow: 11 } });
    expect((await loadSettings()).settings.colors.lowBelow).toBe(11);
    expect(readFileSync(path, "utf8")).toContain("#123456");
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { force: true, recursive: true });
  }
});
