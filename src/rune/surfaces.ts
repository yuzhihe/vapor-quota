import type { GuiQuota } from "../client/gui-bridge.js";
import type { QuotaSnapshot } from "../core/types.js";
import { en } from "../gui/i18n.js";
import { surfaceSettings } from "../gui/surface-settings.js";
import {
  composerPillShows,
  currentModelPick,
  groupTone,
  pickedGroups,
  pickedText,
  type PickedGroup,
} from "../gui/surfaces-model.js";
import type { SurfaceSettings } from "../settings/display.js";
import { createToasts } from "../tui/toasts.js";
import { listenForTurns } from "../tui/turn-events.js";
import { columnsOf, sliceColumns, truncateColumns } from "../view/columns.js";
import type { Editors } from "./controls.js";
import type { QuotaDialog } from "./dialog.js";
import { topQuota, watchHeaderProvider } from "./header.js";
import type { RuneProps, RuneServices, RuneContext, RuneView } from "./host-types.js";
import { details } from "./rows.js";
import { type Scope, type localEvents } from "./rpc-transport.js";
import type { SettingsState } from "./settings-state.js";
import { renderPage } from "./settings.js";
import { ui, panelColors } from "./theme.js";

export type Screen = Scope & {
  key: string;
  version: string;
  settings: SurfaceSettings;
  preferences: SettingsState;
  dialog: QuotaDialog;
  open(tab?: "limits" | "cost" | "tokens", source?: "header"): void;
  refresh(): void;
  testToast(description: string, seconds: number): void;
  activity: "idle" | "refreshing";
} & (
    | { state: "loading"; message: string; snapshot?: undefined }
    | { state: "error"; message: string; snapshot?: QuotaSnapshot }
    | { state: "ready"; message?: undefined; snapshot: QuotaSnapshot }
  );

export type Desktop = {
  narrowPanel: ReturnType<RuneServices["Store"]["Value"]>;
  refreshOnOpen: ReturnType<RuneServices["Store"]["Value"]>;
  menus: RuneServices["Menu"];
  ctx: RuneContext;
  layout: RuneServices["Layout"];
  current(props?: RuneProps): Screen | undefined;
};

// Keep a selected window and its complete number in the capsule. The title
// carries the full name, account, reset and forecast even for a long label.
function accountLabel(group: PickedGroup, groups: PickedGroup[]) {
  function candidates(account: string) {
    return [
      account,
      ...account
        .split(/[-_.@ ]+/u)
        .reverse()
        .map((part) => sliceColumns(part, 5)),
      Array.from(account).slice(-5).join(""),
    ].map((part) => truncateColumns(part, 5));
  }
  const siblings = groups.filter((g) => g.providerId === group.providerId && g.account);
  const taken = new Set(
    siblings.filter((g) => g.id !== group.id).flatMap((g) => candidates(g.account!)),
  );
  for (const label of candidates(group.account ?? "")) {
    if (label && !taken.has(label) && !/^#\d+$/u.test(label)) return label;
  }
  // Short titles bypass abbreviation. Reserve their literal account names before
  // assigning each sibling its ordinal among the remaining fallback labels.
  const reserved = new Set(siblings.map((g) => g.account));
  let number = 0;
  for (const sibling of siblings) {
    let label: string;
    do {
      number++;
      label = number <= 9999 ? "#" + number : number.toString(36).padStart(5, "0");
    } while (reserved.has(label));
    if (sibling.id === group.id) return label;
  }
  return "";
}

function pillLabel(group: PickedGroup, groups: PickedGroup[]) {
  const { row } = group;
  const name = truncateColumns(row?.name ?? "", 7);
  const budget = Math.max(11, 26 - columnsOf(name) - columnsOf(row?.value ?? ""));
  const title =
    group.account && group.title !== group.name && columnsOf(group.title) > budget
      ? truncateColumns(group.name, Math.max(3, budget - 8)) +
        " (" +
        accountLabel(group, groups) +
        ")"
      : truncateColumns(group.title, budget);
  if (row?.percent === undefined)
    return truncateColumns(pickedText({ ...group, title }, en["panel.notChecked"]), 26);
  return pickedText(
    { ...group, title, row: { ...row, name, pace: undefined } },
    en["panel.notChecked"],
    true,
  );
}

const panelId = "quota-panel";
export function headerPanel(ctx: RuneContext) {
  const host = ctx.AddPopover && ctx.GetService("Popover");
  const menu = host && ctx.GetService("Menu");
  // A second plugin popover would replace the panel. Use the host's separate
  // menu layer inside it, retaining the custom lists on the other surfaces.
  if (!host || !menu?.OpenAsync) return;
  return {
    menu,
    visible: () => host.IsOpen(panelId),
    close: () => host.Close(),
    open: () =>
      host.Open({
        id: panelId,
        anchorKey: "quota-header",
        triggerKey: "quota-header",
        side: "bottom",
        align: "end",
        gap: 5,
      }),
  };
}

export function addSurfaces(
  desktop: Desktop,
  editors: Editors,
  anchor: ReturnType<typeof headerPanel>,
) {
  const { ctx, current, layout } = desktop;
  let headerSlot: ReturnType<typeof ctx.AddSlot>;
  const selectedProvider = watchHeaderProvider(ctx, () => headerSlot?.Refresh());
  const open = () => current()?.open();
  function settings() {
    const screen = current();
    if (!screen) return;
    screen.dialog.settings(true);
    const host = ctx.GetService("Dialog");
    if (!anchor?.visible() && !host.IsOpen("quota")) host.Open("quota");
  }
  const i18n = ctx.GetService("I18n");
  let headerCompact = false;
  let windowWidth: number | undefined;
  let resize = 0;
  function renderPanel(view: RuneView, anchored: boolean) {
    const screen = current();
    if (!screen) return null;
    // Rune's tall frame is 480 points wide, with 16-point margins on narrow windows.
    const available = windowWidth
      ? Math.max(160, Math.min(480, windowWidth - 32))
      : layout.Narrow()
        ? 320
        : headerCompact
          ? 428
          : 480;
    const width = desktop.narrowPanel.Get() ? Math.min(360, available) : available;
    const content = view.Memo(
      "quota-status",
      screen.version +
        ":" +
        width +
        ":" +
        resize +
        ":" +
        view.dark +
        ":" +
        view.reducedMotion +
        ":" +
        screen.dialog.version(),
      () =>
        editors.render(() =>
          screen.dialog.render(
            screen,
            width,
            i18n,
            () => renderPage(desktop, screen, editors, undefined, view.dark ?? true, width),
            () => (anchored ? anchor?.close() : ctx.GetService("Dialog").Close()),
            view,
          ),
        ),
    );
    if (anchored && content) {
      const colors = panelColors(view.dark ?? true);
      return ui.col(
        {
          key: "panel.anchor",
          w: width,
          maxH: 640,
          minH: 0,
          shrink: true,
          radius: 5,
          fill: colors.paper,
          outline: colors.edge,
          outlineWidth: 1,
          shadow: "floating",
          // Keep this key stable: only mounting the header panel should move it.
          enter: view.reducedMotion ? "none" : "fade slide-down spring:0.225:0",
          exit: view.reducedMotion ? "none" : "fade slide-up spring:0.135:0",
        },
        [content],
      );
    }
    // Commands and hosts without popovers keep the tall modal fallback.
    if (!content || width === available) return content;
    return ui.col(
      {
        key: "panel.frame",
        w: "full",
        align: "center",
        shrink: true,
        minH: 0,
        fill: panelColors(view.dark ?? true).paper,
      },
      [ui.col({ key: "panel.content", w: width, shrink: true, minH: 0 }, [content])],
    );
  }
  const floating =
    anchor &&
    ctx.AddPopover?.({
      id: panelId,
      render: (view) => renderPanel(view, true),
    });
  const dialog = ctx.AddDialog({
    id: "quota",
    title: en["window.title"],
    size: "tall",
    radius: 5,
    onDismiss() {
      const state = current()?.preferences;
      if (state?.review()) state.confirm();
    },
    render: (view) => renderPanel(view, false),
  });
  function refreshPanel() {
    if (floating && anchor?.visible()) floating.Refresh();
    else dialog.Refresh();
  }
  const contributions = [
    ctx.AddComposerPill({
      id: "quota",
      show(props) {
        const screen = current(props);
        if (!screen?.sessionID || !screen.snapshot || !composerPillShows(screen.settings))
          return null;
        const group = currentModelPick(screen.snapshot, screen.settings, Date.now());
        return group
          ? {
              label: pillLabel(group, pickedGroups(screen.snapshot, screen.settings, Date.now())),
              title: details(group),
              icon: group.error || group.row?.level === "low" ? "warning" : "status",
              tone: groupTone(group),
            }
          : null;
      },
      run: (props) => current(props)?.open(),
    }),
    (headerSlot = ctx.AddSlot({
      id: "quota",
      at: "session.header",
      order: 9,
      render(view, props) {
        if (!props.sessionId || props.active === false) return null;
        headerCompact = !!props.compact;
        const width = props.width && props.width > 0 ? Math.floor(props.width) : undefined;
        if (width !== undefined && windowWidth !== width) {
          windowWidth = width;
          // Rebuild even on a return to a cached width.
          resize++;
          if (anchor?.visible() || ctx.GetService("Dialog").IsOpen("quota")) refreshPanel();
        }
        const screen = current(props);
        if (!screen) return null;
        if (!screen.settings.statusLine.show) return null;
        const provider = selectedProvider();
        return view.Memo("quota-strip", JSON.stringify([screen.version, resize, provider]), () => {
          try {
            return topQuota(screen, view, width, provider);
          } catch {
            return topQuota({ ...screen, snapshot: undefined }, view, width, "");
          }
        });
      },
    })),
    ctx.AddCommand({
      id: "settings",
      title: `${en["command.quota"]} Settings`,
      run: settings,
    }),
    ctx.AddCommand({
      id: "usage",
      title: `${en["command.quota"]} Usage`,
      run: () => current()?.open("tokens"),
    }),
    ctx.AddCommand({ id: "quota", title: en["command.quota"], run: open }),
    ctx.AddCommand({
      id: "refresh",
      title: `${en["command.quota"]} · ${en["window.refresh"]}`,
      run: () => current()?.refresh(),
    }),
    {
      Refresh: refreshPanel,
      Withdraw() {
        floating?.Withdraw();
        dialog.Withdraw();
      },
    },
  ];
  return { refreshPanel, contributions };
}

/** Turn listeners and visible toasts follow the route. The window remembers past announcements. */
export function createWindowToasts(ctx: RuneContext) {
  const toast = ctx.GetService("Toast");
  const sessions = ctx.GetService("Sessions");
  type Route = {
    active(): boolean;
    preview: SettingsState["preview"];
  };
  let route: Route | undefined;
  const pending = new Set<() => void>();
  const toasts = createToasts({
    display: (value) => surfaceSettings(value, route?.preview()),
    show({ title, message, variant, duration }) {
      if (!route) return;
      show(
        title ?? en["toast.title"],
        message,
        duration,
        variant === "success" ? "success" : variant === "info" ? "default" : "error",
      );
    },
  });
  function show(
    title: string,
    description: string,
    duration: number,
    variant: "success" | "default" | "error",
  ) {
    const handle = toast.Show({
      title,
      description,
      actions: [
        {
          label: "Open quota",
          run() {
            if (pending.has(dismiss) && route?.active()) ctx.GetService("Dialog").Open("quota");
          },
        },
      ],
      duration: duration / 1000,
      variant,
    });
    // Desktop ignores duration and keeps error toasts until explicitly dismissed.
    const dismiss = () => {
      pending.delete(dismiss);
      clearTimeout(timer);
      handle.Dismiss();
    };
    const timer = setTimeout(dismiss, duration);
    pending.add(dismiss);
  }

  return {
    test(description: string, seconds: number) {
      show(en["toast.resetTitle"], description, seconds * 1000, "default");
    },
    notices(value: QuotaSnapshot) {
      if (!route) return;
      toasts.showResetNotices(value);
    },
    watch(
      scope: Scope,
      quota: GuiQuota,
      listen: ReturnType<typeof localEvents>,
      active: () => boolean,
      preview: SettingsState["preview"],
    ) {
      route = {
        active,
        preview,
      };
      const { directory } = scope;
      const stop = listenForTurns(
        (type, handler) =>
          listen(type, scope, (data) => {
            if (active()) handler({ data, location: { directory } });
          }),
        (id) => {
          if (id === scope.sessionID && !sessions.Routed()?.parentId)
            void quota.refresh(directory, id, "turn");
        },
      );
      return () => {
        route = undefined;
        stop();
      };
    },
    clearActive() {
      for (const dismiss of pending) dismiss();
      pending.clear();
    },
  };
}
