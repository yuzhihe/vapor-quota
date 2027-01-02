import { en } from "../gui/i18n.js";
import {
  displayOf,
  limitCards,
  type GuiDisplay,
  type LimitCard,
  type LimitRow,
} from "../gui/limits-model.js";
import { barPositions } from "../gui/surfaces-model.js";
import { percentText } from "../view/format.js";
import { emptyState } from "./controls.js";
import { providerIcon, quotaMonoBar } from "./header.js";
import type { RuneNode, RuneServices } from "./host-types.js";
import { points } from "./rows.js";
import type { Screen } from "./surfaces.js";
import { body, panelColors, panelMetrics, ui } from "./theme.js";

function period(name: string) {
  if (/^(five hours|5 hours|5h)$/iu.test(name)) return "5h";
  if (/^(weekly|7 days|7d)$/iu.test(name)) return "7d";
  return name;
}
function columns(width: number) {
  const { compact, narrow, gap } = panelMetrics(width);
  return {
    timeWidth: compact ? 55 : narrow ? 60 : 72,
    valueWidth: compact ? 63 : narrow ? 69 : 76,
    gap,
  };
}

function countdown(
  row: LimitRow,
  now: number,
  i18n: RuneServices["I18n"],
  timeWidth: number,
  dark: boolean,
) {
  const time = { ...body, size: 13, lineHeight: 18, color: panelColors(dark).ink, noWrap: true };
  if (row.resetsAtMs === undefined)
    return ui.text("—", { ...time, w: timeWidth, textAlign: "end", help: en["limits.noReset"] });
  const help =
    en["limits.resetsIn"].replace("{{time}}", row.reset) +
    " · " +
    i18n.Date(row.resetsAtMs, "monthDayTime");
  const minutes = Math.ceil((row.resetsAtMs - now) / 60_000);
  const days = minutes >= 1440;
  const major = Math.floor(minutes / (days ? 1440 : 60));
  const minor = days ? Math.floor(minutes / 60) % 24 : minutes % 60;
  if (minutes <= 0 || major > 99)
    return ui.text(row.shortReset || "—", { ...time, w: timeWidth, textAlign: "end", help });
  // Each cell has the same font and line box. Leave enough space for two
  // tabular digits even when the host rounds the layout to physical pixels.
  const ch = Math.min(7.5, timeWidth / 7.3);
  const digit = (text: string) => ui.text(text, { ...time, w: 2 * ch, textAlign: "end" });
  const unit = (text: string) => ui.text(text, { ...time, w: 1.65 * ch, textAlign: "start" });
  return ui.row(
    {
      key: "countdown",
      w: timeWidth,
      justify: "end",
      align: "center",
      help,
      label: help,
      focusable: true,
    },
    [
      digit(String(major)),
      unit(days ? "d" : "h"),
      digit(String(minor).padStart(2, "0")),
      unit(days ? "h" : "m"),
    ],
  );
}

function account(
  card: LimitCard,
  providerName: string,
  display: GuiDisplay,
  room: number,
  inset: number,
  panelWidth: number,
  labelWidth: number,
  showReset: boolean,
  balanceColumns: boolean,
  bars: boolean,
  now: number,
  i18n: RuneServices["I18n"],
  dark: boolean,
) {
  const colors = panelColors(dark);
  const { narrow, small } = panelMetrics(panelWidth);
  const dim = card.current ? colors.currentDim : colors.dim;
  const muted = { ...body, color: dim, lineHeight: 16.8 };
  const background = card.current ? colors.current : colors.group;
  const heading: RuneNode[] = [];
  const plan = card.name === providerName ? "" : card.name;
  const balanceTitle =
    balanceColumns &&
    bars &&
    !card.account &&
    !card.accountWithoutPlan &&
    !plan &&
    card.rows[0]?.balanceShare !== undefined &&
    card.rows.filter((row) => row.balanceShare !== undefined).length === 1
      ? card.rows[0]
      : undefined;
  const identity = card.accountWithoutPlan || card.account || plan || balanceTitle?.name;
  const { timeWidth, valueWidth, gap } = columns(panelWidth);
  const planText =
    card.accountWithoutPlan && card.account
      ? card.account.slice(card.accountWithoutPlan.length).trim()
      : card.account && plan && plan !== card.account
        ? `(${plan})`
        : "";
  const gapX = narrow ? 6 : 9;
  const ageText = card.checked
    ?.replace(/^checked /, "")
    .replace(/ min /, "m ")
    .replace(/ ([hd]) ago$/, "$1 ago");
  const ageWidth = Math.min(room, Math.max(50, points(ageText ?? "")));
  const leftWidth = Math.max(0, (room - ageWidth) / 2 - gapX);
  const badgeWidth = card.current ? 54 + gapX : 0;
  const nameWidth = card.checked ? leftWidth : room - badgeWidth;
  const estimate =
    (identity ? points(identity) * 0.84 : 0) + (planText ? points(planText) * 0.8 + 5 : 0);
  // The reading age belongs to the centre of the card, independent of the
  // right-aligned reset times. Move long identities to their own line.
  const stackedIdentity = !!card.checked && (nameWidth < 68 || estimate > nameWidth);
  const trailingBadge = !!card.checked && !stackedIdentity && estimate + badgeWidth > leftWidth;
  if (identity) {
    const space = stackedIdentity
      ? room - badgeWidth
      : nameWidth - (card.checked && !trailingBadge ? badgeWidth : 0);
    heading.push(
      ui.row({ gap: 5, align: "center", shrink: true, minW: 0, maxW: Math.max(48, space) }, [
        ui.text(identity, {
          ...body,
          size: 13,
          lineHeight: 18.2,
          color: colors.ink,
          weight: "medium",
          wrap: true,
          shrink: true,
          minW: 0,
        }),
        ...(planText ? [ui.text(planText, { ...muted, shrink: true, wrap: true })] : []),
      ]),
    );
  }
  if (card.current)
    heading.push(
      ui.box(
        {
          px: 5,
          radius: 2,
          fill: colors.badge,
          pin: trailingBadge ? { left: (room + ageWidth) / 2 + gapX, top: 1 } : undefined,
        },
        [
          ui.text("Current", {
            size: 11,
            lineHeight: 17,
            weight: "semibold",
            color: colors.badgeText,
          }),
        ],
      ),
    );
  const pending = card.pending
    ? ui.row(
        {
          gap: 6,
          align: "center",
          ...(small ? { w: "full" as const, pt: 5 } : { grow: 1, justify: "end" as const }),
        },
        [
          ui.icon("quota-clock", { size: 13, color: dim }),
          ui.text(en["limits.pending"], { ...muted, wrap: room < 150, noWrap: room >= 150 }),
        ],
      )
    : undefined;
  if (pending && !small) heading.push(pending);
  const nodes: RuneNode[] = [];
  const age = ageText
    ? ui.text(ageText, {
        ...muted,
        key: "age",
        w: ageWidth,
        noWrap: true,
        pin: { left: (room - ageWidth) / 2, top: stackedIdentity ? 4 : 1 },
        textAlign: "center",
        help: card.checked,
      })
    : undefined;
  if (age && !stackedIdentity) heading.push(age);
  if (heading.length)
    nodes.push(
      ui.row(
        { key: "identity", w: "full", minH: 19, align: "center", gap: gapX, wrap: true },
        heading,
      ),
    );
  if (age && stackedIdentity) nodes.push(ui.row({ key: "reading", w: "full", h: 21 }, [age]));
  if (pending && small) nodes.push(pending);
  if (card.error)
    nodes.push(ui.text(card.error, { ...body, pt: 5, wrap: true, color: "status-danger-strong" }));
  for (const [index, row] of card.rows.entries()) {
    const key = "limit." + row.id + "." + index;
    if (row.balanceShare !== undefined) {
      const share = Math.round(row.balanceShare * 10) / 10;
      const hint = `${row.name}: ${row.value} · ${share}% of balance plus total spent`;
      const label = row !== balanceTitle;
      const space = room - timeWidth - valueWidth - 2 * gap;
      const meterWidth = space - (label ? points(row.name) + gap : 0);
      // Match the right edges of the quota meter, percentage and countdown.
      // Monetary values can be much longer than countdowns; let them reflow.
      const inline = balanceColumns && meterWidth >= 40 && points(row.value) <= timeWidth;
      const meter = bars
        ? ui.box({ key: "meter", w: inline ? meterWidth : room, h: 8, help: hint, label: hint }, [
            quotaMonoBar(row.balanceShare, inline ? meterWidth : room, false, {
              dim: colors.dim,
              background,
            }),
          ])
        : undefined;
      const number = {
        ...body,
        size: 14,
        lineHeight: 19.6,
        color: colors.ink,
        weight: "semibold" as const,
        textAlign: "end" as const,
      };
      nodes.push(
        ui.col({ key, w: "full", gap: 5, pt: nodes.length ? 6 : 0, help: hint }, [
          ui.row({ w: "full", minH: 24, align: "center", gap, wrap: !inline, justify: "end" }, [
            ...(label
              ? [
                  ui.text(row.name, {
                    ...muted,
                    ...(inline && bars ? { w: points(row.name) } : { grow: 1, wrap: true }),
                  }),
                ]
              : []),
            ...(inline && meter ? [meter] : []),
            ui.text(`${share}%`, { ...number, w: valueWidth, help: hint }),
            ui.text(row.value, {
              ...number,
              w: inline ? timeWidth : undefined,
              maxW: room,
              wrap: !inline,
            }),
          ]),
          ...(!inline && meter ? [meter] : []),
        ]),
      );
      continue;
    }
    if (row.percent === undefined) {
      nodes.push(
        ui.row({ key, w: "full", pt: nodes.length ? 8 : 0, align: "center", gap: 6, wrap: true }, [
          ...(row.id === "openai.reset_credits"
            ? [ui.icon("quota-refresh", { size: 13, color: dim }), ui.text("Manual resets:", muted)]
            : [ui.text(row.name, { ...muted, grow: balanceColumns ? 1 : undefined })]),
          ui.text(row.value, {
            ...muted,
            wrap: true,
            ...(balanceColumns ? { maxW: room, textAlign: "end" as const } : {}),
          }),
        ]),
      );
      continue;
    }
    const name = period(row.name);
    const low =
      display.colors.levelBy === "left" && display.colors.lowBelow === 20
        ? row.percent < (name === "5h" ? 30 : 20)
        : row.level === "low";
    const available = room - labelWidth - valueWidth - 2 * gap - (showReset ? timeWidth + gap : 0);
    const stacked = available < (small ? 35 : 40);
    const width = stacked ? room : available;
    const { fill, even } = barPositions(display.words, row);
    const percent = percentText(display.words, row.percent, false);
    const hint = [
      row.value,
      row.pace?.words,
      even === undefined
        ? undefined
        : en["limits.evenUse"].replace("{{percent}}", Math.round(even) + "%"),
    ]
      .filter(Boolean)
      .join(" · ");
    const bar = bars
      ? ui.box({ key: "meter", w: width, h: 8, help: hint, label: hint }, [
          quotaMonoBar(fill, width, low, { dim: colors.dim, background }),
        ])
      : undefined;
    const fields = [
      ui.text(name, {
        ...body,
        size: 13,
        color: dim,
        lineHeight: 18.2,
        ...(stacked || !bars ? { grow: 1, shrink: true, minW: 0 } : { w: labelWidth }),
        noWrap: true,
        truncate: name.length > 3,
        help: name.length > 3 ? row.name : undefined,
      }),
      ...(!stacked && bar ? [bar] : []),
      ui.text(percent, {
        ...body,
        w: valueWidth,
        size: 14,
        lineHeight: 19.6,
        textAlign: "end",
        weight: "semibold",
        color: colors.ink,
      }),
      ...(showReset ? [countdown(row, now, i18n, timeWidth, dark)] : []),
    ];
    nodes.push(
      ui.col(
        {
          key,
          w: "full",
          gap: 5,
          pt: nodes.length && (!index || card.rows[index - 1].percent === undefined) ? 6 : 0,
        },
        [
          ui.row({ w: "full", align: "center", gap, minH: 24 }, fields),
          ...(stacked && bar ? [bar] : []),
        ],
      ),
    );
  }
  return ui.col(
    {
      key: "account." + card.id,
      w: "full",
      px: inset,
      pt: card.pending ? 12 : 11,
      pb: card.pending ? 12 : 10,
      radius: 3,
      fill: background,
    },
    nodes,
  );
}

export function limits(
  screen: Screen,
  width: number,
  i18n: RuneServices["I18n"],
  provider?: string,
  manage?: () => void,
  dark = true,
) {
  const { snapshot, settings } = screen;
  const colors = panelColors(dark);
  const { pad, inset, content: innerWidth, compact, small } = panelMetrics(width);
  const muted = {
    ...body,
    lineHeight: compact ? 15.4 : 16.8,
    color: colors.dim,
    size: compact ? 11 : 12,
  };
  const content: RuneNode[] = [];
  if (screen.message)
    content.push(
      ui.text(screen.message, {
        ...body,
        wrap: true,
        px: pad,
        color: screen.state === "error" ? "status-danger-strong" : colors.dim,
      }),
    );
  const list: [string, string][] = [];
  if (!snapshot) return { nodes: content, list, pick: undefined };
  const now = Date.now();
  const display = displayOf(snapshot, screen.preferences.draft()?.saved() ? settings : undefined);
  const cards = limitCards(
    snapshot,
    {
      ...display,
      words: { ...display.words, customProviderPrefix: false },
      rows: { ...display.rows, sidebar: settings.statusLine },
    },
    now,
  );
  if (!cards.length) {
    content.push(
      emptyState(
        dark,
        en["limits.none"],
        manage ? { label: "Manage providers", run: manage } : undefined,
      ),
    );
  }
  const { timeWidth, valueWidth, gap } = columns(width);
  const room = Math.max(80, innerWidth - 2 * inset);
  const sections = new Map<string, LimitCard[]>();
  const icons = new Map<string, string>();
  const sources = Object.entries(snapshot.customRowProviders ?? {}).sort(
    ([a], [b]) => b.length - a.length,
  );
  for (const card of cards) {
    // The shared selector keeps the account on ambiguous names and partial errors.
    const custom = card.providerId === "quota-providers" && !card.account && !card.error;
    const source =
      custom && card.rows.length
        ? sources.find(([prefix]) => card.rows.every((row) => row.id.startsWith(prefix)))
        : undefined;
    const id = source ? source[0] : custom ? `custom:${card.name}` : card.providerId;
    const group = sections.get(id) ?? [];
    if (!group.length) {
      const label = snapshot.providers.find((p) => p.providerId === card.providerId)?.label;
      list.push([id, custom ? card.name : (label ?? card.name)]);
      icons.set(id, providerIcon(source?.[1] ?? card.providerId));
    }
    group.push(card);
    sections.set(id, group);
  }
  const pick = provider && sections.has(provider) ? provider : undefined;
  for (const [id, name] of list) {
    if (pick && id !== pick) continue;
    const accounts = sections.get(id)!;
    const rows = accounts.flatMap((card) => card.rows).filter((row) => row.percent !== undefined);
    const showReset = rows.some((row) => row.resetsAtMs !== undefined);
    const balanceColumns =
      !rows.length &&
      accounts.some((card) => card.rows.some((row) => row.balanceShare !== undefined));
    const labelWidth = Math.min(
      Math.floor(room * 0.32),
      Math.max(
        small ? 18 : 19,
        ...rows.map((row) => {
          const name = period(row.name);
          return /^\d[hdw]$/iu.test(name) ? 0 : points(name);
        }),
      ),
    );
    const captions =
      balanceColumns && room >= timeWidth + valueWidth + gap
        ? [
            ui.text("Share", {
              ...muted,
              w: valueWidth,
              textAlign: "end",
              help: "Balance as a share of balance plus total spent",
            }),
            ui.text("Amount", { ...muted, w: timeWidth, textAlign: "end" }),
          ]
        : room >= 210 && rows.length
          ? [
              ui.text(display.words.percent === "used" ? "Used" : "Remaining", {
                ...muted,
                w: valueWidth,
                textAlign: "end",
              }),
              ...(showReset
                ? [ui.text("Resets in", { ...muted, w: timeWidth, textAlign: "end" })]
                : []),
            ]
          : [];
    const separate = balanceColumns && points(name) + 26 + valueWidth + timeWidth + 2 * gap > room;
    content.push(
      ui.col(
        {
          key: "provider." + id,
          w: "full",
          px: pad,
          pt: content.length ? 2 : 0,
          gap: 7,
          layout: true,
        },
        [
          ui.row({ w: "full", minH: 20.6, pb: 1, align: "center", gap, pl: 3, pr: inset }, [
            ui.row({ gap: 8, grow: 1, shrink: true, minW: 0, align: "center" }, [
              ui.icon(icons.get(id)!, { size: 18, color: colors.dim }),
              ui.text(name, {
                size: 14,
                lineHeight: 19.6,
                color: colors.ink,
                weight: "semibold",
                grow: 1,
                shrink: true,
                minW: 0,
                truncate: true,
                help: name,
              }),
            ]),
            ...(separate ? [] : captions),
          ]),
          ...(separate ? [ui.row({ w: "full", gap, justify: "end", pr: inset }, captions)] : []),
          ...accounts.map((card) =>
            account(
              card,
              name,
              display,
              room,
              inset,
              width,
              labelWidth,
              showReset,
              balanceColumns,
              settings.layout.bar !== "none",
              now,
              i18n,
              dark,
            ),
          ),
        ],
      ),
    );
  }
  return { nodes: content, list, pick };
}
