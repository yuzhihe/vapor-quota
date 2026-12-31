/**
 * What the GUI's always-on surfaces show, from the quota snapshot and its settings
 * (`surface-settings.ts`). Pure. Every surface picks its providers and rows as its TUI
 * counterpart does, with the same helpers: `visibleGroups` for what a surface hides, its orders
 * and labels, `pickRow` and `windowFor` for the one row a provider shows, and `rowFacts`
 * for each row's words.
 *
 * - The composer pill is the status line's "one provider" detail, for the provider that serves
 *   the session's current model, with its pace.
 *
 * Colors follow the TUI's color settings: a role's named color is a CSS variable of the app's
 * theme (`style.ts`), a "#rrggbb" stays fixed, and "bar" takes the row's level color.
 */
import type { QuotaSnapshot, Words } from "../core/types.js";
import { ROLE_THEME, type SurfaceSettings } from "../settings/display.js";
import { barLevel, type Level, shownEvenLeft, shownPercent } from "../view/format.js";
import {
  errorWords,
  type Place,
  type RowFacts,
  retainedStatusBalance,
  rowFacts,
} from "../view/row-facts.js";
import {
  compactName,
  isCurrentGroup,
  type Group,
  pickRow,
  statusGroups,
  visibleGroups,
  windowFor,
} from "../view/select.js";
import type { ColorRole } from "../view/text.js";

export type SurfaceRow = RowFacts & {
  /** The bar's level; undefined for a row without a percent. */
  level?: Level;
};

/** One provider account on a surface. */
export type SurfaceGroup = {
  id: string;
  providerId: string;
  /** The provider's name ("Claude"). */
  name: string;
  /**
   * The name the one-row surfaces show: with its account ("Claude (work)") only when the surface
   * shows several accounts of the provider, as on the status line.
   */
  title: string;
  account?: string;
  /** Why its last check failed. */
  error?: string;
  /** Never checked yet. */
  unchecked: boolean;
  rows: SurfaceRow[];
};

/** What a surface's rows take from the settings: their colors, the bar shape, and the words. */
export type RowSettings = Pick<SurfaceSettings, "colors" | "layout" | "words">;

/**
 * Where a row's bar fills to and where its even-use mark sits, in percent of the bar's width:
 * the share the words show, as `barSegments` draws the TUI's bars. With `words.percent` "used"
 * both read from the left by the share used; the mark is undefined when the row has none.
 */
export function barPositions(
  words: Words,
  row: Pick<RowFacts, "percent" | "evenLeft">,
): { fill: number; even?: number } {
  const fill = shownPercent(words, row.percent ?? 0);
  if (row.evenLeft === undefined) return { fill };
  return { fill, even: shownEvenLeft(words, row.evenLeft) };
}

/** A group with the one row a provider shows on the one-row surfaces. */
export type PickedGroup = Omit<SurfaceGroup, "rows"> & {
  row?: SurfaceRow;
  valueSeparator?: string;
};

/** How the always-on surfaces show rows, as `view/text.ts` shows them in the TUI. */
function alwaysOnPlace(
  settings: Pick<SurfaceSettings, "words" | "layout">,
  nowMs: number,
  percent: Place["percent"],
  pace: Place["pace"],
): Place {
  return {
    words: settings.words,
    nowMs,
    names: "words",
    percent,
    codexCredits: "compact",
    evenUse: settings.layout.evenUse,
    pace,
  };
}

function surfaceRow(settings: Pick<SurfaceSettings, "colors">, facts: RowFacts): SurfaceRow {
  if (facts.percent === undefined) return facts;
  return { ...facts, level: barLevel(settings.colors, facts.percent, facts.paceLevel) };
}

function surfaceGroup(groups: Group[], group: Group, nowMs: number): Omit<SurfaceGroup, "rows"> {
  const error = errorWords(group, nowMs);
  const accounts = new Set(
    groups.filter((other) => other.providerId === group.providerId).map((other) => other.account),
  ).size;
  return {
    id: group.id,
    providerId: group.providerId,
    name: group.name,
    title: accounts > 1 ? group.title : compactName(group),
    ...(group.account === undefined ? {} : { account: group.account }),
    ...(error === undefined ? {} : { error }),
    unchecked: group.unchecked,
  };
}

export function pickedGroups(
  snapshot: QuotaSnapshot,
  settings: SurfaceSettings,
  nowMs: number,
  place: Partial<Pick<Place, "percent" | "pace">> = {},
): PickedGroup[] {
  const pace = "pace" in place ? place.pace : settings.statusLine.runsOut ? "runsOut" : undefined;
  const rowPlace = alwaysOnPlace(settings, nowMs, place.percent ?? "usedWord", pace);
  // A cached inactive login must not supply the composer pill after a switch.
  const active = {
    ...snapshot,
    providers: snapshot.providers.map((provider) =>
      provider.tracksActiveLogin
        ? { ...provider, rows: provider.rows.filter((row) => row.activeLogin === true) }
        : provider,
    ),
  };
  const shown = visibleGroups(active, settings, "statusLine", settings.words, {
    format: settings.statusLine.resetCredits,
    separator: settings.layout.separator,
    nowMs,
  });
  const groups = statusGroups(shown, settings.statusLine.window);
  return groups.map((group) => {
    const picked = pickRow(group, windowFor(settings.statusLine.window, group));
    const base = surfaceGroup(shown, group, nowMs);
    if (!picked) return base;
    const row = surfaceRow(settings, rowFacts(picked, group, rowPlace));

    // The strip reads row.value directly, while the composer uses pickedText.
    const credits = group.rows.find((item) => item.row.id === "openai.reset_credits");
    if (!credits?.row.amount) return { ...base, row };
    const value = `${credits.label} ${credits.row.text}`;
    if (picked === credits) {
      return { ...base, row: { ...row, value }, valueSeparator: settings.layout.separator };
    }
    if (row.percent !== undefined) row.value += settings.layout.separator + value;
    return { ...base, row };
  });
}

/**
 * The provider of the session's current model as the composer pill shows it: the first such
 * provider the status line shows, with the row its window setting picks, its percent with its
 * word, and every pace word.
 * Undefined when the snapshot doesn't say which providers serve the model, or none of them shows.
 */
export function currentModelPick(
  snapshot: QuotaSnapshot,
  settings: SurfaceSettings,
  nowMs: number,
): PickedGroup | undefined {
  const current = snapshot.currentModelProviderIds;
  if (!current || current.length === 0) return undefined;
  const place = { percent: "words", pace: "all" } as const;
  return pickedGroups(snapshot, settings, nowMs, place).find((group) =>
    isCurrentGroup(snapshot, group),
  );
}

/**
 * "Claude 30%": a one-row surface's text for a group, with its row's name when `withName`, then
 * its error or `unchecked` when it has no percent, then its pace words in parentheses.
 */
export function pickedText(group: PickedGroup, unchecked: string, withName = false): string {
  const { row } = group;
  const name = withName && row?.percent !== undefined ? `${group.title} ${row.name}` : group.title;
  if (!row || row.percent === undefined) {
    const state =
      retainedStatusBalance(row, group.error) ??
      group.error ??
      (group.unchecked ? unchecked : row?.value);
    const separator = group.error || group.unchecked ? " " : (group.valueSeparator ?? " ");
    return state ? name + separator + state : name;
  }
  const pace = row.pace ? ` (${row.pace.words})` : "";
  return `${name} ${row.value}${pace}`;
}

/** The pill above the message box shows: the status line is on and `statusLine.composerPill` is. */
export function composerPillShows(settings: SurfaceSettings): boolean {
  return settings.statusLine.show && settings.statusLine.composerPill;
}

/** The composer pill's tone for a row's level. */
export function levelTone(level: Level | undefined): "success" | "warning" | "danger" | undefined {
  if (level === "good") return "success";
  if (level === "warning") return "warning";
  return level === "low" ? "danger" : undefined;
}

/** A group's tone: "danger" when its check failed, else its row's level. */
export function groupTone(group: PickedGroup): "success" | "warning" | "danger" | undefined {
  return group.error !== undefined ? "danger" : levelTone(group.row?.level);
}

const HEX = /^#[0-9a-f]{6}$/iu;

/** Resolve fixed colors and bar aliases before the host maps a name to its theme. */
export function surfaceColor(
  settings: Pick<SurfaceSettings, "colors">,
  role: ColorRole | "bar",
  percent = 100,
  paceLevel?: Level,
): string {
  const choice = role === "bar" ? "bar" : (settings.colors[role] ?? ROLE_THEME[role]);
  if (choice === "bar") {
    const level = barLevel(settings.colors, percent, paceLevel);
    const fixed = settings.colors[level];
    return !fixed || fixed === "bar" || (fixed.startsWith("#") && !HEX.test(fixed))
      ? ROLE_THEME[level]
      : fixed;
  }
  return choice.startsWith("#") && !HEX.test(choice) ? "text" : choice;
}

function css(color: string): string {
  return color.startsWith("#") ? color : `var(--oq-n-${color})`;
}

/** The bar color for a percent left, by the row's pace when the bar colors follow pace. */
export function levelCss(
  settings: Pick<SurfaceSettings, "colors">,
  percent: number,
  paceLevel?: Level,
): string {
  return css(surfaceColor(settings, "bar", percent, paceLevel));
}

/** A role's color. A role set to "bar" takes the level color of the row's percent. */
export function roleCss(
  settings: Pick<SurfaceSettings, "colors">,
  role: ColorRole,
  percent = 100,
  paceLevel?: Level,
): string {
  return css(surfaceColor(settings, role, percent, paceLevel));
}
