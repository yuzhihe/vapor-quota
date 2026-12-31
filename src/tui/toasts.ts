/** Only verified resets produce automatic quota notifications. */
import { PRODUCT_NAME } from "../brand.js";
import type { QuotaSnapshot, ResetNotice } from "../core/types.js";
import { WINDOWS } from "../core/windows.js";
import type { SurfaceSettings } from "../settings/display.js";
import { rowFacts } from "../view/row-facts.js";
import { visibleGroups, visibleRow } from "../view/select.js";
import type { Line } from "../view/text.js";
import type { DrawnToast } from "./toast-colors.js";
export const TOAST_TITLE = PRODUCT_NAME;

export type ToastOptions = {
  variant: "info" | "success" | "warning" | "error";
  title?: string;
  message: string;
  duration: number;
};
export const RESET_SAMPLE = "Example: Weekly quota reset. 100% left.";
export type ToastHost = {
  show: (toast: ToastOptions, lines?: Line[]) => DrawnToast | undefined;
  display: (snapshot?: QuotaSnapshot) => SurfaceSettings;
  previewVisible?: (visible: boolean) => void;
  now?: () => number;
};
export type Toasts = {
  showResetNotices(snapshot: QuotaSnapshot): void;
  preview(sessionID: string, intent?: "test"): void;
  closePreview(): void;
};

/** While the Toast page shows, a new copy of its preview comes this often (see above)... */
const PREVIEW_STEP_MS = 1000;
/** ...and lasts this long: past the next copy, and short once the page closes. */
const PREVIEW_COPY_MS = 3000;
/** A copy of the preview shown this long replaces it and closes right away. */
const PREVIEW_CLOSE_MS = 1;

/** The Toast page's preview while the page shows. */
type Preview = {
  toast: ToastOptions;
  lines: Line[];
  /** The copy last seen on screen. */
  shown: DrawnToast | undefined;
  /**
   * The copy shown last, until it is seen on screen: OpenCode can hold it back, or another toast
   * replaced it (see above).
   */
  next: DrawnToast | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
};

/** What a toast without a title keeps right of its text: OpenCode's close "x", 2 columns in. */
const CLOSE_ROOM = 3;

/**
 * The columns of a quota toast's text: OpenCode's toast is at most 60 columns and 6 fewer than
 * the terminal, inside a border and 2 columns of padding on each side; a toast without a title
 * has its close "x" beside the text.
 */
export function toastRoom(terminalWidth: number): number {
  return Math.min(60, terminalWidth - 6) - 6 - CLOSE_ROOM;
}

/**
 * "Weekly quota reset: Claude (work) Weekly is available again (100% left).": the row under its
 * toast name, else its label, with the percent it had at the reset in the percent words.
 * The row is the notice's account's: several accounts can share a row id. Undefined when the
 * provider no longer has the row.
 */
export function resetMessage(
  notice: ResetNotice,
  snapshot: QuotaSnapshot,
  display: SurfaceSettings,
  nowMs: number,
): string | undefined {
  const provider = snapshot.providers.find((item) => item.providerId === notice.providerId);
  const row = provider?.rows.find(
    (item) => item.id === notice.rowId && item.account === notice.account,
  );
  if (!provider || !row) return undefined;
  const item = visibleRow({ ...row, percentRemaining: notice.percentRemaining });
  const place = { words: display.words, nowMs, names: "label", percent: "words" } as const;
  const facts = rowFacts(item, { rows: [item] }, place);
  let title = notice.account ? `${provider.label} (${notice.account})` : provider.label;
  if (provider.providerId === "quota-providers" && display.words.customProviderPrefix === false) {
    // Reset notices include rows hidden from ordinary toasts. Check names across all accounts.
    const groups = visibleGroups(
      snapshot,
      { ...display, toast: { ...display.toast, hidden: [] } },
      "toast",
      { ...display.words, onlyCurrentModel: false, detail: "detailed" },
    );
    title = groups.find((group) => group.rows.some((item) => item.row === row))?.title ?? title;
  }
  return `${WINDOWS[notice.window].label} quota reset: ${title} ${facts.name} is available again (${facts.value}).`;
}

export function createToasts(host: ToastHost): Toasts {
  const now = host.now ?? Date.now;
  /** Notices from before this TUI started were news to the TUI that saw them then. */
  const startedAtMs = now();
  const shownNotices = new Set<string>();
  let preview: Preview | undefined;
  function keepPreview(open: Preview): void {
    if (preview !== open) return;
    if (open.next?.onScreen()) {
      open.shown = open.next;
      open.next = undefined;
    }
    const visible = open.shown?.onScreen() ?? false;
    host.previewVisible?.(visible);
    if (open.next === undefined) {
      if (!visible) return;
      open.next = host.show({ ...open.toast, duration: PREVIEW_COPY_MS }, open.lines);
    }
    open.timer = setTimeout(() => keepPreview(open), PREVIEW_STEP_MS);
  }

  /** Closes the Toast page's preview when it is still on screen; another toast stays. */
  function closePreview(): void {
    const open = preview;
    preview = undefined;
    if (!open) return;
    clearTimeout(open.timer);
    host.previewVisible?.(false);
    if (!open.shown?.onScreen() && !open.next?.onScreen()) return;
    host.show({ ...open.toast, duration: PREVIEW_CLOSE_MS }, open.lines);
  }
  return {
    showResetNotices(snapshot) {
      if (!snapshot.resetNotices.length) return;
      const display = host.display(snapshot);
      const messages: string[] = [];
      for (const notice of snapshot.resetNotices) {
        if (shownNotices.has(notice.id) || notice.atMs < startedAtMs) continue;
        shownNotices.add(notice.id);
        if (!display.toast.show) continue;
        const message = resetMessage(notice, snapshot, display, now());
        if (message) messages.push(message);
      }
      if (messages.length)
        host.show({
          variant: "success",
          title: "Quota available",
          message: messages.join("\n"),
          duration: display.toast.seconds * 1000,
        });
    },
    preview(_sessionID, intent) {
      const display = host.display();
      if (!display.toast.show && intent !== "test") return closePreview();
      const message = RESET_SAMPLE;
      const lines: Line[] = [{ id: "reset", segments: [{ text: message, role: "value" }] }];
      const old = preview;
      clearTimeout(old?.timer);
      const toast: ToastOptions = {
        variant: "info",
        message,
        duration: display.toast.seconds * 1000,
      };
      const open: Preview = { toast, lines, shown: undefined, next: undefined, timer: undefined };
      if (old?.shown?.onScreen() && old.next !== undefined && !old.next.onScreen()) {
        // OpenCode holds back the old preview's last copy, and would hold this toast too: the new
        // preview waits for that copy, then replaces it.
        open.shown = old.shown;
        open.next = old.next;
      } else {
        open.next = host.show(toast, lines);
      }
      preview = open;
      // Inside a Solid update OpenCode draws the toast only when the update ends: after this call.
      queueMicrotask(() => keepPreview(open));
    },

    closePreview,
  };
}
