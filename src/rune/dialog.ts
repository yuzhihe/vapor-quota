import type { GuiQuota } from "../client/gui-bridge.js";
import { rpcErrorMessage } from "../client/quota-client.js";
import type { UsageReport } from "../core/usage.js";
import { t } from "../gui/i18n.js";
import { limitProviders } from "../gui/limits-model.js";
import {
  usageProviders,
  usageQuery,
  WINDOW_RANGES,
  type UsageChoice,
  type DetailGroup,
  type UsageMode,
} from "../gui/usage-model.js";
import { parseCalendarDate } from "../lib/calendar-date.js";
import { emptyState, picker, type Editors } from "./controls.js";
import type { RuneNode, RuneServices, RuneView } from "./host-types.js";
import { limits } from "./limits.js";
import type { Scope } from "./rpc-transport.js";
import type { Screen } from "./surfaces.js";
import { body, choiceGroup, interactive, panelColors, panelMetrics, reveal, ui } from "./theme.js";
import { periodLabel, usage, type Detail, type Timeline } from "./usage.js";

type Answer = { report: UsageReport; receivedAt: number };
const REPORT_FRESH_MS = 30_000;
const SPIN_MS = 900;
type Request =
  | { state: "idle" | "invalid" }
  | { state: "loading"; previous?: Answer }
  | { state: "error"; message: string }
  | { state: "ready"; answer: Answer };
type Tab = "limits" | UsageMode;
type Dialog =
  | { state: "limits" }
  | { state: "usage"; mode: UsageMode; request: Request; detail: Detail };
const tabs = ["limits", "usage"] as const;
function visible(request: Request) {
  if (request.state === "ready") return request.answer;
  if (request.state === "loading") return request.previous;
}
function futureDate(choice: UsageChoice) {
  if (choice.scope !== "all" || choice.range !== "between") return false;
  const today = new Date();
  const date = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
  return [choice.from, choice.to].some((value) => parseCalendarDate(value) && value > date);
}

export function createDialog(
  quota: GuiQuota,
  scope: Scope,
  editors: Editors,
  active: () => boolean,
  invalidate: () => void,
  menus: RuneServices["Menu"],
) {
  let dialog: Dialog = { state: "limits" };
  let preferences = false;
  let lastMode: UsageMode = "tokens";
  let revision = 0;
  let dataRevision = 0;
  let visualRevision = 0;
  let lastWidth = 0;
  let completed: Dialog["state"] | undefined;
  let spinning: { page: Dialog["state"]; until: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: ReturnType<typeof setTimeout> | undefined;
  let reducedMotion = false;
  function clearFeedback() {
    if (frame !== undefined) clearTimeout(frame);
    frame = undefined;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    completed = undefined;
    spinning = undefined;
  }
  function startRefresh(page: Dialog["state"]) {
    clearFeedback();
    spinning = { page, until: Date.now() + SPIN_MS };
  }
  // The native spin loop can freeze inside the memoized dialog. Only request
  // another frame while the manual refresh icon is actually being rendered.
  function spinner() {
    if (reducedMotion || !spinning || spinning.page !== dialog.state) return undefined;
    if (frame === undefined) {
      frame = setTimeout(() => {
        frame = undefined;
        if (active() && spinning && !preferences) redraw();
      }, SPIN_MS / 30);
    }
    const index =
      Math.floor((Math.max(0, Date.now() - spinning.until + SPIN_MS) * 30) / SPIN_MS) % 15;
    return index ? `quota-refresh-${index}` : "quota-refresh";
  }
  function finishRefresh(page: Dialog["state"], success: boolean) {
    if (!active()) return;
    if (spinning?.page !== page) return update();
    const remaining = spinning.until - Date.now();
    if (remaining > 0) {
      timer = setTimeout(() => finishRefresh(page, success), remaining);
      update();
      return;
    }
    clearFeedback();
    if (!success) return update();
    completed = page;
    timer = setTimeout(() => {
      clearFeedback();
      update();
    }, 800);
    update();
  }
  function settings(show: boolean) {
    if (!active() || preferences === show) return;
    preferences = show;
    timeline.stop();
    timeline.hovered = undefined;
    timeline.drag = undefined;
    update();
  }
  let asked = 0;
  let provider: string | undefined;
  let group: DetailGroup = "model";
  const providerNames = new Map<string, string>();
  let limitProvider: string | undefined;
  let panFrame: ReturnType<typeof setTimeout> | undefined;
  const timeline: Timeline = {
    offset: 0,
    update() {
      visualRevision++;
      redraw();
    },
    stop() {
      if (panFrame !== undefined) clearTimeout(panFrame);
      panFrame = undefined;
      timeline.destination = undefined;
    },
    pan(target) {
      if (!active() || preferences || dialog.state !== "usage") return;
      timeline.stop();
      timeline.hovered = undefined;
      const start = timeline.offset;
      const began = Date.now();
      timeline.destination = target;
      function step() {
        if (!active() || timeline.destination !== target) return;
        const t = reducedMotion || start === target ? 1 : Math.min(1, (Date.now() - began) / 160);
        timeline.offset = start + (target - start) * (1 - (1 - t) ** 3);
        if (t < 1) panFrame = setTimeout(step, 16);
        else timeline.stop();
        timeline.update();
      }
      step();
    },
  };
  const timelineOffsets = new Map<string, number>();
  const choice: UsageChoice = {
    scope: "all",
    sessionID: scope.sessionID,
    range: "7d",
    from: "",
    to: "",
  };
  const rangeKey = () =>
    choice.scope !== "all"
      ? choice.scope
      : choice.range === "between"
        ? `${choice.from}:${choice.to}`
        : choice.range;
  function redraw() {
    if (!active()) return;
    revision++;
    invalidate();
  }
  function update() {
    dataRevision++;
    visualRevision++;
    redraw();
  }
  function ask(tab: Tab, reset = true, manual = false) {
    if (!active()) return;
    clearFeedback();
    timeline.stop();
    timeline.drag = undefined;
    timeline.hovered = undefined;
    const id = ++asked;
    if (tab === "limits") {
      dialog = { state: "limits" };
      update();
      return;
    }
    lastMode = tab;
    const previous = dialog.state === "usage" ? visible(dialog.request) : undefined;
    const detail: Detail = !reset && dialog.state === "usage" ? dialog.detail : { group };
    const query = usageQuery(choice);
    const next: Dialog = { state: "usage", mode: tab, detail, request: { state: "idle" } };
    dialog = next;
    if (!query || futureDate(choice)) {
      next.request = { state: "invalid" };
      update();
      return;
    }
    if (manual) startRefresh("usage");
    next.request = { state: "loading", previous };
    update();
    void quota.usage(query, scope.directory).then(
      (report) => {
        if (id !== asked || !active()) return;
        for (const [key, name] of usageProviders(report)) providerNames.set(key, name);
        next.request = { state: "ready", answer: { report, receivedAt: Date.now() } };
        if (manual) finishRefresh("usage", true);
        else update();
      },
      (error) => {
        if (id !== asked || !active()) return;
        next.request = {
          state: "error",
          message: t("usage.error", { message: rpcErrorMessage(error) }),
        };
        if (manual) finishRefresh("usage", false);
        else update();
      },
    );
  }
  // Cost and Tokens are projections of one report. Keep the same request object
  // so even a switch before the first answer arrives retains the pending reply.
  function switchTab(tab: Tab) {
    if (!active()) return;
    if (tab === "limits" || dialog.state === "limits") return ask(tab);
    const { request } = dialog;
    if (
      request.state === "error" ||
      (request.state === "ready" && Date.now() - request.answer.receivedAt >= REPORT_FRESH_MS)
    ) {
      return ask(tab, false);
    }
    dialog.mode = tab;
    timeline.stop();
    timeline.drag = undefined;
    timeline.hovered = undefined;
    lastMode = tab;
    update();
  }
  function pickProvider(value?: string) {
    if (dialog.state !== "usage" || !active() || provider === value) return;
    provider = value;
    timeline.stop();
    timeline.hovered = undefined;
    dialog.detail = { group };
    timeline.drag = undefined;
    update();
  }
  function filters(invalid: boolean, width: number, dark: boolean, report?: UsageReport) {
    const owner = dialog;
    const layout = panelMetrics(width);
    const colors = panelColors(dark);
    function change(patch: Partial<UsageChoice>) {
      if (dialog.state !== "usage" || !active()) return;
      if (choice.range !== "between" || usageQuery(choice))
        timelineOffsets.set(rangeKey(), timeline.offset);
      Object.assign(choice, patch);
      timeline.offset = timelineOffsets.get(rangeKey()) ?? 0;
      ask(dialog.mode);
    }
    function menu<K extends "scope" | "range">(key: K, values: readonly UsageChoice[K][]) {
      return picker(
        menus,
        {
          key: "filter." + key,
          label: t(key + ".label"),
          value: choice[key],
          options: values.map((value) => ({ value, label: t(key + "." + value) })),
          onChange({ value }) {
            const next = values.find((option) => option === value);
            if (dialog === owner && next && next !== choice[key]) change({ [key]: next });
          },
        },
        { dark, width },
      );
    }
    const days = report?.days ?? [];
    const period = days.length ? periodLabel(days[0].date, days[days.length - 1].date) : undefined;
    const nodes = [
      ui.row(
        {
          key: "filters",
          gap: layout.small ? 4 : layout.narrow ? 7 : 22,
          px: layout.filters,
          wrap: true,
          align: "center",
          w: "full",
        },
        [
          providers([...providerNames], provider, pickProvider, width, dark),
          menu("scope", ["all", "session", "tree"]),
          choice.scope === "all"
            ? menu("range", WINDOW_RANGES)
            : ui.text(period ?? t("range.wholeSession"), {
                ...body,
                color: colors.dim,
                px: 6,
                wrap: true,
              }),
        ],
      ),
    ];
    if (choice.scope === "all" && choice.range === "between") {
      nodes.push(
        ui.row(
          {
            key: "custom.dates",
            ...reveal,
            gap: 7,
            pt: layout.narrow ? 7 : 9,
            px: layout.filters + 6,
            wrap: true,
            align: "center",
            w: "full",
          },
          (["from", "to"] as const).flatMap((key) => [
            ...(key === "to" ? [ui.text(t("range.to"), { ...body, color: colors.dim })] : []),
            editors.field(
              "range." + key,
              t("range." + key),
              choice[key],
              (text) => {
                if (choice[key] !== text && choice.scope === "all" && choice.range === "between")
                  change({ [key]: text });
              },
              invalid,
              "YYYY-MM-DD",
              { width: Math.min(120, Math.max(94, (layout.content - 32) / 2)), dark },
            ),
          ]),
        ),
      );
    }
    return nodes;
  }
  function providers(
    options: [string, string][],
    pick: string | undefined,
    set: (next?: string) => void,
    width: number,
    dark: boolean,
  ) {
    const owner = dialog;
    return picker(
      menus,
      {
        key: "filter.provider",
        label: t("provider.filter"),
        value: pick ?? "",
        options: [
          { value: "", label: t("provider.all") },
          ...options.map(([value, label]) => ({ value, label })),
        ],
        onChange({ value }) {
          if (active() && owner === dialog && !preferences) set(value || undefined);
        },
      },
      { dark, width },
    );
  }
  function content(
    screen: Screen,
    width: number,
    i18n: RuneServices["I18n"],
    dark: boolean,
    view: RuneView,
    dataKey: string,
  ): RuneNode[] {
    const current = dialog;
    if (current.state === "limits") {
      const list = screen.snapshot ? limitProviders(screen.snapshot) : [];
      const pick = list.some(([id]) => id === limitProvider) ? limitProvider : undefined;
      const nodes = limits(screen, width, i18n, pick, () => settings(true), dark);
      if (list.length > 1)
        nodes.unshift(
          ui.row(
            { key: "filters", w: "full", px: panelMetrics(width).filters, pt: 10, align: "center" },
            [
              providers(
                list,
                pick,
                (value) => {
                  limitProvider = value;
                  update();
                },
                width,
                dark,
              ),
            ],
          ),
        );
      return nodes;
    }
    const { request, mode, detail } = current;
    const answer = visible(request);
    const nodes = filters(
      request.state === "invalid",
      width,
      dark,
      request.state === "ready" || spinning?.page === "usage" ? answer?.report : undefined,
    );
    if (request.state === "invalid" || request.state === "error") {
      const error =
        request.state === "error"
          ? request.message
          : t(
              choice.scope !== "all"
                ? "scope.needsSession"
                : futureDate(choice)
                  ? "range.future"
                  : "range.badDates",
            );
      const swap =
        choice.scope === "all" &&
        !futureDate(choice) &&
        parseCalendarDate(choice.from) &&
        parseCalendarDate(choice.to) &&
        choice.from > choice.to;
      nodes.push(
        emptyState(
          dark,
          error,
          request.state === "invalid"
            ? {
                label: swap ? t("range.swap") : t("range.recent"),
                run() {
                  if (swap) [choice.from, choice.to] = [choice.to, choice.from];
                  else Object.assign(choice, { scope: "all", range: "7d" });
                  timeline.offset = timelineOffsets.get(rangeKey()) ?? 0;
                  ask(mode);
                },
              }
            : undefined,
        ),
      );
    }
    if (request.state === "loading" && !answer)
      nodes.push(
        ui.text(t("usage.loading"), {
          ...body,
          pt: 32,
          pb: 32,
          w: "full",
          textAlign: "center",
          color: panelColors(dark).dim,
        }),
      );
    if (answer) {
      const show = (detail: Detail) => {
        if (current !== dialog || !active()) return;
        group = detail.group;
        current.detail = detail;
        update();
      };
      nodes.push(
        ...usage({
          view,
          revision: dataKey,
          menus,
          dark,
          mist: screen.settings.layout.mistChart,
          report: answer.report,
          mode,
          timeline,
          fine:
            choice.scope === "all" &&
            (answer.report.range === "today" || answer.report.range === "24h"),
          reducedMotion,
          changeMode(next) {
            if (current === dialog && next !== current.mode) switchTab(next);
          },
          provider,
          width,
          detail,
          show,
          recover: provider
            ? () => pickProvider()
            : choice.scope !== "all" || choice.range !== "all"
              ? () => {
                  choice.scope = "all";
                  choice.range = "all";
                  ask(mode);
                }
              : undefined,
          empty: provider
            ? t("usage.emptyProvider", { name: providerNames.get(provider) ?? provider })
            : choice.scope !== "all"
              ? t("usage.emptySession")
              : t("usage.empty"),
        }),
      );
    }
    return nodes;
  }
  const tab = (): Tab => (dialog.state === "limits" ? "limits" : dialog.mode);
  function icon(dark: boolean, label: string, name: string, run: () => void, busy = false) {
    const done = name === "refresh" && !busy && completed === dialog.state;
    const colors = panelColors(dark);
    const size = name === "back" ? 18 : 16;
    const glyph = busy
      ? reducedMotion
        ? "quota-loading"
        : (spinner() ?? "quota-refresh")
      : done
        ? "quota-check"
        : `quota-${name}`;
    return ui.box(
      {
        ...interactive,
        key: "action." + name,
        label,
        help:
          name !== "refresh"
            ? label
            : busy
              ? "Refreshing…"
              : done
                ? "Refreshed"
                : dialog.state === "limits"
                  ? "Refresh account limits"
                  : "Refresh usage history",
        hover: colors.hover,
        press: colors.on,
        hoverGroup: true,
        hoverTransition: reducedMotion ? 0 : 0.12,
        radius: 3,
        w: 28,
        h: 28,
        center: true,
        opacity: 1,
        onPress: () => {
          if (!busy) run();
        },
      },
      [
        ui.box(
          {
            key: busy ? "busy" : done ? "done" : name,
            w: size,
            h: size,
            loop: busy && !spinning && !reducedMotion ? `spin:${SPIN_MS / 1000}` : undefined,
            enter: done && !reducedMotion ? "fade spring:0.15" : undefined,
          },
          [
            ui.icon(glyph, {
              size,
              color: busy ? colors.ink : colors.dim,
              hoverGroupColor: colors.ink,
            }),
          ],
        ),
      ],
    );
  }
  return {
    tab,
    ask,
    settings,
    startRefresh,
    finishRefresh,
    clearFeedback() {
      timeline.stop();
      clearFeedback();
    },
    version: () => `${revision}:${editors.version()}`,
    render(
      screen: Screen,
      width: number,
      i18n: RuneServices["I18n"],
      page: () => RuneNode,
      close: () => void,
      view: RuneView,
    ) {
      const dark = view.dark ?? true;
      const reduceMotion = view.reducedMotion ?? false;
      if (width !== lastWidth) {
        timeline.stop();
        timeline.hovered = undefined;
        timeline.drag = undefined;
        lastWidth = width;
        dataRevision++;
        visualRevision++;
      }
      reducedMotion = reduceMotion;
      const colors = panelColors(dark);
      const { pad, narrow, compact } = panelMetrics(width);
      const value = tab();
      const loading = dialog.state === "usage" && dialog.request.state === "loading";
      const header = ui.row(
        {
          w: "full",
          minH: 30,
          gap: narrow ? 1 : 2,
          pl: preferences ? pad - 4 : pad,
          pr: pad - 4,
          wrap: compact,
          align: "center",
        },
        [
          ...(preferences
            ? [
                icon(dark, "Back", "back", () => {
                  screen.preferences.confirm();
                  settings(false);
                }),
                ui.text("Settings", {
                  size: 15,
                  lineHeight: 20,
                  textAlign: "center",
                  weight: "semibold",
                  grow: 1,
                  color: colors.ink,
                }),
              ]
            : [
                choiceGroup(
                  "row",
                  { key: "views", gap: 2, pad: 2, radius: 4, fill: colors.group, role: "group" },
                  tabs.map((id) => {
                    const label = t("view." + id);
                    const selected = dialog.state === id;
                    return ui.box(
                      {
                        key: "view." + id,
                        label,
                        ...interactive,
                        w: narrow ? 55 : 64,
                        h: 26,
                        center: true,
                        radius: 2,
                        matched: selected && !reduceMotion ? "quota.tab" : undefined,
                        fill: selected ? colors.paper : undefined,
                        hover: selected ? colors.paper : colors.hover,
                        press: selected ? colors.paper : colors.on,
                        hoverTransition: reduceMotion ? 0 : 0.12,
                        shadow: selected ? "raised" : undefined,
                        outline: selected ? colors.edge : undefined,
                        outlineWidth: selected ? 0.5 : undefined,
                        onPress: () => {
                          if (!selected) switchTab(id === "usage" ? lastMode : "limits");
                        },
                      },
                      [
                        ui.text(label, {
                          size: 13,
                          lineHeight: 18.2,
                          textAlign: "center",
                          weight: selected ? "semibold" : "medium",
                          color: selected ? colors.ink : colors.dim,
                        }),
                      ],
                    );
                  }),
                  (usage) => {
                    if (usage !== (dialog.state === "usage"))
                      switchTab(usage ? lastMode : "limits");
                  },
                ),
                ui.box({ grow: 1 }),
                icon(
                  dark,
                  "Refresh",
                  "refresh",
                  () => (value === "limits" ? screen.refresh() : ask(value, false, true)),
                  spinning?.page === dialog.state ||
                    (value === "limits" ? screen.activity === "refreshing" : loading),
                ),
                icon(dark, "Settings", "settings", () => settings(true)),
              ]),
          icon(dark, "Close", "close", () => {
            clearFeedback();
            timeline.stop();
            timeline.hovered = undefined;
            timeline.drag = undefined;
            screen.preferences.confirm();
            close();
          }),
        ],
      );
      const baseKey = `${screen.version}:${dark}:${width}:${reduceMotion}`;
      const renderBody = () =>
        ui.col(
          {
            key: preferences ? "settings" : dialog.state,
            enter: reduceMotion
              ? undefined
              : preferences
                ? "fade slide-down spring:0.15"
                : "fade spring:0.15",
            px: preferences ? pad : 0,
            w: "full",
            shrink: true,
            minH: 0,
            scrollY: true,
            gap: !preferences && dialog.state === "limits" ? 19 : 0,
          },
          preferences
            ? [page()]
            : content(screen, width, i18n, dark, view, `${baseKey}:${dataRevision}`),
        );
      // Spinner frames change only the toolbar. Editors must still bind each
      // render so their focus and subscriptions survive a host refresh.
      const hasEditors =
        preferences ||
        (dialog.state === "usage" && choice.scope === "all" && choice.range === "between");
      const esc = preferences || (dialog.state === "usage" && dialog.detail.expanded);
      const panel = ui.frame ?? ui.col;
      return panel(
        {
          ...(esc
            ? {
                keys: ["Escape"],
                onKey: ({ keyName }: { keyName?: string }) => {
                  if (keyName !== "Escape") return;
                  if (preferences) {
                    if (screen.preferences.review()?.key.startsWith("test.")) {
                      screen.preferences.confirm();
                      return;
                    }
                    screen.preferences.confirm();
                    settings(false);
                  } else if (dialog.state === "usage") {
                    dialog.detail = { ...dialog.detail, expanded: null };
                    update();
                  }
                },
              }
            : {}),
          w: "full",
          shrink: true,
          minH: 0,
          gap: preferences ? 15 : dialog.state === "limits" ? 19 : 29,
          pt: 13,
          pb: 16,
          fill: colors.paper,
          radius: 5,
        },
        [
          header,
          hasEditors
            ? renderBody()
            : view.Memo("quota-body", `${baseKey}:${visualRevision}`, renderBody)!,
        ],
      );
    },
  };
}
export type QuotaDialog = ReturnType<typeof createDialog>;
