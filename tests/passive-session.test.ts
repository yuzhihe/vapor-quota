import { expect, it, vi } from "vite-plus/test";
import { listenForLimits, passiveAccounts } from "../src/core/passive-session.js";
import { loadProviderSource, observationProvider } from "../src/core/provider-source.js";
import { createQuotaStore } from "../src/core/store.js";
import { displayOf, limitCards } from "../src/gui/limits-model.js";
import { currentModelPick } from "../src/gui/surfaces-model.js";
import { createIntegrationCredentialSource } from "../src/lib/opencode-auth.js";
import { requiresExplicitRefresh } from "../src/lib/quota-providers.js";
import { resolveQuotaResetRetryDelayMs } from "../src/lib/quota-retry-wait.js";
import { defaultSettings } from "../src/settings/index.js";
import { limitsLines } from "../src/tui/window/limits.js";
import { lineText } from "../src/view/text.js";
import { answer, percentRow } from "./helpers/fake-answers.js";
import { useOpencodeFolders } from "./helpers/opencode-folders.js";

const folders = useOpencodeFolders();

it("guards custom subscription endpoints without matching unrelated hosts", () => {
  const guarded = (host: string) =>
    requiresExplicitRefresh({
      mode: "remote-api",
      url: `https://${host}/usage`,
    } as never);
  for (const host of ["chatgpt.com", "api.openai.com.", "platform.claude.com", "api.anthropic.com"])
    expect(guarded(host)).toBe(true);
  expect(guarded("anotheropenai.com")).toBe(false);
});

async function setup() {
  let now = 1_800_000_000_000;
  const account = (id: string) => ({ type: "credential", method: "oauth", label: id, id });
  const a = account("Alice"),
    b = account("Bob"),
    c = account("Claude");
  let selected = a;
  const resolve = vi.fn(async () => ({ type: "oauth", access: "mock" }));
  const active = vi.fn(async (id: string) => (id === "openai" ? selected : c));
  const integration = {
    list: async () => ({
      data: [
        { id: "openai", connections: [a, b] },
        { id: "anthropic", connections: [c] },
      ],
    }),
    connection: { active, resolve },
  } as never;
  const credentials = createIntegrationCredentialSource(integration, true);
  const read = (id: string) => credentials.readRows({ integrationIds: [id], methods: ["oauth"] });
  const fetch = vi.fn(async (id: string) => {
    const logins = await read(id);
    return answer(
      ...logins.map((row) => ({
        name: `[${row.label}]`,
        login: row.id,
        rows: [percentRow("five_hour", "5h", 42, { window: "five_hour" })],
      })),
    );
  });
  const settings = defaultSettings();
  const host = {
    listProviderIds: async () => ["openai", "anthropic"],
    workspaceRoot: folders.root,
    locationDirectory: folders.root,
    settings: () => ({ path: "", exists: true, settings, issues: [], fromFile: [], notRead: [] }),
    passiveAccounts: (only?: string) => passiveAccounts(integration, only),
    providers: () =>
      ["openai", "anthropic"].map((id) => ({
        id,
        isAvailable: async () => {
          throw Error("Unexpected probe");
        },
        cachePolicy: { kind: "account-neutral" as const },
        fetch: () => fetch(id),
        matchesCurrentModel: () => true,
      })),
  };
  const store = createQuotaStore({
    observationProvider: (id) => observationProvider(host, id),
    file: null,
    now: () => now,
    manualOnly: () => true,
    source: (model) => loadProviderSource(host, model),
  });
  const hooks = new Map<string, (data: object) => Promise<void>>();
  const invalidate = await listenForLimits(
    {
      integration,
      session: {
        hook(
          name: string,
          callback: (data: object) => Promise<void>,
          filter: { providerID: string },
        ) {
          hooks.set(filter.providerID + name, callback);
        },
      },
    } as never,
    store,
    (id) => !settings.providers.off.includes(id),
  );
  const send = (name: string, data: object = {}) => hooks.get(name)!({ sessionID: "s", ...data });
  async function request(id = "openai") {
    const request = {};
    await send(id + "http.request", { request });
    return (values: Record<string, string>) =>
      send(id + "http.response", {
        request,
        response: { headers: { get: (key: string) => values[key] ?? null } },
      });
  }
  const rows = async (id = "openai") =>
    (await store.snapshot()).providers.find((p) => p.providerId === id)!.rows;
  return {
    request,
    rows,
    fetch,
    resolve,
    store,
    read,
    send,
    settings,
    active,
    settingsChanged: () => invalidate(true),
    tick: () => {
      now += 61_000;
    },
    switchAccount: () => {
      selected = selected === a ? b : a;
      invalidate();
      store.invalidateIdentity();
    },
  };
}

const five = (used: number, reset = 1800000060) => ({
  "x-codex-primary-window-minutes": "300",
  "x-codex-primary-used-percent": String(used),
  "x-codex-primary-reset-at": String(reset),
});

it("lists waiting accounts in Limits without probing them or borrowing another login's quota", async () => {
  const h = await setup();
  try {
    const snapshot = async () => ({
      ...(await h.store.snapshot()),
      currentModelProviderIds: ["openai"],
    });
    const cards = async () => {
      const data = await snapshot();
      return limitCards(data, displayOf(data), Date.now(), "openai");
    };
    expect(
      (await snapshot()).providers.find((p) => p.providerId === "openai")?.pendingAccounts,
    ).toStrictEqual([
      { label: "Alice", active: true },
      { label: "Bob", active: false },
    ]);
    expect(await cards()).toMatchObject([
      { account: "Alice", current: true, pending: true, rows: [] },
      { account: "Bob", current: false, pending: true, rows: [] },
    ]);
    expect(await h.rows()).toEqual([]);
    await (
      await h.request()
    )(five(30));
    await vi.waitFor(async () => expect((await cards())[0]?.rows[0]?.percent).toBe(70));
    h.switchAccount();
    const [bob, alice] = await cards();
    expect(bob).toMatchObject({ account: "Bob", current: true, pending: true, rows: [] });
    expect(bob).not.toHaveProperty("checked");
    expect(alice).toMatchObject({ account: "Alice", current: false, rows: [{ percent: 70 }] });
    const data = await snapshot();
    expect(currentModelPick(data, h.settings, Date.now())?.row).toBeUndefined();
    const text = limitsLines({ snapshot: data, display: h.settings, width: 120, nowMs: Date.now() })
      .map(lineText)
      .join("\n");
    expect(text).toMatch(/Bob.*current\n\s*Waiting for quota data/);
    await (
      await h.request()
    )(five(60));
    await vi.waitFor(async () =>
      expect(await cards()).toMatchObject([
        { account: "Bob", current: true, rows: [{ percent: 40 }] },
        { account: "Alice", current: false, rows: [{ percent: 70 }] },
      ]),
    );
    expect((await snapshot()).providers.find((p) => p.providerId === "openai")).not.toHaveProperty(
      "pendingAccounts",
    );
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.resolve).not.toHaveBeenCalled();
  } finally {
    await h.store.dispose();
  }
});

it("a response never probes other providers, and disabled providers ignore late data", async () => {
  const h = await setup();
  try {
    await (
      await h.request()
    )(five(30));
    // The response hook returns after 100 ms. The first Windows identity check can
    // still be verifying the key directory when the test starts reading snapshots.
    await vi.waitFor(async () => expect((await h.rows())[0]?.percentRemaining).toBe(70), {
      timeout: 15_000,
    });
    // The host validates JSON before serializing the RPC response and changed events.
    const rows = await h.rows();
    expect(rows).toStrictEqual(JSON.parse(JSON.stringify(rows)));
    h.active.mockClear();
    await (
      await h.request()
    )(five(30));
    expect(h.active.mock.calls.every(([id]) => id === "openai")).toBe(true);
    const respond = await h.request();
    const delayed = await h.request();
    await h.send("openaiexperimental.ws.handshake");
    h.settings.providers.off.push("openai");
    h.settingsChanged();
    await respond(five(99));
    h.settings.providers.off.length = 0;
    h.settingsChanged();
    await delayed(five(98));
    await h.send("openaiexperimental.ws.receive", {
      frame: JSON.stringify({
        type: "codex.rate_limits",
        rate_limits: { primary: { window_minutes: 300, used_percent: 95 } },
      }),
    });
    expect(await h.rows()).toMatchObject([{ percentRemaining: 70 }]);
    await (
      await h.request()
    )(five(42));
    expect(await h.rows()).toMatchObject([{ percentRemaining: 58 }]);
  } finally {
    await h.store.dispose();
  }
});

it("a delayed account lookup cannot replace a newer measurement in the same millisecond", async () => {
  const h = await setup();
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  try {
    const first = await h.request();
    h.active.mockImplementationOnce(async () => {
      started.resolve();
      await gate.promise;
      return { type: "credential", method: "oauth", id: "Alice", label: "Alice" };
    });
    const delayed = first(five(12));
    await started.promise;
    await (
      await h.request()
    )(five(53));
    await vi.waitFor(async () => expect((await h.rows())[0]?.percentRemaining).toBe(47));
    gate.resolve();
    await delayed;
    expect((await h.rows())[0]?.percentRemaining).toBe(47);
  } finally {
    gate.resolve();
    await h.store.dispose();
  }
});

it("a slow manual response fills missing periods without rolling back a newer observation", async () => {
  const h = await setup();
  const gate = Promise.withResolvers<void>();
  try {
    h.fetch.mockImplementationOnce(async () => {
      await gate.promise;
      return answer({
        name: "OpenAI",
        login: "Alice",
        rows: [
          percentRow("five_hour", "5h", 95, { window: "five_hour" }),
          percentRow("weekly", "Weekly", 90, { window: "week" }),
        ],
      });
    });
    const pending = h.store.refresh({ reason: "manual", providerIds: ["openai"] });
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
    await (
      await h.request()
    )(five(50));
    gate.resolve();
    await pending;
    expect((await h.rows()).map((row) => row.percentRemaining).sort()).toEqual([50, 90]);
  } finally {
    gate.resolve();
    await h.store.dispose();
  }
});

it("does not resolve protected credentials except for the provider explicitly refreshed", async () => {
  const h = await setup();
  try {
    await h.store.snapshot();
    h.store.settingsChanged({ recheck: true });
    for (const reason of ["poll", "retry", "turn"] as const) await h.store.refresh({ reason });
    await h.read("openai");
    await h.read("anthropic");
    expect(h.resolve).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
    await h.store.refresh({ reason: "manual", providerIds: ["openai"] });
    expect(h.fetch).toHaveBeenCalledExactlyOnceWith("openai");
    expect(h.resolve).toHaveBeenCalledTimes(2);
    await (
      await h.request()
    )(five(30));
    expect(
      (await h.rows()).map((row) => [row.account, row.activeLogin, row.percentRemaining]),
    ).toEqual([
      ["Alice", true, 70],
      ["Bob", false, 42],
    ]);
  } finally {
    await h.store.dispose();
  }
});

it("isolates switched accounts, rejects late replies and confirms resets only on another response", async () => {
  const h = await setup();
  try {
    await (
      await h.request()
    )(five(99));
    const late = await h.request();
    await h.send("openaiexperimental.ws.handshake");
    h.switchAccount();
    await late(five(25));
    const frame = JSON.stringify({
      type: "codex.rate_limits",
      rate_limits: {
        secondary: { window_minutes: 10080, used_percent: 33 },
      },
    });
    await h.send("openaiexperimental.ws.receive", { frame });
    expect(await h.rows()).toMatchObject([{ account: "Alice", percentRemaining: 1 }]);
    const inactive = await h.store.snapshot();
    inactive.currentModelProviderIds = ["openai"];
    expect(currentModelPick(inactive, h.settings, Date.now())?.row).toBeUndefined();
    await (
      await h.request()
    )(five(50));
    h.switchAccount();
    await h.send("openaiexperimental.ws.handshake");
    await h.send("openaiexperimental.ws.receive", { frame });
    expect(await h.rows()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ account: "Alice", activeLogin: true, percentRemaining: 67 }),
        expect.objectContaining({ account: "Alice", activeLogin: true, percentRemaining: 1 }),
        expect.objectContaining({ account: "Bob", activeLogin: false, percentRemaining: 50 }),
      ]),
    );
    h.tick();
    expect((await h.store.snapshot()).resetNotices).toHaveLength(0);
    await (
      await h.request()
    )(five(2, 1800018060));
    expect((await h.store.snapshot()).resetNotices).toHaveLength(1);
    await late(five(99));
    await (
      await h.request()
    )(five(100));
    expect(
      (await h.rows()).find((row) => row.activeLogin && row.window === "five_hour")
        ?.percentRemaining,
    ).toBe(98);
    await (
      await h.request("anthropic")
    )({ "anthropic-ratelimit-unified-5h-utilization": "0.45" });
    expect(await h.rows("anthropic")).toMatchObject([{ percentRemaining: 55 }]);
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.resolve).not.toHaveBeenCalled();
  } finally {
    await h.store.dispose();
  }
});

it("a recent 429 only schedules a reset retry for the active login", async () => {
  const h = await setup();
  const time = vi.spyOn(Date, "now").mockReturnValue(1800000000000);
  try {
    await (
      await h.request()
    )(five(100));
    const retry = () =>
      resolveQuotaResetRetryDelayMs(
        {
          store: {
            refresh: async () => ({
              ...(await h.store.snapshot()),
              currentModelProviderIds: ["openai"],
            }),
          },
          loadSettings: async () => ({ waitForQuotaReset: true }),
        },
        { error: { type: "provider.rate-limit" }, model: { providerID: "openai", id: "model" } },
      );
    expect(await retry()).toBe(120000);
    h.switchAccount();
    expect(await retry()).toBeUndefined();
    h.switchAccount();
    time.mockReturnValue(1800000061000);
    expect(await retry()).toBeUndefined();
    expect(h.fetch).not.toHaveBeenCalled();
  } finally {
    time.mockRestore();
    await h.store.dispose();
  }
});

it("keeps one reset notice when a manual response adds a plan to the owner label", async () => {
  const h = await setup();
  try {
    await (
      await h.request()
    )(five(100));
    h.tick();
    h.fetch.mockImplementation(async () =>
      answer({
        name: "[Alice] (Plus)",
        login: "Alice",
        rows: [
          percentRow("five_hour", "5h", 97, {
            window: "five_hour",
            resetsAt: new Date(1800018060000).toISOString(),
          }),
        ],
      }),
    );
    const snapshot = await h.store.refresh({ reason: "manual", providerIds: ["openai"] });
    expect(snapshot.resetNotices).toHaveLength(1);
    await (
      await h.request()
    )(five(5, 1800018060));
    expect(await h.rows()).toMatchObject([{ account: "Alice (Plus)", activeLogin: true }]);
    await h.send("openaiexperimental.ws.handshake");
    await h.send("openaiexperimental.ws.receive", {
      frame: JSON.stringify({
        type: "codex.rate_limits",
        rate_limits: { secondary: { window_minutes: 10080, used_percent: 15 } },
      }),
    });
    expect((await h.rows()).map((row) => row.account)).toEqual(["Alice (Plus)", "Alice (Plus)"]);
    expect((await h.store.snapshot()).resetNotices).toHaveLength(1);
  } finally {
    await h.store.dispose();
  }
});
