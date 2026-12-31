import type { GuiQuota } from "../client/gui-bridge.js";
import { isRpcUnavailable, rpcErrorMessage } from "../client/quota-client.js";
import {
  createSettingsDraft,
  settingsShape,
  type SettingsDraft,
} from "../client/settings-draft.js";
import { t } from "../gui/i18n.js";
import { createHostSignalFactory } from "../lib/signal.js";
import type { QuotaRpcSettingsOutput, QuotaRpcSettingsSchemaOutput } from "../rpc.js";

type Page =
  | { state: "idle" }
  | { state: "loading"; id: number }
  | { state: "error"; message: string }
  | { state: "ready"; schema: QuotaRpcSettingsSchemaOutput; draft: SettingsDraft };
type Action =
  | { state: "idle" }
  | { state: "saving" }
  | { state: "success" | "error"; message: string };
type Reading =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; text: string };

// A page lives with its quota watch, independent of how often Desktop renders its
// header and body. A snapshot arriving during the draft's read wins over that read.
export function createSettingsPageState(
  data: GuiQuota,
  refresh = () => {},
  active = () => true,
  sessionID?: string,
) {
  let page: Page = { state: "idle" };
  let action: Action = { state: "idle" };
  let draft: SettingsDraft | undefined;
  let offered: QuotaRpcSettingsOutput | undefined;
  let request = 0;
  let section: string | undefined;
  let search: string | undefined;
  let providerTarget: string | undefined;
  let expandedProvider: string | undefined;
  let review: { key: string; fingerprint?: string } | undefined;
  const tests = new Map<string, { fingerprint: string; result: Action }>();
  function currentProvider(id: string, fingerprint: string) {
    return (
      active() &&
      draft?.customOn(id) &&
      draft
        .saved()
        ?.custom.some(
          (entry) => entry.id === id && entry.enabled && entry.fingerprint === fingerprint,
        )
    );
  }
  const invalid = new Map<string, string>();
  const info: Record<"status" | "notices", Reading> = {
    status: { state: "loading" },
    notices: { state: "loading" },
  };
  const update = () => {
    if (active()) refresh();
  };
  function set(next: Action) {
    action = next;
    update();
  }
  async function read(key: keyof typeof info, id: number) {
    let reading: Reading;
    try {
      const text =
        key === "status"
          ? await data.status(sessionID)
          : (await data.notices())
              .map((n) => [n.message, n.url].filter(Boolean).join(" "))
              .join("\n") || t("plugin.noNotices");
      reading = { state: "ready", text };
    } catch (error) {
      reading = {
        state: "error",
        message: t("plugin.loadFailed", { message: rpcErrorMessage(error) }),
      };
    }
    if (active() && request === id) {
      info[key] = reading;
      update();
    }
  }
  async function load() {
    if (!active() || page.state === "loading" || action.state === "saving") return;
    const id = ++request;
    page = { state: "loading", id };
    update();
    try {
      const schema = await data.settingsSchema();
      if (!active() || id !== request) return;
      const shape = settingsShape(schema.rules);
      if (draft) draft.reshape(shape);
      else draft = createSettingsDraft(createHostSignalFactory(update), data, shape);
      await draft.load();
      if (!active() || id !== request) return;
      page = { state: "ready", draft, schema };
      for (const key of ["status", "notices"] as const) {
        info[key] = { state: "loading" };
        void read(key, id);
      }
    } catch (error) {
      if (!active() || id !== request) return;
      page = {
        state: "error",
        message: isRpcUnavailable(error)
          ? t("settings.unavailable")
          : t("settings.error", { message: rpcErrorMessage(error) }),
      };
    }
    update();
  }
  async function save() {
    if (!active() || page.state !== "ready" || action.state === "saving") return;
    if (!page.draft.dirty()) return;
    set({ state: "saving" });
    try {
      // A second edit during a write survives as a new patch in the draft.
      do {
        await page.draft.save();
      } while (active() && page.draft.dirty());
      if (active()) set({ state: "idle" });
    } catch (error) {
      // A rejected, replaced provider already reverted its switch. Keep its review warning.
      if (page.draft.dirty()) page.draft.discard();
      if (active())
        set({
          state: "error",
          message: t("settings.saveFailed", { message: rpcErrorMessage(error) }),
        });
    }
  }
  let prices: Action = { state: "idle" };
  return {
    load,
    save,
    invalid,
    info,
    page: () => page,
    action: () => action,
    draft: () => draft,
    prices: () => prices,
    providerTest(id: string, fingerprint: string) {
      const test = tests.get(id);
      return test?.fingerprint === fingerprint ? test.result : undefined;
    },
    async testProvider(id: string, fingerprint: string) {
      if (!currentProvider(id, fingerprint) || tests.get(id)?.result.state === "saving") return;
      const pending = { fingerprint, result: { state: "saving" } as Action };
      tests.set(id, pending);
      update();
      try {
        const { ok, message } = await data.testProvider({ id, fingerprint });
        pending.result = { state: ok ? "success" : "error", message };
      } catch {
        pending.result = {
          state: "error",
          message: "Test unavailable. Check the quota server and try again.",
        };
      }
      if (tests.get(id) !== pending) return;
      if (!currentProvider(id, fingerprint)) tests.delete(id);
      update();
    },
    review: () => review,
    confirm(next?: typeof review) {
      review = next;
      update();
    },
    providerDetails(target?: string, match?: string) {
      if (target !== providerTarget && match) expandedProvider = match;
      providerTarget = target;
      return expandedProvider;
    },
    toggleProviderDetails(id: string) {
      if (!active()) return;
      review = undefined;
      expandedProvider = expandedProvider === id ? undefined : id;
      update();
    },
    async download() {
      if (!active() || prices.state === "saving") return;
      prices = { state: "saving" };
      update();
      try {
        const result = await data.downloadPrices();
        if (active()) prices = { state: result.ok ? "success" : "error", message: result.message };
      } catch (error) {
        if (active()) prices = { state: "error", message: rpcErrorMessage(error) };
      }
      update();
    },
    receive(next: QuotaRpcSettingsOutput) {
      if (!active() || next === offered) return;
      offered = next;
      draft?.receive(next);
      for (const [id, test] of tests) {
        if (!currentProvider(id, test.fingerprint)) tests.delete(id);
      }
    },
    section(target?: string, match?: string) {
      if (target && search !== target && match) section = match;
      search = target;
      return section;
    },
    toggleSection(id: string) {
      if (!active()) return;
      review = undefined;
      section = section === id ? undefined : id;
      update();
    },
    preview() {
      return draft?.saved()?.values;
    },
    edit(change: () => void) {
      if (!active() || page.state !== "ready") return;
      if (action.state !== "saving") action = { state: "idle" };
      change();
      void save();
      update();
    },
  };
}
export type SettingsState = ReturnType<typeof createSettingsPageState>;
