import type { UsageHour, UsageReport } from "../core/usage.js";
import { t } from "../gui/i18n.js";
import {
  detailRows,
  chartMax,
  usageView,
  type ChartData,
  type DetailGroup,
  type DetailRow,
  type UsageMode,
} from "../gui/usage-model.js";
import { formatCount, formatShare } from "../view/format.js";
import { emptyState, picker } from "./controls.js";
import type { RuneColor, RuneNode, RuneServices, RuneView } from "./host-types.js";
import {
  body,
  chevron,
  choiceGroup,
  interactive,
  panelColors,
  panelMetrics,
  reveal,
  ui,
} from "./theme.js";

export type Detail = { group: DetailGroup; expanded?: string | null; limit?: number };
export type Timeline = {
  /** Distance in points from the newest edge, independent of the tick interval. */
  offset: number;
  hovered?: string;
  drag?: { start: number; offset: number; moved?: boolean };
  destination?: number;
  stop(): void;
  pan(target: number): void;
  update(): void;
};
type ReportProps = {
  view: RuneView;
  revision: string;
  fine: boolean;
  reducedMotion: boolean;
  menus: RuneServices["Menu"];
  dark: boolean;
  mist: boolean;
  report: UsageReport;
  mode: UsageMode;
  changeMode(mode: UsageMode): void;
  timeline: Timeline;
  provider?: string;
  width: number;
  empty: string;
  recover?: () => void;
  detail: Detail;
  show(detail: Detail): void;
};
const mistPalette = {
  dark: ["#9eb3ca", "#728e88", "#ceb89d", "#a698b9", "#ba8d94", "#8393a2"],
  light: ["#526e8e", "#87a69e", "#a17d53", "#88729e", "#a46875", "#788999"],
};
// Keep the desktop chart, tooltip, totals and breakdown on the same scale.
function formatTokens(count: number): string {
  if (count < 1_000) return String(count);
  // Promote 999.95K and 999.95M before rounding the displayed tenth.
  const unit = count >= 999_950_000 ? 1e9 : count >= 999_950 ? 1e6 : 1e3;
  const tenths = Math.round(count / (unit / 10));
  return (tenths / 10).toFixed(1) + (unit === 1e9 ? "B" : unit === 1e6 ? "M" : "K");
}
function tickLabel(value: number, mode: UsageMode) {
  return mode === "cost" ? chartCost(value) : formatTokens(value);
}

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
function dateLabel(date: string) {
  return months[Number(date.slice(5, 7)) - 1] + " " + Number(date.slice(8));
}

export function periodLabel(first: string, last: string) {
  if (first === last) return dateLabel(first);
  if (first.slice(0, 4) !== last.slice(0, 4))
    return `${dateLabel(first)}, ${first.slice(0, 4)} – ${dateLabel(last)}, ${last.slice(0, 4)}`;
  return `${dateLabel(first)}–${first.slice(0, 7) === last.slice(0, 7) ? Number(last.slice(8)) : dateLabel(last)}`;
}

function chartCost(value: number) {
  return value > 0 && value < 0.01 ? "<$0.01" : "$" + value.toFixed(2);
}

function chartScale(max: number) {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10])
    if (step * power >= max) return step * power;
  return power * 10;
}

function estimate(amount: string, tokens: number, unpriced: number) {
  if (!unpriced) return amount;
  if (unpriced >= tokens) return "—";
  return t("usage.partialEstimate", { amount });
}

function hourAxis(hours: UsageHour[], step: number, dark: boolean, scroll: number, plot: number) {
  const width = step * hours.length;
  const colors = panelColors(dark);
  // Anchor the cadence to midnight, not to the moving left edge of Past 24h.
  // Keep a full HH:00 label and breathing room even on the scrollable track.
  const stride = [1, 2, 3, 4, 6, 8, 12].find((n) => step * n >= 64) ?? 12;
  const box = 34;
  const labels: RuneNode[] = [];
  let previous = -Infinity;
  for (let index = 0; index <= hours.length; index++) {
    const last = index === hours.length;
    const clock = last ? hours[index - 1].end : hours[index].start;
    const minutes = Number(clock.slice(3, 5));
    // A legacy server may still return full hours such as 09:32–10:32.
    // The 10:00 tick then belongs inside the bar; never round its tooltip.
    if (minutes && (last || hours[index].end.slice(3, 5) !== clock.slice(3, 5))) continue;
    const hour = (Number(clock.slice(0, 2)) + (minutes ? 1 : 0)) % 24;
    if (hour % stride) continue;
    if (last && clock === hours[index - 1].start) continue;
    const position = (index + (minutes ? 1 - minutes / 60 : 0)) * step;
    const left = Math.min(width - box, Math.max(0, position - box / 2));
    // DST jumps may shorten a gap. Never leave half a timestamp at a clipped edge.
    if (left - previous < box + 10 || left < scroll - 0.01 || left + box > scroll + plot + 0.01)
      continue;
    previous = left;
    const midnight = position > 0 && hour === 0;
    labels.push(
      ui.box({ key: `tick.${index}`, w: box, pin: { left, top: 0 } }, [
        ui.text(`${String(hour).padStart(2, "0")}:00`, {
          size: 11,
          lineHeight: 15.4,
          tabular: true,
          noWrap: true,
          w: box,
          color: midnight ? colors.ink : colors.dim,
          weight: midnight ? "semibold" : undefined,
          textAlign: last ? "end" : position ? "center" : "start",
        }),
      ]),
    );
  }
  return ui.row({ w: width, h: 17 }, labels);
}

// Clip the hover pattern to the filled segment; the empty space is only a tooltip target.
function segment(
  id: string,
  color: string,
  w: number,
  h: number,
  animate: boolean,
  paper?: RuneColor,
) {
  const stripes: RuneNode[] = [];
  if (paper && h >= 1) {
    const length = Math.ceil(Math.min(w, h) * Math.SQRT2) + 2;
    // Anchor strokes to the bottom of the fill, as on the Limits canvas.
    for (let x = 4 - h; x < w; x += 4) {
      const mid = (Math.max(x, 0) + Math.min(x + h, w)) / 2;
      stripes.push(
        ui.box({
          pin: { left: mid - length / 2, top: h - mid + x - 0.5 },
          w: length,
          h: 1,
          rotate: -45,
          fill: paper,
        }),
      );
    }
  }
  return ui.box(
    {
      key: id,
      w,
      h,
      fill: ui.hex(color),
      hoverTransition: animate ? 0.1 : 0,
      clip: true,
      layout: animate,
      cursor: "default",
    },
    stripes.length
      ? [ui.box({ w, h, opacity: 0.53, enter: animate ? "fade spring:0.095" : undefined }, stripes)]
      : [],
  );
}

// Rune gradients space their stops evenly. Sample the template's mask at
// 1/12 intervals, including its 42% knee (32% of the chart showing through).
function fadeStops(dark: boolean) {
  const paper = dark ? "#232323" : "#ffffff";
  return Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const alpha = t < 0.42 ? 1 - (0.32 * t) / 0.42 : (0.68 * (1 - t)) / 0.58;
    return ui.hex(
      paper +
        Math.round(255 * alpha)
          .toString(16)
          .padStart(2, "0"),
    );
  });
}

// Keep the value axis fixed beside the scrolling bars and time labels.
function axisTicks(top: number, mode: UsageMode) {
  return [top, top / 2, 0].map((v) => tickLabel(v, mode));
}

function trend(chart: ChartData, width: number, props: ReportProps, other: ChartData) {
  const { mode, timeline, dark, mist, fine, reducedMotion } = props;
  const { small, narrow } = panelMetrics(props.width);
  const colors = mistPalette[dark ? "dark" : "light"];
  const { series: lines } = chart;
  const top = chartScale(chartMax(chart));
  const theme = panelColors(dark);
  const ticksY = axisTicks(top, mode);
  // Reserve the same ruler for both views so switching units never moves the time axis.
  const labels = ticksY.concat(
    axisTicks(chartScale(chartMax(other)), mode === "cost" ? "tokens" : "cost"),
  );
  const valueGap = small ? 6 : 9;
  const longest = Math.max(...labels.map((s) => s.length));
  const gutter = Math.max(
    small ? 34 : narrow ? 38 : longest >= 6 ? 50 : 42,
    Math.ceil(
      Math.max(
        ...labels.map((text) =>
          [...text].reduce((sum, c) => sum + (c === "." ? 0.3 : c === "M" ? 0.92 : 0.59), 0),
        ),
      ) * (small ? 10.5 : 11),
    ) + valueGap,
  );
  const plot = Math.max(72, width - gutter);
  const { dates, hours } = chart;
  // Preserve a full pointer target per interval, even on narrow panels.
  const limit = ui.frame ? Math.max(0, 18 * dates.length - plot) : 0;
  const offset = Math.min(limit, timeline.offset);
  const scrollLeft = limit - offset;
  const title = hours
    ? t(mode === "cost" ? "usage.hourlyCost" : "usage.hourlyTokens")
    : chart.period === "week"
      ? t(mode === "cost" ? "usage.weeklyCost" : "usage.weeklyTokens")
      : chart.period === "month"
        ? t(mode === "cost" ? "usage.monthlyCost" : "usage.monthlyTokens")
        : t(mode === "cost" ? "usage.dailyCost" : "usage.dailyTokens");
  const height = 132;
  const contentWidth = plot + limit;
  const step = contentWidth / dates.length;
  const describeValue =
    mode === "cost"
      ? chartCost
      : (n: number) => (n >= 1000 ? `${formatTokens(n)} (${formatCount(n)})` : formatTokens(n));
  const denseDays =
    !hours &&
    dates.length <= 7 &&
    step >= 32 &&
    !chart.period &&
    // Two month names can be adjacent when the range begins on the last day.
    (dates[0].slice(0, 7) === dates[1]?.slice(0, 7) || step >= (narrow ? 43 : 39));
  const tickCount = Math.min(dates.length, Math.max(2, Math.floor(contentWidth / 64)));
  const ticks = denseDays
    ? dates.map((_, i) => i)
    : Array.from({ length: tickCount }, (_, i) =>
        Math.round((i * (dates.length - 1)) / Math.max(1, tickCount - 1)),
      );
  let readout: RuneNode | undefined;
  function description(index: number, key: string) {
    const hour = hours?.[index];
    const period = chart.endDates && periodLabel(dates[index], chart.endDates[index]);
    const date = hour
      ? `${dateLabel(hour.date)} ${hour.start}–${hour.end}`
      : period
        ? chart.period === "month"
          ? `${period}, ${dates[index].slice(0, 4)}`
          : period
        : dateLabel(dates[index]);
    const rows: string[] = [];
    let total = 0;
    let tokens = 0;
    let unpriced = 0;
    for (const line of lines) {
      const value = line.values[index] ?? 0;
      const price = line.pricing?.[index];
      const amount = describeValue(value);
      const label = price ? estimate(amount, price.tokens, price.unpricedTokens) : amount;
      rows.push(line.name + " " + label);
      total += value;
      tokens += price?.tokens ?? 0;
      unpriced += price?.unpricedTokens ?? 0;
    }
    const sum = estimate(describeValue(total), tokens, unpriced);
    const label = [date, ...rows, t("usage.total") + " " + sum].join(" · ");
    if (timeline.hovered !== key || timeline.drag) return label;
    // Draw above the stack, outside the clipped time viewport. Keeping this in the
    // dialog tree avoids depending on a second host overlay pass for memoized bars.
    const center = gutter + (index + 0.5) * step - scrollLeft;
    if (center + barWidth / 2 <= gutter || center - barWidth / 2 >= width) return label;
    const exact =
      mode === "tokens"
        ? formatTokens(total)
        : unpriced > 0 && unpriced >= tokens
          ? fine
            ? "Pricing unavailable"
            : "—"
          : chartCost(total);
    const desiredWidth = 31 + date.length * 6.65 + exact.length * 7.55;
    const tipWidth = Math.min(width, Math.ceil(desiredWidth));
    const multiline = desiredWidth > width;
    const left = Math.max(
      Math.min(gutter, width - tipWidth),
      Math.min(width - tipWidth, center - tipWidth / 2),
    );
    const bottom =
      6 + axisHeight + 5 + (total ? height * Math.max(0.01, Math.min(1, total / top)) : 0);
    readout = ui.row(
      {
        key: "tip." + key,
        w: tipWidth,
        maxW: tipWidth,
        justify: "between",
        wrap: multiline,
        gap: fine ? 8 : 9,
        align: "center",
        px: 8,
        py: 5,
        pin: { left, bottom },
        fill: theme.menu,
        outline: theme.edge,
        outlineWidth: 1,
        radius: 4,
        shadow: "floating",
      },
      [
        ui.text(date, {
          color: theme.dim,
          size: 12,
          lineHeight: 17,
          noWrap: !multiline,
          tabular: true,
        }),
        ui.text(exact, {
          ...body,
          size: 12,
          lineHeight: 17,
          color: theme.ink,
          tabular: true,
          weight: "semibold",
          noWrap: !multiline,
        }),
      ],
    );
    return label;
  }
  // Preserve a wide hover target without turning the first hour of today into a solid panel.
  const axisHeight = hours ? 17 : small ? 15.4 : 16.8;
  const barWidth = Math.min(23, step * 0.8, Math.max(10, step * (fine || limit ? 0.55 : 0.49)));
  const keyAt = (i: number) => (hours ? "hour." + hours[i].startMs : "day." + dates[i]);
  const bars = dates.map((_, index) => {
    const key = keyAt(index);
    const label = description(index, key);
    function hover(entered: boolean) {
      if (
        timeline.drag ||
        timeline.destination !== undefined ||
        (!entered && timeline.hovered !== key)
      )
        return;
      const next = entered ? key : undefined;
      if (timeline.hovered === next) return;
      timeline.hovered = next;
      timeline.update();
    }
    const slices: RuneNode[] = [];
    const total = lines.reduce((sum, line) => sum + (line.values[index] ?? 0), 0);
    const stackHeight = total ? Math.max(height / 100, (total * height) / top) : 0;
    const highlighted = timeline.hovered === key && !timeline.drag;
    // One continuous fill prevents seams between providers and keeps the
    // texture aligned all the way down a highlighted column.
    if ((!mist || highlighted) && total > 0) {
      slices.push(
        segment(
          "total",
          highlighted ? (dark ? "#c5cdd1" : "#565e64") : dark ? "#9e9e9e" : "#7b7b7b",
          barWidth,
          stackHeight,
          !timeline.drag && !reducedMotion,
          highlighted ? theme.paper : undefined,
        ),
      );
    } else if (mist)
      for (const line of lines) {
        const value = line.values[index] ?? 0;
        if (value > 0)
          slices.push(
            segment(
              line.providerID,
              colors[line.color],
              barWidth,
              (value / total) * stackHeight,
              !timeline.drag && !reducedMotion,
            ),
          );
      }
    const midnight = hours && index > 0 && hours[index].date !== hours[index - 1].date;
    if (midnight)
      slices.push(
        ui.box({
          key: "new-day",
          pin: { left: 0, top: 0 },
          w: 1,
          h: height,
          fill: theme.edge,
        }),
      );
    return ui.col(
      {
        key,
        label,
        help: !ui.tooltip && !timeline.drag && !timeline.hovered ? label : undefined,
        onHover: ({ entered }) => hover(entered === true),
        hoverGroup: !timeline.drag,
        focusable: false,
        w: step,
        h: height,
        justify: "end",
        align: "center",
        opacity: 1,
        cursor: timeline.drag ? "grabbing" : "default",
        layout: !timeline.drag && !reducedMotion,
      },
      slices.reverse(),
    );
  });
  function move(next: number) {
    timeline.stop();
    const target = Math.min(limit, Math.max(0, next));
    if (timeline.offset === target) return;
    timeline.hovered = undefined;
    timeline.offset = target;
    timeline.update();
  }
  function arrow(earlier: boolean) {
    const label = hours
      ? t(earlier ? "usage.earlier" : "usage.later")
      : earlier
        ? "Show earlier dates"
        : "Show later dates";
    return ui.box(
      {
        key: earlier ? "earlier" : "later",
        role: "button",
        focusable: true,
        enter: reducedMotion ? undefined : "fade spring:0.12",
        exit: reducedMotion ? undefined : "fade spring:0.12",
        label,
        pin: { left: earlier ? 0 : plot - 24, top: height / 2 - 16 },
        w: 24,
        h: 32,
        cursor: "default",
        hoverGroup: true,
        hoverTransition: reducedMotion ? 0 : 0.12,
        opacity: timeline.drag ? 0.25 : 1,
        onHover({ entered }) {
          if (entered && timeline.hovered) {
            timeline.hovered = undefined;
            timeline.update();
          }
        },
        onPress: () => {
          if (timeline.drag) return;
          const start = Math.min(limit, timeline.destination ?? timeline.offset);
          timeline.pan(Math.max(0, Math.min(limit, start + (earlier ? 3 : -3) * step)));
        },
      },
      [
        ui.box({ w: 15, h: 15, pin: { left: earlier ? 0 : 9, top: 8 } }, [
          ui.icon(earlier ? "quota-left" : "quota-right", {
            size: 15,
            color: ui.hex(dark ? "#b2b2b2ad" : "#656565ad"),
            hoverGroupColor: theme.ink,
          }),
        ]),
      ],
    );
  }
  const trackHeight = height + 6 + axisHeight;
  const inner = ui.col(
    {
      key: "plot.inner",
      w: contentWidth,
      gap: 6,
      pin: limit ? { left: -scrollLeft, top: 0 } : undefined,
    },
    [
      ui.row({ w: contentWidth, h: height }, bars),
      hours
        ? hourAxis(hours, step, dark, scrollLeft, plot)
        : ui.row(
            { w: contentWidth, h: axisHeight },
            ticks.map((i) => {
              const month = i > 0 && dates[i].slice(0, 7) !== dates[i - 1].slice(0, 7);
              const text =
                chart.period === "month"
                  ? `${months[Number(dates[i].slice(5, 7)) - 1]} ’${dates[i].slice(2, 4)}`
                  : !denseDays || !i || month
                    ? dateLabel(dates[i])
                    : String(Number(dates[i].slice(8)));
              const start = !i && (!denseDays || narrow);
              const end = !denseDays && i === dates.length - 1;
              const axisWidth = Math.min(contentWidth, text.length <= 2 ? 22 : 46);
              const center = (i + 0.5) * step - axisWidth / 2;
              const left = start
                ? 0
                : end
                  ? contentWidth - axisWidth
                  : Math.max(0, Math.min(contentWidth - axisWidth, center));
              return ui.text(text, {
                color: theme.dim,
                w: axisWidth,
                size: small || (narrow && month) ? 11 : 12,
                noWrap: true,
                tabular: true,
                lineHeight: axisHeight,
                pin: { left, top: 0 },
                textAlign: start ? "start" : end ? "end" : "center",
              });
            }),
          ),
    ],
  );
  const bounds = { key: "plot", w: plot, h: trackHeight, shrink: true, minW: 0 };
  // A frame around focusable bars does not reliably capture a drag in Rune.
  // Keep the pointer target stationary as the track moves beneath it.
  const dragHandlers: Parameters<NonNullable<typeof ui.surface>>[0] = {
    onPointerDown({ x, button }) {
      if (button !== "left") return;
      timeline.stop();
      timeline.hovered = undefined;
      timeline.drag = { start: x, offset: Math.min(limit, timeline.offset) };
      timeline.update();
    },
    onPointerMove({ x, buttons, inside }) {
      if (timeline.drag && buttons & 1) {
        if (!timeline.drag.moved && Math.abs(x - timeline.drag.start) < 3) return;
        timeline.drag.moved = true;
        move(timeline.drag.offset + x - timeline.drag.start);
        return;
      }
      const index = Math.floor((limit - Math.min(limit, timeline.offset) + x) / step);
      const key =
        inside && timeline.destination === undefined && index >= 0 && index < dates.length
          ? keyAt(index)
          : undefined;
      if (!timeline.drag && timeline.hovered === key) return;
      timeline.drag = undefined;
      timeline.hovered = key;
      timeline.update();
    },
    onPointerUp() {
      if (!timeline.drag) return;
      timeline.drag = undefined;
      timeline.update();
    },
  };
  const pointer =
    limit && ui.surface
      ? ui.surface({
          ...dragHandlers,
          key: "time.pointer",
          pin: { left: 0, top: 0 },
          w: plot,
          h: height,
        })
      : undefined;
  // Surface consumes vertical wheels too. Cover only the time axis so the plot
  // still scrolls with the dialog and its bar tooltips remain reachable.
  const wheel =
    limit && ui.surface
      ? ui.surface({
          ...dragHandlers,
          onPointerMove(event) {
            dragHandlers.onPointerMove?.({ ...event, inside: false });
          },
          key: "time.scroll",
          pin: { left: 0, top: height },
          w: plot,
          h: trackHeight - height,
          label: hours ? t("usage.scrollHours") : "Scroll through dates",
          onScroll({ dx, dy, shift, precise }) {
            if (timeline.drag) return;
            const delta = shift && !dx ? dy : dx;
            if (!delta || (!shift && Math.abs(dy) > Math.abs(dx))) return;
            const change = precise ? delta : Math.sign(delta) * 3 * step;
            move(Math.min(limit, timeline.offset) - change);
          },
        })
      : undefined;
  const fade = Math.min(28, plot * 0.1);
  function edge(right: boolean) {
    return ui.box({
      key: right ? "fade.right" : "fade.left",
      pin: { left: right ? plot - fade : 0, top: 0 },
      w: fade,
      h: trackHeight,
      angle: right ? 270 : 90,
      gradient: fadeStops(dark),
    });
  }
  // Use the same keyboard selection on short plots and on scrollable tracks.
  function navigate(keyName?: string) {
    if (timeline.drag || !keyName || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(keyName))
      return;
    timeline.stop();
    const previous = dates.findIndex((_, i) => keyAt(i) === timeline.hovered);
    const initial = limit ? Math.max(0, Math.floor((scrollLeft + plot) / step) - 1) : 0;
    const index =
      keyName === "Home"
        ? 0
        : keyName === "End"
          ? dates.length - 1
          : Math.max(
              0,
              Math.min(
                dates.length - 1,
                (previous < 0 ? initial : previous) + (keyName === "ArrowLeft" ? -1 : 1),
              ),
            );
    const left = Math.max(
      0,
      Math.min(limit, Math.min(index * step, Math.max(scrollLeft, (index + 1) * step - plot))),
    );
    timeline.offset = limit - left;
    timeline.hovered = keyAt(index);
    timeline.update();
  }
  const viewport = ui.frame
    ? ui.frame(
        {
          ...bounds,
          clip: true,
          focusable: true,
          cursor: timeline.drag ? "grabbing" : "default",
          keys: ["ArrowLeft", "ArrowRight", "Home", "End"],
          onKey: ({ keyName }) => navigate(keyName),
          onHover({ entered }) {
            if (entered || !timeline.hovered) return;
            timeline.hovered = undefined;
            timeline.update();
          },
          onDrag:
            !limit || pointer
              ? undefined
              : ({ phase, fx }) => {
                  if (phase === "up") {
                    timeline.drag = undefined;
                    timeline.update();
                  } else if (phase === "down" && fx !== undefined) {
                    timeline.stop();
                    timeline.hovered = undefined;
                    timeline.drag = { start: fx, offset };
                    timeline.update();
                  } else if (timeline.drag && fx !== undefined) {
                    if (!timeline.drag.moved && Math.abs(fx - timeline.drag.start) * plot < 3)
                      return;
                    timeline.drag.moved = true;
                    move(timeline.drag.offset + (fx - timeline.drag.start) * plot);
                  }
                },
        },
        [
          inner,
          ...(scrollLeft > 0.5 ? [edge(false)] : []),
          ...(offset > 0.5 ? [edge(true)] : []),
          ...(pointer ? [pointer] : []),
          ...(wheel ? [wheel] : []),
          ...(scrollLeft > 0.5 ? [arrow(true)] : []),
          ...(offset > 0.5 ? [arrow(false)] : []),
        ],
      )
    : ui.col({ ...bounds, clip: true }, [inner]);
  const grid = props.view.Memo("quota-grid", `${plot}:${height}:${dark}`, () =>
    gridLines(plot, height, theme.edge),
  )!;
  return ui.col({ key: "trend", label: title, pt: narrow ? 0 : 3, w: width }, [
    ui.row({ w: "full", align: "start" }, [
      ui.col(
        { key: "ruler", w: gutter, h: height },
        ticksY.map((value, i) =>
          ui.text(value, {
            pin: { left: 0, top: (i * height) / 2 - 8 },
            w: gutter - valueGap,
            lineHeight: 16,
            tabular: true,
            color: theme.dim,
            textAlign: "end",
            size: small ? 10.5 : 11,
            noWrap: true,
          }),
        ),
      ),
      ui.box({ w: plot, h: trackHeight }, [grid, viewport]),
      ...(readout ? [readout] : []),
    ]),
  ]);
}

function gridLines(plot: number, height: number, lineColor: RuneColor) {
  const shapes: {
    kind: "line";
    from: [number, number];
    to: [number, number];
    color: typeof lineColor;
    width: number;
  }[] = [];
  for (const y of [0.5, height / 2]) {
    for (let x = 0; x < plot; x += 5)
      shapes.push({
        kind: "line",
        from: [x, y],
        to: [Math.min(x + 2, plot), y],
        color: lineColor,
        width: 1,
      });
  }
  shapes.push({
    kind: "line",
    from: [0, height - 0.5],
    to: [plot, height - 0.5],
    color: lineColor,
    width: 1,
  });
  return ui.canvas
    ? ui.canvas({ key: "grid", pin: { left: 0, top: 0 }, w: plot, h: height, shapes })
    : ui.box(
        { key: "grid", pin: { left: 0, top: 0 }, w: plot, h: height },
        shapes.map(({ from, to, color }) =>
          ui.box({
            pin: { left: from[0], top: Math.floor(from[1]) },
            w: Math.max(1, to[0] - from[0]),
            h: 1,
            fill: color,
          }),
        ),
      );
}

function breakdown({
  report,
  provider,
  mode,
  width,
  detail,
  show,
  menus,
  dark,
  reducedMotion,
}: ReportProps) {
  const colors = panelColors(dark);
  const { narrow, small, compact, content, details } = panelMetrics(width);
  const { by, rows, single, groups } = detailRows(report, mode, provider, detail.group);
  const limit = detail.limit ?? 40;
  const expanded = single && detail.expanded === undefined ? rows[0].key : detail.expanded;
  const numberWidth = Math.max(44, content * (compact ? 0.21 : narrow ? 0.2 : 0.19));
  const grid = {
    w: "full",
    align: "center",
    gap: small ? 5 : narrow ? 6 : 10,
    px: narrow ? 4 : 8,
    py: 7,
  } as const;
  const nameColumn = { grow: 1, shrink: true, minW: 0 } as const;
  function columns(row?: DetailRow, child = false) {
    const cost =
      row && row.unpricedTokens >= row.tokens && row.tokens > 0
        ? "—"
        : row
          ? chartCost(row.costUsd)
          : t("usage.column.cost");
    function number(metric: UsageMode, text: string, help?: string) {
      const fontSize = row && !child && !small ? 13 : 12;
      const units = [...text].reduce((n, c) => n + (c === "." ? 0.3 : c === "M" ? 0.92 : 0.6), 0);
      return ui.text(text, {
        ...body,
        size: row ? Math.min(fontSize, (numberWidth - 1) / units) : fontSize,
        lineHeight: row && !child && !small ? 18.2 : 16.8,
        w: numberWidth,
        textAlign: "end",
        noWrap: true,
        help,
        color: row && !child ? colors.ink : colors.dim,
        weight: mode === metric ? "semibold" : undefined,
      });
    }
    return [
      number(
        "tokens",
        row ? formatTokens(row.tokens) : t("view.tokens"),
        row ? formatCount(row.tokens) : undefined,
      ),
      number(
        "cost",
        cost,
        row?.unpricedTokens
          ? row.unpricedTokens >= row.tokens
            ? "Pricing unavailable"
            : estimate(cost, row.tokens, row.unpricedTokens)
          : undefined,
      ),
    ];
  }
  function label(row: DetailRow, child: boolean) {
    const title = row.type ? t("usage.type." + row.type) : row.name;
    const hint = row.type === "input" ? t("usage.inputHelp") : undefined;
    const parts = [
      ui.text(title, {
        ...body,
        size: child || small ? 12 : 13,
        lineHeight: child || small ? 16.8 : 18.2,
        color: child ? colors.dim : colors.ink,
        wrap: true,
        shrink: true,
        minW: 0,
        help: hint,
      }),
    ];
    if (row.cacheHit !== undefined)
      parts.push(
        ui.box({ fill: colors.hitBackground, radius: 3, px: 4, help: t("usage.cacheFormula") }, [
          ui.text(formatShare(row.cacheHit), {
            ...body,
            color: colors.hitRate,
            lineHeight: 16,
            mono: true,
            weight: "semibold",
            size: 11,
          }),
        ]),
      );
    return ui.row(
      {
        ...nameColumn,
        pl: child ? 12 : 0,
        align: "center",
        gap: 10,
        wrap: row.cacheHit !== undefined,
      },
      parts,
    );
  }
  const header = single
    ? ui.text(t("usage.by.model"), { size: 13, lineHeight: 29, color: colors.dim })
    : picker(
        menus,
        {
          key: "group",
          label: t("usage.group"),
          value: by,
          options: groups.map((value) => ({ value, label: t("usage.by." + value) })),
          onChange({ value }) {
            const group = groups.find((key) => key === value);
            if (group && group !== by) show({ group });
          },
        },
        { dark, width },
      );
  const spacer = () => ui.box({ w: compact ? 12 : 14 });
  const lines = rows.slice(0, limit).map((row) => {
    const canOpen = row.children.length > 0;
    const open = canOpen && row.key === expanded;
    const title = row.type ? t("usage.type." + row.type) : row.name;
    return ui.col(
      { key: "detail." + row.key, w: "full", layout: !reducedMotion, pb: open ? 5 : 0 },
      [
        ui.col({ w: "full", radius: open ? 5 : 4, fill: open ? colors.group : undefined }, [
          ui.row(
            {
              ...grid,
              key: "breakdown." + row.key,
              radius: open ? 5 : 4,
              minH: 34,
              ...(canOpen
                ? {
                    ...interactive,
                    label: (open ? "Collapse " : "Expand ") + title,
                    hover: open ? colors.group : colors.hover,
                    press: open ? colors.group : colors.on,
                    hoverTransition: reducedMotion ? 0 : 0.12,
                    onPress: () => show({ ...detail, expanded: open ? null : row.key }),
                  }
                : {}),
            },
            [
              label(row, false),
              ...columns(row),
              canOpen ? chevron(open, dark, compact ? 12 : 14) : spacer(),
            ],
          ),
          ...(open
            ? [
                ui.col(
                  { key: "children", w: "full", ...(!reducedMotion ? reveal : {}) },
                  row.children.map((part) =>
                    ui.row(
                      {
                        ...grid,
                        py: 0,
                        pb: part === row.children.at(-1) ? 6 : 0,
                        minH: 27,
                        key: "part." + part.key,
                      },
                      [label(part, true), ...columns(part, true), spacer()],
                    ),
                  ),
                ),
              ]
            : []),
        ]),
      ],
    );
  });
  return ui.col(
    {
      key: "details",
      w: "full",
      px: details,
      pt: narrow ? 28 : 32,
      layout: !reducedMotion,
      label: t("usage.breakdown"),
    },
    [
      ui.row({ ...grid, py: 0, pb: 4, minH: 33 }, [
        ui.col(nameColumn, [header]),
        ...columns(),
        spacer(),
      ]),
      ...lines,
      ...(rows.length > limit
        ? [
            ui.box(
              {
                ...interactive,
                label: t("usage.more"),
                hover: colors.hover,
                press: colors.on,
                radius: 3,
                px: 8,
                py: 5,
                onPress: () => show({ ...detail, limit: limit + 40 }),
              },
              [ui.text(t("usage.more"), { size: 12, color: colors.dim })],
            ),
          ]
        : []),
    ],
  );
}

function reportChart(
  props: ReportProps,
  chart: ChartData,
  tokens: number,
  cost: string,
  other: ChartData,
) {
  const colors = panelColors(props.dark);
  const { pad, content, narrow, small, compact } = panelMetrics(props.width);
  const size = compact ? 17 : small ? 18 : 20;
  const px = small ? 10 : 11;
  const solo =
    !chart.dates.length ||
    (!chart.hours && chart.dates.length < 2) ||
    (cost === "—" && props.mode === "cost");
  const wide = !narrow && !solo;
  // Reserve tabular digits plus the actual suffix. A decimal point needn't
  // cost as much as a digit, particularly with million-token totals.
  const numberWidth = (s: string) =>
    Math.ceil(
      [...s].reduce(
        (sum, c) => sum + (c === "." ? 0.3 : c === "M" ? 0.95 : c === "K" || c === "<" ? 0.7 : 0.6),
        0,
      ) * size,
    ) +
    px * 2 +
    2;
  const required = Math.max(108, numberWidth(formatTokens(tokens)), numberWidth(cost));
  // Reserve space for the ruler and plot even with unusually large totals.
  const metricWidth = Math.min(required, content - 4 - (wide ? 172 : 0));
  const metrics = (["tokens", "cost"] as const).map((mode) => {
    const selected = mode === props.mode;
    const label = t(mode === "cost" ? "usage.apiEstimate" : "view.tokens");
    const value = mode === "cost" ? cost : formatTokens(tokens);
    const availableWidth = wide ? metricWidth : content - 4;
    const valueSize =
      size * Math.min(1, (availableWidth - 2 * px - 2) / (numberWidth(value) - 2 * px - 2));
    return ui.col(
      {
        key: "view." + mode,
        ...interactive,
        matched: selected && !props.reducedMotion ? "quota.metric" : undefined,
        label: `${label}: ${value}`,
        w: wide ? metricWidth : undefined,
        minW: wide
          ? undefined
          : Math.min(content - 4, Math.max(small ? 94 : 0, numberWidth(value))),
        gap: 2,
        px,
        py: 8,
        radius: 3,
        fill: selected ? colors.on : undefined,
        hover: selected ? colors.on : colors.hover,
        press: colors.on,
        hoverTransition: props.reducedMotion ? 0 : 0.095,
        onPress: () => props.changeMode(mode),
      },
      [
        ui.text(label, {
          size: 12,
          lineHeight: 16.8,
          color: selected ? colors.ink : colors.dim,
          noWrap: true,
        }),
        ui.text(value, {
          size: valueSize,
          lineHeight: size * 1.25,
          tabular: true,
          weight: "semibold",
          color: selected ? colors.ink : colors.dim,
          noWrap: true,
        }),
      ],
    );
  });
  const width = content - 4 - (wide ? metricWidth + 14 : 0);
  const report = {
    key: "report",
    w: "full",
    pl: pad,
    pr: pad + 4,
    pt: narrow ? 28 : 32,
    enter: props.reducedMotion ? undefined : "fade spring:0.15",
  } as const;
  const totals = choiceGroup(
    wide ? "col" : "row",
    {
      key: "metrics",
      w: wide ? metricWidth : "full",
      gap: wide ? 7 : compact ? 16 : 8,
      wrap: !wide,
    },
    metrics,
    (cost) => props.changeMode(cost ? "cost" : "tokens"),
  );
  if (!wide)
    return ui.col({ ...report, gap: 18 }, [
      totals,
      ...(solo ? [] : [trend(chart, width, props, other)]),
    ]);
  return ui.row({ ...report, gap: 14, align: "start" }, [
    totals,
    trend(chart, width, props, other),
  ]);
}

// Panning and disclosure changes reuse the current immutable response.
const aggregations = new WeakMap<
  UsageReport,
  {
    provider?: string;
    tokens: ReturnType<typeof usageView>;
    cost: ReturnType<typeof usageView>;
  }
>();
export function usage(props: ReportProps): RuneNode[] {
  const { report, mode, provider, recover } = props;
  let entry = aggregations.get(report);
  if (!entry || entry.provider !== provider) {
    entry = {
      provider,
      tokens: usageView(report, "tokens", provider),
      cost: usageView(report, "cost", provider),
    };
    aggregations.set(report, entry);
  }
  const view = entry[mode];
  const other = entry[mode === "cost" ? "tokens" : "cost"];
  if (!view.tokens.processed && !view.requests)
    return [
      emptyState(
        props.dark,
        props.empty,
        recover
          ? { label: t(provider ? "usage.showAll" : "usage.allHistory"), run: recover }
          : undefined,
      ),
    ];
  const { tokens } = view;
  const totalCost = view.unpricedShare === 1 ? "—" : chartCost(view.costUsd);
  return [
    reportChart(props, view.chart, tokens.processed, totalCost, other.chart),
    ...(tokens.processed
      ? [props.view.Memo("quota-breakdown", props.revision, () => breakdown(props))!]
      : []),
  ];
}
