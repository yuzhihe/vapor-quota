/** Settings rules, defaults and display values shared by the server, TUI and Desktop. */
import type { QuotaWindow } from "../core/types.js";
import { isQuotaWindow } from "../core/windows.js";
import { isRecord } from "../lib/json-guards.js";
import { setPath, THEME_COLOR_NAMES } from "./shared.js";

type NumberBounds = { min?: number; above?: number; max?: number };
export type SettingRule = (
  | { kind: "boolean" }
  | { kind: "choice"; values: readonly string[] }
  /**
   * `above` is an exclusive lower bound, `min` and `max` inclusive ones. `word` is a word the
   * setting takes instead of a number ("fill").
   */
  | ({ kind: "number"; integer: boolean; nullable?: boolean; word?: string } & NumberBounds)
  /** An absolute or `~/` path without `..`; also "" or a command name when allowed. */
  | { kind: "path"; allowEmpty?: boolean; allowCommand?: boolean }
  | { kind: "strings"; dividers?: boolean }
  | { kind: "providers" | "customProviders" | "rowOrder" | "window" | "color" }
  | { kind: "separator"; maxLength: number }
) & {
  default: unknown;
  /** Only the file sets it (by hand or by an agent): `saveSettings` needs `allowFileOnly`. */
  fileOnly?: boolean;
};

const bool = (value: boolean) => ({ kind: "boolean", default: value }) as const;
const resetFormats = ["off", "count", "compact", "expiry", "countdown", "detailed"] as const;
const choice = <const V extends readonly string[]>(values: V, value: V[number]) =>
  ({ kind: "choice", values, default: value }) as const;
const whole = (min: number, max?: number) => ({ kind: "number", integer: true, min, max }) as const;
const USD = { kind: "number", integer: false, above: 0, nullable: true, default: null } as const;

export const SIDEBAR_DIVIDER_ID = "---";

/** Every setting by its dotted key with its default, in the order a new file lists them. */
export const SETTINGS_SCHEMA = {
  version: { ...whole(6, 6), default: 6 },
  "sidebar.show": bool(true),
  "sidebar.sessionTokens": bool(true),
  "sidebar.showPlan": bool(true),
  "sidebar.resetCredits": choice(resetFormats, "compact"),
  "sidebar.runsOut": bool(true),
  "sidebar.hidden": { kind: "strings", default: [] },
  "sidebar.providerOrder": { kind: "strings", dividers: true, default: [] },
  "sidebar.rowOrder": { kind: "rowOrder", default: {} },
  "collapsed.show": bool(true),
  "collapsed.runsOut": bool(false),
  "collapsed.hidden": { kind: "strings", default: [] },
  "collapsed.providerOrder": { kind: "strings", default: [] },
  "collapsed.rowOrder": { kind: "rowOrder", default: {} },
  /** A window by provider id; `ALL_PROVIDERS` ("*") for every provider without its own. */
  "collapsed.window": { kind: "window", default: {} },
  "statusLine.show": bool(true),
  /** Terminal session prompt only. */
  "statusLine.position": choice(["below", "above"], "below"),
  "statusLine.resetCredits": choice(resetFormats, "off"),
  /** The TUI's: also while a sidebar panel shows quota; else only when none is on screen. */
  "statusLine.withSidebar": bool(false),
  /** Desktop's optional pill above the message box. */
  "statusLine.composerPill": bool(false),
  "statusLine.showPlan": bool(true),
  "statusLine.runsOut": bool(false),
  "statusLine.hidden": { kind: "strings", default: [] },
  "statusLine.providerOrder": { kind: "strings", default: [] },
  "statusLine.rowOrder": { kind: "rowOrder", default: {} },
  "statusLine.window": { kind: "window", default: {} },
  "statusLine.detail": choice(["auto", "one", "full", "bar", "reset", "numbers"], "auto"),
  "statusLine.width": { ...whole(0, 1000), default: 0 },
  "statusLine.autoScrollSeconds": { ...whole(0, 600), default: 0 },
  "statusLine.home": bool(false),
  "toast.show": bool(true),
  "toast.hidden": { kind: "strings", default: [] },
  "toast.providerOrder": { kind: "strings", default: [] },
  "toast.rowOrder": { kind: "rowOrder", default: {} },
  "toast.seconds": { ...whole(1, 120), default: 9 },
  /**
   * What the bar colors follow: "left", the share left against the two levels below; "pace", how
   * fast the limit is used against even use until its reset (the share left without a reset).
   */
  "colors.levelBy": choice(["left", "pace"], "left"),
  "colors.warningBelow": { ...whole(0, 100), default: 50 },
  "colors.lowBelow": { ...whole(0, 100), default: 20 },
  /** The ┃ mark where even use would be, in every place's bars, the Limits tab's too. */
  "layout.evenUse": bool(true),
  "layout.mistChart": bool(false),
  /**
   * "4.5d" (smart), "2h 14m", "2h14m", "2h", "2.2h" (with `resetDecimals`), or "percent": the
   * share of the window's time left (used, with `percent` "used"), then the time in its largest
   * unit ("58%/91% 4d"); that time alone when the window's start is unknown.
   */
  "words.reset": choice(["smart", "exact", "compact", "short", "decimal", "percent"], "smart"),
  /**
   * How the sidebar, the collapsed panel, the status line and toasts name a row: "short" by its
   * window ("5h", "7d") unless another row of its provider has the same one, "full" by its label.
   */
  "words.rowNames": choice(["short", "full"], "short"),
  /** "detailed" also shows supplementary rows. */
  "words.detail": choice(["summary", "detailed"], "summary"),
  /** Show only the providers serving the session's current model. */
  "words.onlyCurrentModel": bool(false),
  /** Prefix multiple custom providers with "Custom providers (...)". Off keeps it on clashes or partial errors. */
  "words.customProviderPrefix": bool(true),
  /** Session tokens of this session, or with its subagents. */
  "words.sessionTokens": choice(["current", "tree"], "current"),
  "providers.off": { kind: "providers", default: [] },
  "providers.custom": { kind: "customProviders", default: [], fileOnly: true },
  /** The Claude CLI quota runs for Claude limits. */
  "providers.anthropic.binaryPath": {
    kind: "path",
    allowCommand: true,
    default: "claude",
    fileOnly: true,
  },
  "providers.cursor.plan": choice(["none", "pro", "pro-plus", "ultra"], "none"),
  "providers.cursor.includedApiUsd": USD,
  "providers.cursor.billingCycleStartDay": { ...whole(1, 28), nullable: true, default: null },
  "providers.opencode.monthlyLimitUsd": USD,
  "providers.openai.codexCliSource": bool(false),
  "providers.openai.resetCredits": bool(false),
  "providers.checking.waitForQuotaReset": bool(true),
  "providers.pricing.source": choice(["auto", "bundled", "runtime"], "auto"),
  "providers.pricing.autoRefreshDays": { ...whole(1), default: 7 },
  "providers.pricing.refreshConnectedProviders": bool(false),
  "system.exportFile": bool(false),
  /** "" = `$XDG_CACHE_HOME/opencode/quota-export.json`. */
  "system.exportPath": { kind: "path", allowEmpty: true, default: "", fileOnly: true },
  "system.telemetry": bool(false),
  /** TUI only: "new" opens Customize; "classic" shows the old Layout and Colors tabs. */
  "system.settingsMenu": choice(["new", "classic"], "new"),
} as const satisfies Record<string, SettingRule>;

type KindValue<CustomProvider> = {
  boolean: boolean;
  number: number;
  path: string;
  providers: string[];
  strings: string[];
  rowOrder: Record<string, string[]>;
  window: Record<string, "lowest" | QuotaWindow>;
  color: (typeof THEME_COLOR_NAMES)[number] | `#${string}` | undefined;
  separator: string;
  customProviders: CustomProvider[];
};
type ValueOf<R, CustomProvider> = R extends { values: readonly (infer V)[] }
  ? V
  : R extends { word: infer W extends string }
    ? number | W
    : R extends { nullable: true }
      ? number | null
      : R extends { kind: infer K extends keyof KindValue<CustomProvider> }
        ? KindValue<CustomProvider>[K]
        : never;
type Head<K> = K extends `${infer Group}.${string}` ? Group : K;
type Under<T, Group extends string> = {
  [K in keyof T as K extends `${Group}.${infer Rest}` ? Rest : never]: T[K];
};
/** `{ "a.b": X }` as `{ a: { b: X } }`. */
type Nest<T> = {
  [K in keyof T as Head<K>]: K extends `${infer Group}.${string}` ? Nest<Under<T, Group>> : T[K];
};
// Keep display constants separate from user settings and the public write API.
const fixedLayout = {
  bar: "blocks",
  barWidth: "fill",
  indent: 1,
  labelWidth: 8,
  providerGap: 1,
  separator: " · ",
};
// Old files remain readable and reversible. New writes still go through the current schema.
const retiredSettings = new Set([
  "words.percent",
  "words.resetDecimals",
  "sidebar.names",
  "toast.names",
  "toast.afterReply",
  "toast.afterQuestion",
  "toast.afterCompaction",
  "toast.whenAllFail",
  "toast.resetNotice",
  "toast.sessionTokens",
  "toast.runsOut",
  "toast.layout",
  "statusLine.withSidePanel",
  "system.oldCommands",
  "providers.checking.minIntervalMs",
  "providers.checking.requestTimeoutMs",
]);

export function retiredSetting(key: string) {
  return (
    (key.startsWith("colors.") && Object.hasOwn(ROLE_THEME, key.slice(7))) ||
    (key.startsWith("layout.") && Object.hasOwn(fixedLayout, key.slice(7))) ||
    retiredSettings.has(key)
  );
}
type Schema = typeof SETTINGS_SCHEMA;
export type Settings<CustomProvider = never> = Nest<{
  -readonly [K in keyof Schema]: ValueOf<Schema[K], CustomProvider>;
}> & {
  colors: Record<keyof typeof ROLE_THEME, KindValue<never>["color"]>;
  layout: Omit<typeof fixedLayout, "bar" | "barWidth"> & {
    bar:
      | "blocks"
      | "rounded-blocks"
      | "shades"
      | "rounded-shades"
      | "line"
      | "squares"
      | "dots"
      | "none";
    barWidth: "fill" | number;
  };
  words: { percent: "left" | "remaining" | "bare" | "used"; resetDecimals: number };
};

export const SURFACE_GROUPS = [
  "sidebar",
  "collapsed",
  "statusLine",
  "toast",
  "colors",
  "layout",
  "words",
] as const;

export type SurfaceSettings = Pick<Settings, (typeof SURFACE_GROUPS)[number]>;

/** The theme color each role follows unless its setting picks another. */
export const ROLE_THEME = {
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
} as const;

export type ColorRole = keyof typeof ROLE_THEME;

function checkNumber(rule: Extract<SettingRule, { kind: "number" }>, value: unknown): boolean {
  if (value === null) return rule.nullable === true;
  if (rule.word !== undefined && value === rule.word) return true;
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    (!rule.integer || Number.isInteger(value)) &&
    (rule.min === undefined || value >= rule.min) &&
    (rule.above === undefined || value > rule.above) &&
    (rule.max === undefined || value <= rule.max)
  );
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Checks the plain value kinds; paths and provider definitions are checked by the server. */
export function checkValue(rule: SettingRule, value: unknown): { value?: unknown; valid: boolean } {
  const invalid = { valid: false };
  switch (rule.kind) {
    case "boolean":
      return typeof value === "boolean" ? { value, valid: true } : invalid;
    case "choice":
      return typeof value === "string" && rule.values.includes(value)
        ? { value, valid: true }
        : invalid;
    case "number":
      return checkNumber(rule, value) ? { value, valid: true } : invalid;
    case "strings": {
      if (!isStringList(value)) return invalid;
      const seen = new Set<string>();
      const ids = value.filter((id) => {
        if (id === SIDEBAR_DIVIDER_ID) return rule.dividers === true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      return { value: ids, valid: true };
    }
    case "separator":
      return typeof value === "string" && value.length <= rule.maxLength
        ? { value, valid: true }
        : invalid;
    case "color":
      return value === undefined ||
        (THEME_COLOR_NAMES as readonly string[]).includes(String(value)) ||
        (typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value))
        ? { value, valid: true }
        : invalid;
    case "rowOrder":
    case "window": {
      if (!isRecord(value)) return invalid;
      const entries = Object.entries(value).filter(([id]) => id !== SIDEBAR_DIVIDER_ID);
      const valid = (item: unknown) =>
        rule.kind === "rowOrder" ? isStringList(item) : item === "lowest" || isQuotaWindow(item);
      const kept = entries.filter(([, item]) => valid(item));
      return {
        value: Object.fromEntries(
          kept.map(([id, item]) => [
            id,
            Array.isArray(item) ? item.filter((row) => row !== SIDEBAR_DIVIDER_ID) : item,
          ]),
        ),
        valid: kept.length === entries.length,
      };
    }
    default:
      return invalid;
  }
}

/** Defaults are JSON values or undefined. Desktop has no structured clone API. */
export function copyDefault(value: unknown): unknown {
  return value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
}

/** Reads saved dotted values over the rules' defaults, optionally for only the display groups. */
function readValues(values: Readonly<Record<string, unknown>>, surfacesOnly = false): object {
  const settings = {
    layout: { ...fixedLayout },
    words: { percent: "left", resetDecimals: 1 },
    colors: Object.fromEntries(Object.keys(ROLE_THEME).map((role) => [role, undefined])),
  };
  const groups: readonly string[] = SURFACE_GROUPS;
  for (const [key, rule] of Object.entries(SETTINGS_SCHEMA)) {
    if (surfacesOnly && !groups.includes(key.split(".")[0])) continue;
    const saved = Object.hasOwn(values, key) ? values[key] : undefined;
    const value = saved === undefined ? undefined : checkValue(rule, saved).value;
    setPath(settings, key, value === undefined ? copyDefault(rule.default) : value);
  }
  return settings;
}

export function defaultSettings<CustomProvider = never>(): Settings<CustomProvider> {
  return readValues({}) as Settings<CustomProvider>;
}

/** The display groups in saved values, with defaults for missing or invalid values. */
export function settingsFromValues(values: Readonly<Record<string, unknown>>): SurfaceSettings {
  return readValues(values, true) as SurfaceSettings;
}
