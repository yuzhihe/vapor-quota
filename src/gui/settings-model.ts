import { PROVIDERS_KEY } from "../client/settings-draft.js";
/**
 * The Settings page apart from how it is drawn: which settings each section lists (the UI map),
 * the control each setting gets from its rule in the server's schema (`settingsSchema` over the
 * quota RPC), and the settings a section's Reset puts back. The rules decide every
 * key, kind, range and default; this map only groups and labels them. Pure.
 */
import type { QuotaRpcSettingsOutput } from "../rpc.js";
import type { SettingRule, SurfaceSettings } from "../settings/display.js";
import { searchSettings, type SearchableSetting } from "../settings/search.js";
import type { Surface } from "../view/select.js";
import { en } from "./i18n.js";

export type SectionId =
  | "places"
  | "statusLine"
  | "toast"
  | "colors"
  | "layout"
  | "words"
  | "providers"
  | "checking"
  | "plugin"
  | "file"
  | "opencode";

export type Section = {
  id: SectionId;
  /** The settings it lists as rows, top to bottom. */
  keys: readonly string[];
  /** The surface whose providers and rows the section's tree shows, hides, orders. */
  editor?: Extract<Surface, "statusLine" | "toast">;
  /** Its switches save at once, apart from the draft. */
  instant?: true;
};

/** The provider settings the Providers section nests under each provider's switch. */
export const PROVIDER_KEYS: Readonly<Record<string, readonly string[]>> = {
  cursor: [
    "providers.cursor.plan",
    "providers.cursor.includedApiUsd",
    "providers.cursor.billingCycleStartDay",
  ],
  opencode: ["providers.opencode.monthlyLimitUsd"],
  openai: ["providers.openai.codexCliSource", "providers.openai.resetCredits"],
};

/** Every section, in page order. */
export const SECTIONS: readonly Section[] = [
  { id: "places", keys: ["statusLine.show", "toast.show"] },
  {
    id: "statusLine",
    keys: ["statusLine.composerPill"],
    editor: "statusLine",
  },
  {
    id: "toast",
    keys: ["toast.seconds"],
    editor: "toast",
  },
  {
    id: "colors",
    keys: ["colors.levelBy", "colors.warningBelow", "colors.lowBelow"],
  },
  {
    id: "layout",
    keys: ["layout.evenUse", "layout.mistChart"],
  },
  {
    id: "words",
    keys: [
      "words.reset",
      "words.rowNames",
      "words.detail",
      "words.onlyCurrentModel",
      "words.customProviderPrefix",
      "words.sessionTokens",
    ],
  },
  { id: "providers", keys: [PROVIDERS_KEY, ...Object.values(PROVIDER_KEYS).flat()] },
  {
    id: "checking",
    keys: [
      "providers.checking.waitForQuotaReset",
      "providers.pricing.source",
      "providers.pricing.autoRefreshDays",
      "providers.pricing.refreshConnectedProviders",
    ],
  },
  {
    id: "plugin",
    keys: ["system.exportFile", "system.telemetry"],
    instant: true,
  },
  { id: "file", keys: [] },
  { id: "opencode", keys: [] },
];

/** A choice's words: an i18n key, with its values. */
export type Words = { key: string; params?: Record<string, string | number> };
export type Option = { value: unknown; words: Words };

export type Control =
  | { kind: "switch" }
  | { kind: "select"; options: Option[] }
  /** A typed number within the rule's bounds; `word` ("fill") is taken instead of one. */
  | {
      kind: "number";
      integer: boolean;
      min?: number;
      above?: number;
      max?: number;
      nullable: boolean;
      word?: string;
    }
  | { kind: "text"; maxLength: number }
  /** Shown by the section itself (the providers' switches, the trees) or only in the file. */
  | { kind: "none" };

function optionWords(key: string, value: unknown): Words {
  return { key: `option.${key}.${String(value)}` };
}

/** The control `key` gets from its rule. */
export function controlFor(key: string, rule: SettingRule): Control {
  switch (rule.kind) {
    case "boolean":
      return { kind: "switch" };
    case "choice":
      return {
        kind: "select",
        options: rule.values.map((value) => ({ value, words: optionWords(key, value) })),
      };
    case "number": {
      return {
        kind: "number",
        integer: rule.integer,
        ...(rule.min !== undefined ? { min: rule.min } : {}),
        ...(rule.above !== undefined ? { above: rule.above } : {}),
        ...(rule.max !== undefined ? { max: rule.max } : {}),
        nullable: rule.nullable === true,
        ...(rule.word !== undefined ? { word: rule.word } : {}),
      };
    }
    case "separator":
      return { kind: "text", maxLength: rule.maxLength };
    default:
      return { kind: "none" };
  }
}

/** The value a typed number stands for: null for nothing typed when allowed, else undefined. */
export function typedNumber(
  control: Extract<Control, { kind: "number" }>,
  text: string,
): number | null | undefined {
  const trimmed = text.trim().replace(/^\$/u, "");
  if (!trimmed) return control.nullable ? null : undefined;
  const value = Number(trimmed);
  const valid =
    Number.isFinite(value) &&
    (!control.integer || Number.isInteger(value)) &&
    (control.min === undefined || value >= control.min) &&
    (control.above === undefined || value > control.above) &&
    (control.max === undefined || value <= control.max);
  return valid ? value : undefined;
}

/** A number control's range in words, from the rule: "1–120", "above 0", "at least 1". */
export function rangeWords(control: Extract<Control, { kind: "number" }>): Words | undefined {
  if (control.min !== undefined && control.max !== undefined) {
    return { key: "settings.range.between", params: { min: control.min, max: control.max } };
  }
  if (control.above !== undefined) {
    return { key: "settings.range.above", params: { min: control.above } };
  }
  if (control.min !== undefined)
    return { key: "settings.range.atLeast", params: { min: control.min } };
  return undefined;
}

export type SectionRow = { key: string; rule: SettingRule };

/**
 * A section's rows: its keys the rules have, so a key an older server lacks is left out. The
 * Providers section lists only its nested provider settings here.
 */
export function sectionRows(
  section: Section,
  rules: Readonly<Record<string, SettingRule>>,
): SectionRow[] {
  return section.keys
    .filter((key) => Object.hasOwn(rules, key) && key !== PROVIDERS_KEY)
    .map((key) => ({ key, rule: rules[key] as SettingRule }));
}

/** The settings each surface's tree edits, from the rules: hidden, order, window. */
export function editorKeys(
  surface: Surface,
  rules: Readonly<Record<string, SettingRule>>,
): string[] {
  const tree = new Set(["strings", "rowOrder", "window"]);
  return Object.entries(rules)
    .filter(([key, rule]) => key.startsWith(`${surface}.`) && tree.has(rule.kind))
    .map(([key]) => key);
}

/**
 * The settings a section's Reset puts back to their defaults: its rows, and its tree's settings
 * but the row names, as the TUI's Reset does.
 */
export function resetKeys(
  section: Section,
  rules: Readonly<Record<string, SettingRule>>,
): string[] {
  const own = section.keys.filter((key) => Object.hasOwn(rules, key));
  const tree = section.editor ? editorKeys(section.editor, rules) : [];
  return [...own, ...tree];
}

/** The settings only settings.jsonc sets, from the rules: the file-only ones and `version`. */
export function fileOnlyKeys(rules: Readonly<Record<string, SettingRule>>): string[] {
  return Object.entries(rules)
    .filter(([key, rule]) => rule.fileOnly === true || key === "version")
    .map(([key]) => key);
}

/**
 * The surface settings `after` changes from `before`, among `keys`, as [key, new value]: what a
 * tree edit (show or hide, order, name, window) sets in the draft.
 */
export function changedSettings(
  before: SurfaceSettings,
  after: SurfaceSettings,
  keys: readonly string[],
): Array<[string, unknown]> {
  const at = (settings: SurfaceSettings, key: string) => {
    let value: unknown = settings;
    for (const part of key.split(".")) {
      value =
        typeof value === "object" && value !== null
          ? (value as Record<string, unknown>)[part]
          : undefined;
    }
    return value;
  };
  return keys
    .filter((key) => JSON.stringify(at(before, key)) !== JSON.stringify(at(after, key)))
    .map((key) => [key, at(after, key)]);
}

type DesktopSetting = SearchableSetting & { group: Section; parent?: string };
type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Search the same translated words and rule choices the page displays. IDs follow data-action. */
export function desktopSettingsIndex(
  rules: Readonly<Record<string, SettingRule>>,
  saved: Pick<QuotaRpcSettingsOutput, "providers" | "custom">,
  t: Translate,
): DesktopSetting[] {
  const items: DesktopSetting[] = [];
  for (const group of SECTIONS) {
    const section = `section.${group.id}`;
    const alias = `${section}.tui`;
    const add = (item: SearchableSetting & { parent?: string }) => {
      items.push({
        ...item,
        group,
        section: t(section),
        keywords: [...(item.keywords ?? []), ...(Object.hasOwn(en, alias) ? [t(alias)] : [])],
      });
    };
    const setting = (key: string, rule: SettingRule, provider?: { id: string; label: string }) => {
      const control = controlFor(key, rule);
      const keywords: string[] = [];
      if (control.kind === "select") {
        for (const { value, words } of control.options) {
          keywords.push(Object.hasOwn(en, words.key) ? t(words.key, words.params) : String(value));
        }
      }
      if (control.kind === "number" && control.word)
        keywords.push(control.word, t("settings.fixed"));
      if (provider) keywords.push(provider.label, provider.id);
      const name = `setting.${key}`;
      const description = `${name}.description`;
      add({
        id: key,
        key,
        title: Object.hasOwn(en, name) ? t(name) : key,
        description: Object.hasOwn(en, description) ? t(description) : undefined,
        keywords,
        parent: provider && `provider.${provider.id}`,
      });
    };

    if (group.id === "providers") {
      for (const provider of saved.providers) {
        add({
          id: `provider.${provider.id}`,
          key: PROVIDERS_KEY,
          title: provider.label,
          keywords: [provider.id],
        });
        for (const key of PROVIDER_KEYS[provider.id] ?? []) {
          if (rules[key]) setting(key, rules[key], provider);
        }
      }
      for (const entry of saved.custom) {
        add({
          id: `custom.${entry.id}`,
          key: "providers.custom",
          title: entry.label,
          keywords: [entry.id],
        });
      }
    } else if (group.id === "file") {
      for (const key of fileOnlyKeys(rules)) setting(key, rules[key]);
    } else if (group.id === "opencode") {
      for (const key of ["opencode.theme"]) {
        add({ id: key, key, title: t(key), description: t(`${key}.description`) });
      }
    } else {
      for (const row of sectionRows(group, rules)) setting(row.key, row.rule);
      if (group.editor) {
        const names = group.editor === "toast";
        add({
          id: `editor.${group.editor}`,
          title: t(names ? "editor.summaryNames" : "editor.summaryWindow"),
          keywords: editorKeys(group.editor, rules),
        });
      }
    }
  }
  return items;
}

/** Group by the first (highest ranked) hit. Parent switches give context without inflating the count. */
export function desktopMatches(index: readonly DesktopSetting[], query: string) {
  const hits = searchSettings(index, query);
  const ids = new Set<string>();
  const sections = new Set<Section>();
  for (const hit of hits) {
    sections.add(hit.group);
    ids.add(hit.id);
    if (hit.parent) ids.add(hit.parent);
  }
  return { sections: [...sections], ids, count: hits.length };
}
