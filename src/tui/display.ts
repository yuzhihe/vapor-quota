/** File-backed settings for the TUI and its Settings lines. */
import type { Words } from "../core/types.js";
import {
  type CursorQuotaPlan,
  getCursorPlanDisplayName,
  getEffectiveCursorIncludedApiUsd,
} from "../lib/cursor-pricing.js";
import { isRecord } from "../lib/json-guards.js";
import { ROLE_THEME } from "../settings/display.js";
import {
  checkSetting,
  defaultSettings,
  diffSettings,
  keysUnder,
  SETTINGS_SCHEMA,
  type SettingRule,
  type Settings,
  setPath,
  THEME_COLOR_NAMES,
} from "../settings/schema.js";
import {
  DEFAULT_WORDS,
  type DurationStyle,
  formatDuration,
  largestUnit,
  percentText,
} from "../view/format.js";
export type FieldValue = string | number | boolean | null | undefined;
import type { Surface } from "../view/select.js";
import { setIn, stepIn } from "../view/settings-edit.js";

/** Named colors follow OpenCode's theme; hex colors stay fixed; bar follows the row's level. */
export type ColorChoice = NonNullable<Settings["colors"]["good"]>;
export type ColorName = Exclude<ColorChoice, "bar" | `#${string}`>;
export const COLOR_NAMES = THEME_COLOR_NAMES.filter((name): name is ColorName => name !== "bar");
type StatusDetail = Settings["statusLine"]["detail"];

export { setIn, stepIn };

/** The settings the TUI shows: the saved ones, with the Settings tabs' draft on top. */
export type DisplaySettings = Settings;

/** The theme color each role gets unless you change it. */
export const THEME_COLORS = ROLE_THEME;
const SURFACES: readonly Surface[] = ["sidebar", "collapsed", "statusLine", "toast"];

/** The value at a field's path, for example "toast.seconds". */
export function valueAt(settings: unknown, path: string): FieldValue {
  let value = settings;
  for (const key of path.split(".")) value = isRecord(value) ? value[key] : undefined;
  return value as FieldValue;
}

// ---------------------------------------------------------------------------------------------
// The Settings pages: one line per setting, every page from this table.

/**
 * The quota window's Settings pages. The tab bar shows Layout (the pages layout as "All places",
 * which also holds the `words` lines, then sidebar, collapsed, statusLine and toast), Colors and
 * Providers.
 */
export type SettingsTab =
  | "studio"
  | "sidebar"
  | "collapsed"
  | "statusLine"
  | "toast"
  | "colors"
  | "layout"
  | "providers";

export function isSurfaceTab(tab: SettingsTab): tab is Surface {
  return SURFACES.includes(tab as Surface);
}

/**
 * One setting line: ‹ › step through `values`; a
 * line with a `placeholder` a typed number. Its `path` ("toast.seconds") is also its id; its
 * default and the values it accepts are the setting's in SETTINGS_SCHEMA.
 */
export type Field = {
  path: keyof typeof SETTINGS_SCHEMA;
  tab: SettingsTab;
  title: string;
  values: readonly FieldValue[];
  show: (value: FieldValue) => string;
  /** The values ‹ › step through when some of `values` don't fit the other settings. */
  choices?: (settings: DisplaySettings) => readonly FieldValue[];
  /** A heading above the line, which starts a group. */
  group?: string;
  /** Short muted text after the value. */
  note?: string;
  /** A number you type ("a dollar amount"); nothing typed is null. */
  placeholder?: string;
  /** On the Providers tab: nested under this provider's tick, while it is ticked. */
  provider?: string;
};

type Show = (value: FieldValue) => string;
type FieldOptions = Partial<Omit<Field, "path" | "title" | "show">>;

/**
 * A setting line on the page of its first key ("toast" in "toast.seconds") unless it names one.
 * A choice steps through its values and a switch through off and on; a number names the `values` it steps through, or none when you type it.
 */
function field(path: Field["path"], title: string, show: Show, options: FieldOptions = {}): Field {
  const rule: SettingRule = SETTINGS_SCHEMA[path];
  const values =
    rule.kind === "choice" ? rule.values : rule.kind === "boolean" ? [false, true] : [];
  const tab = path.split(".")[0] as SettingsTab;
  return { path, tab, title, values, show, ...options };
}

const onOff = (off: string, on: string) => (value: FieldValue) => (value ? on : off);

/** One switch per place: the Limits tab always shows the pace. */
function runsOutField(
  surface: Exclude<Surface, "toast">,
  where: string,
  options: FieldOptions = {},
): Field {
  const note = "if your pace runs out before reset";
  return field(`${surface}.runsOut`, "Runs out in …", onOff("off", where), { note, ...options });
}

const THRESHOLDS = [10, 15, 20, 25, 30, 40, 50, 60];
const STATUS_DETAILS: Record<StatusDetail, string> = {
  auto: "as much as fits",
  one: "one provider, big bar",
  full: "bar, % and reset",
  bar: "bar and %",
  reset: "% and reset",
  numbers: "% only",
};

/** The `words` lines, which every place follows: on All places. */
const ALL_PLACES = { tab: "layout" } as const;
const unit = (word: string) => (value: FieldValue) => `${value} ${word}`;
const percentLeft = unit("% left");

const MINUTE_MS = 60_000;
/** A reset 2h 14m away and one 5d 3h 20m away, as each reset style writes them. */
const RESET_EXAMPLES_MS = [134 * MINUTE_MS, 7_400 * MINUTE_MS];
const named = (names: Record<string, string>) => (value: FieldValue) =>
  names[String(value)] ?? String(value);
const usd = (unset: string) => (value: FieldValue) =>
  typeof value === "number" ? `$${value} a month` : unset;
const CURSOR = { provider: "cursor" } as const;
/** A Cursor plan with the API use it includes, e.g. "Pro: $20 a month". */
const cursorPlan = (value: FieldValue) => {
  const plan = value as CursorQuotaPlan;
  const includedUsd = getEffectiveCursorIncludedApiUsd({ plan });
  return includedUsd === undefined
    ? "not set"
    : `${getCursorPlanDisplayName(plan)}: $${includedUsd} a month`;
};
const SHOW = {
  onOff: onOff("off", "on"),
  tokensLine: onOff("hidden", "shown"),
  detail: (value) => STATUS_DETAILS[value as StatusDetail],
  resetCredits: named({
    off: "off",
    count: "3",
    compact: "3 · 01-15",
    expiry: "3 · 2027-01-15",
    countdown: "3 · 25d",
    detailed: "3 · 01-15 08:00",
  }),
  width: (value) => (value ? `up to ${value} columns` : "all the free space"),
  scroll: (value) => (value ? `every ${value} s` : "off"),
  bar: (value) => (value === "none" ? "no bars" : String(value)),
  barWidth: (value) => (value === "fill" ? "fill the free space" : `${value} columns`),
  indent: (value) => (value === 1 ? "1 space" : `${value} spaces`),
  gap: (value) => (value === 1 ? "1 empty line" : value ? `${value} empty lines` : "nothing"),
  separator: (value) => (String(value).trim() ? `"${String(value).trim()}"` : "spaces"),
  percent: (value) =>
    percentText({ ...DEFAULT_WORDS, percent: value as Words["percent"] }, 58, true),
  reset: (value) =>
    value === "percent"
      ? `62% · ${largestUnit(RESET_EXAMPLES_MS[1] as number)}`
      : RESET_EXAMPLES_MS.map((ms) => formatDuration(ms, value as DurationStyle, 1)).join(" · "),
  decimals: (value) =>
    `${value} (${formatDuration(RESET_EXAMPLES_MS[0] as number, "decimal", Number(value))})`,
  days: (value) => (value === 1 ? "every day" : `every ${value} days`),
  day: (value) => (typeof value === "number" ? `day ${value}` : "calendar month"),
  rows: named({ summary: "main rows only", detailed: "all rows" }),
  rowNames: named({ short: "5h, 7d, 30d", full: "Weekly, Daily, …" }),
  models: named({ false: "all", true: "current model's only" }),
  tokens: named({ current: "this session", tree: "with subagents" }),
  limitHit: named({ false: "retry like normal", true: "wait for the reset" }),
  levelBy: named({ left: "the share left", pace: "your pace" }),
} satisfies Record<string, Show>;
// "Getting low" stays at or above "almost out", so ‹ › skip the values that would break that.
const warningChoices = (settings: DisplaySettings) =>
  THRESHOLDS.filter((value) => value >= settings.colors.lowBelow);
const lowChoices = (settings: DisplaySettings) =>
  THRESHOLDS.filter((value) => value <= settings.colors.warningBelow);

/** Every plain setting, in the order its tab shows it. */
export const FIELDS: readonly Field[] = [
  field("sidebar.sessionTokens", "Session tokens line", SHOW.tokensLine, {
    group: "What it shows",
  }),
  field("sidebar.showPlan", "Show subscription plan", SHOW.onOff, {
    group: "What it shows",
  }),
  field("sidebar.resetCredits", "OpenAI resets", SHOW.resetCredits, {
    note: "requires Providers → OpenAI → Rate limit resets",
  }),
  runsOutField("sidebar", "under the row"),
  runsOutField("collapsed", "under the provider", { group: "What it shows" }),
  field("statusLine.withSidebar", "Next to the sidebar", onOff("hide the line", "show it too"), {
    group: "When it shows",
  }),
  field("statusLine.home", "At the bottom of Home", SHOW.onOff, {
    note: "even when the message-box line is off",
  }),
  field("statusLine.position", "Position", (value) =>
    value === "above" ? "Above input" : "Below input",
  ),
  field("statusLine.detail", "Show", SHOW.detail, { group: "What it shows" }),
  field("statusLine.showPlan", "Show subscription plan", SHOW.onOff, {
    group: "What it shows",
  }),
  field("statusLine.resetCredits", "OpenAI resets", SHOW.resetCredits, {
    note: "requires Providers → OpenAI → Rate limit resets",
  }),
  runsOutField("statusLine", "after the provider"),
  field("statusLine.width", "Width", SHOW.width, {
    group: "Width and scrolling",
    values: [0, 40, 60, 80],
  }),
  field("statusLine.autoScrollSeconds", "Scroll by itself", SHOW.scroll, { values: [0, 5, 10] }),
  field("toast.seconds", "Stays on screen", unit("s"), { values: [5, 9, 15, 30] }),
  field("colors.levelBy", "Bar colors follow", SHOW.levelBy, {
    note: "pace compares against steady use; falls back to quota left without reset or in first 10%",
  }),
  field("colors.warningBelow", "'Getting low' below", percentLeft, {
    values: THRESHOLDS,
    choices: warningChoices,
  }),
  field("colors.lowBelow", "'Almost out' below", percentLeft, {
    values: THRESHOLDS,
    choices: lowChoices,
  }),
  field("layout.evenUse", "Even-use mark", SHOW.onOff, {
    note: "┃ marks steady pace, Limits tab included",
  }),
  field("words.reset", "Reset times", SHOW.reset, {
    ...ALL_PLACES,
    note: "Limits tab always shows exact times",
  }),
  field("words.rowNames", "Row names", SHOW.rowNames, {
    ...ALL_PLACES,
    note: "Limits shows full names",
  }),
  field("words.detail", "Extra rows", SHOW.rows, { ...ALL_PLACES, group: "What shows" }),
  field("words.onlyCurrentModel", "Providers shown", SHOW.models, ALL_PLACES),
  field("words.customProviderPrefix", "Custom providers prefix", SHOW.onOff, {
    ...ALL_PLACES,
    note: "kept on name clashes or partial errors",
  }),
  field("words.sessionTokens", "Session tokens count", SHOW.tokens, ALL_PLACES),
  field("providers.cursor.plan", "Plan", cursorPlan, {
    ...CURSOR,
    note: "included API budget as %",
  }),
  field("providers.cursor.includedApiUsd", "Included API budget", usd("from the plan"), {
    ...CURSOR,
    note: "blank uses plan budget",
    placeholder: "a dollar amount",
  }),
  field("providers.cursor.billingCycleStartDay", "Billing day", SHOW.day, {
    ...CURSOR,
    note: "blank uses calendar month",
    placeholder: "a day 1-28",
  }),
  field("providers.opencode.monthlyLimitUsd", "Monthly budget", usd("from the Console"), {
    provider: "opencode",
    note: "blank uses Console budget",
    placeholder: "a dollar amount",
  }),
  field("providers.openai.codexCliSource", "Use Codex CLI credentials", SHOW.onOff, {
    provider: "openai",
    note: "uses Codex CLI login for ChatGPT; multiple OpenAI logins require an account match",
  }),
  field("providers.openai.resetCredits", "Show available resets", SHOW.onOff, {
    provider: "openai",
    note: "shows manual resets and checks expiration dates when resets remain",
  }),
  field("providers.checking.waitForQuotaReset", "A model hits its limit", SHOW.limitHit, {
    note: "wait until 1 min after reset, max 5h",
  }),
  field(
    "providers.pricing.source",
    "Prices from",
    named({ auto: "newest list", bundled: "built-in list only", runtime: "downloaded list only" }),
    { group: "Token prices" },
  ),
  field("providers.pricing.autoRefreshDays", "Download new prices", SHOW.days, {
    values: [1, 7, 30],
  }),
  field("providers.pricing.refreshConnectedProviders", "Connected provider prices", SHOW.onOff, {
    note: "matches locally via models.dev; needs newest or downloaded prices",
  }),
];

/** A typed number the server takes for the field ("$" allowed); null for nothing typed. */
export function typedNumber(field: Field, text: string): FieldValue {
  const trimmed = text.trim().replace(/^\$/u, "");
  if (!trimmed) return null;
  const value = Number(trimmed);
  return checkSetting(field.path, value).issues.length === 0 ? value : undefined;
}

/** Desktop's own settings in the TUI's surface groups: no TUI tab shows or resets them. */
const DESKTOP_KEYS: ReadonlySet<string> = new Set(["statusLine.composerPill"]);

/**
 * The settings a tab's reset puts back to their defaults: its lines. A surface tab resets every
 * setting of its surface, its order, hidden rows, switch and preferred windows too. Desktop's own settings stay.
 */
export function resetKeys(tab: SettingsTab): string[] {
  return isSurfaceTab(tab)
    ? keysUnder(tab)
        .map((key) => `${tab}.${key}`)
        .filter((key) => !DESKTOP_KEYS.has(key))
    : FIELDS.filter((field) => field.tab === tab).map((field) => field.path);
}

/** Settings received through the RPC, with this window's draft on top. */
export type DisplayStore = ReturnType<typeof createFileDisplay>;

export function createFileDisplay(server: import("./server-settings.js").ServerSettings) {
  const shown = () => {
    const settings = defaultSettings();
    for (const key of Object.keys(SETTINGS_SCHEMA)) {
      if (key !== "version") {
        const value = server.value(key);
        if (value !== undefined) setPath(settings, key, value);
      }
    }
    return settings;
  };
  return {
    server,
    shown,
    edit(change: (settings: DisplaySettings) => DisplaySettings): void {
      for (const diff of diffSettings(shown(), change(shown()))) server.set(diff.key, diff.after);
    },
  };
}
