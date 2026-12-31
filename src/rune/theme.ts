import { surfaceColor } from "../gui/surfaces-model.js";
import type { SurfaceSettings } from "../settings/display.js";
import type { Segment } from "../view/text.js";
import type { RuneBox, RuneNode, RuneUI } from "./host-types.js";

export const ui: RuneUI = require("@opencode/ui");

// Quota panel design, :root and .settings. Resolve once per theme, never
// borrow the application's accent colour for a binary setting.
function palette(dark: boolean) {
  const pair = (light: string, night: string) => ui.hex(dark ? night : light);
  return {
    ring: pair("#41698c", "#a2bed8"),
    paper: pair("#ffffff", "#232323"),
    menu: pair("#ffffff", "#303030"),
    ink: pair("#1f1f1f", "#efefef"),
    group: pair("#f5f5f5", "#2e2e2e"),
    dim: pair("#656565", "#b2b2b2"),
    hover: pair("#ededed", "#373737"),
    on: pair("#e9e9e9", "#404040"),
    edge: pair("#00000012", "#ffffff16"),
    fieldBorder: pair("#0000001c", "#ffffff21"),
    current: pair("#e6e6e6", "#404040"),
    currentDim: pair("#595959", "#c6c6c6"),
    badge: pair("#cfcfcf", "#585858"),
    badgeText: pair("#343434", "#f2f2f2"),
    hitRate: pair("#494949", "#dbdbdb"),
    hitBackground: pair("#0000000d", "#ffffff12"),
    warn: ui.hex("#c28c63"),
    soft: pair("#fcfcfc", "#272727"),
    hint: pair("#666666", "#999999"),
    track: pair("#444444", "#cdcdcd"),
    off: pair("#dedede", "#484848"),
    thumb: pair("#797979", "#ababab"),
    stroke: pair("#000000", "#ffffff"),
  };
}
type Palette = ReturnType<typeof palette>;
let night: Palette | undefined;
let day: Palette | undefined;
export function panelColors(dark: boolean) {
  if (dark) {
    night ??= palette(true);
    return night;
  }
  day ??= palette(false);
  return day;
}

// Only frames support keyboard groups. A plain row or column still works
// with a pointer on hosts without frame support.
export function choiceGroup(
  direction: "row" | "col",
  props: RuneBox,
  children: RuneNode[],
  select?: (last: boolean) => void,
) {
  if (!ui.frame) return ui[direction](props, children);
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (props.key === "metrics") keys.push("ArrowUp", "ArrowDown");
  return ui.frame(
    {
      ...props,
      direction,
      focusGroup: true,
      keys: select ? keys : undefined,
      onKey: select
        ? ({ keyName }) => {
            if (keyName && keys.includes(keyName))
              select(["ArrowRight", "ArrowDown", "End"].includes(keyName));
          }
        : undefined,
    },
    children,
  );
}

// Match the article's container queries using the dialog width, before padding.
export function panelMetrics(width: number) {
  const narrow = width <= 440;
  const small = width <= 360;
  const compact = width <= 327;
  const pad = small ? 11 : narrow ? 13 : 16;
  return {
    narrow,
    small,
    compact,
    pad,
    inset: small ? 10 : narrow ? 11 : 13,
    content: width - pad * 2,
    filters: pad - (small ? 4 : 6),
    gap: compact ? 5 : small ? 7 : narrow ? 8 : 12,
    details: pad - (narrow ? 4 : 8),
  };
}

const tokens: Record<string, string> = {
  text: "text-strong",
  muted: "text-weak",
  accent: "text-interactive",
  green: "status-success",
  yellow: "status-warning",
  red: "status-danger-strong",
  blue: "status-info",
};

export function ink(
  settings: SurfaceSettings,
  role: Segment["role"],
  row?: Pick<Segment, "percent" | "paceLevel">,
) {
  const color = surfaceColor(settings, role, row?.percent, row?.paceLevel);
  return color.startsWith("#") ? ui.hex(color) : tokens[color];
}

export const body = { size: 12, lineHeight: 17.4, tabular: true } as const;

export const interactive = {
  role: "button",
  focusable: true,
  cursor: "pointer",
  hover: "surface-hover",
  hoverTransition: 0.095,
  press: "surface-2",
} as const;
export const reveal = {
  layout: true,
  enter: "fade slide-down spring:0.175",
  exit: "fade slide-up spring:0.135",
} as const;

export function chevron(open: boolean, dark?: boolean, width = 14) {
  const colors = dark === undefined ? undefined : panelColors(dark);
  return ui.box({ key: "chevron", w: width, h: 14, center: true }, [
    ui.icon(open ? "quota-up" : "quota-down", {
      size: 14,
      color: colors?.dim ?? "text-weak",
      hoverGroupColor: colors?.ink,
    }),
  ]);
}
