import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { version } from "../package.json";
import type { QuotaSnapshot } from "../src/core/types.js";
import { SETTINGS_SCHEMA } from "../src/settings/schema.js";
import { RESET_SAMPLE } from "../src/tui/toasts.js";
import { providerSnapshot, quotaRow } from "./helpers/fake-answers.js";
import {
  answer,
  changed,
  first,
  host,
  keyed,
  named,
  nodes,
  props,
  settle,
  type Tree,
} from "./helpers/rune-host.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("shipped Rune window in a restricted VM", () => {
  it("aligns balance, share and spending with the quota grid under their own captions", async () => {
    const snapshot = answer("OpenAI");
    const account = "My gateway";
    const unit = { kind: "currency" as const, code: "USD" };
    snapshot.customRowProviders = { "quota-providers.custom.credits.": "vercel" };
    snapshot.providers.push(
      providerSnapshot("quota-providers", "Custom providers", [
        quotaRow("quota-providers.custom.credits.Balance", {
          account,
          type: "balance",
          label: "Balance",
          text: "$4.93",
          remaining: { decimal: "4.93", unit },
          used: { decimal: "0.07", unit },
        }),
        quotaRow("quota-providers.custom.credits.Spend", {
          account,
          type: "usage",
          label: "Total spent",
          text: "$0.07",
        }),
      ]),
    );
    const h = await loaded(snapshot);
    for (const width of [480, 360, 320, 288]) {
      h.strip({ ...props, width: width + 32 });
      const section = keyed(h.status(), "provider.quota-providers.custom.credits.");
      expect(JSON.stringify(section)).toContain("quota-vercel");
      expect(keyed(section, "meter").label).toContain("98.6% of balance plus total spent");
      const labels = nodes(section).map((n) => n.text);
      expect(labels).toEqual(
        expect.arrayContaining([account, "Balance", "$4.93", "98.6%", "Total spent", "$0.07"]),
      );
      expect(labels).not.toContain("Resets in");
      expect(labels).not.toContain("Remaining");
      const cell = (label: string) => nodes(section).find((n) => n.text === label)!;
      expect(cell("Amount")).toMatchObject({ textAlign: "end", w: cell("$4.93").w });
      expect(cell("Share")).toMatchObject({ textAlign: "end", w: cell("98.6%").w });
      expect(cell("$0.07").textAlign).toBe("end");
      const meter = keyed(section, "meter");
      const line = nodes(section).find((n) => n.children?.includes(meter))!;
      expect(line.children?.slice(-2).map((n) => n.text)).toEqual(["98.6%", "$4.93"]);
      expect(meter.h).toBe(8);
    }
    h.dispose();
  });

  it("keeps the balance label next to the reading age and handles long amounts or missing spend", async () => {
    const unit = { kind: "currency" as const, code: "USD" };
    for (const [amount, missing] of [
      ["4.63", false],
      ["4.63", true],
      ["1234567.89", false],
    ] as const) {
      const snapshot = answer("OpenAI");
      snapshot.customRowProviders = { "quota-providers.custom.credits.": "vercel" };
      snapshot.providers.push(
        providerSnapshot(
          "quota-providers",
          "Custom providers",
          [
            quotaRow("quota-providers.custom.credits.Balance", {
              account: "Vercel AI Gateway",
              type: "balance",
              label: "Balance",
              text: "$" + amount,
              remaining: { decimal: amount, unit },
              used: missing ? undefined : { decimal: "0.37", unit },
            }),
            quotaRow("quota-providers.custom.credits.Spend", {
              account: "Vercel AI Gateway",
              type: "usage",
              label: "Total spent",
              text: "$0.37",
            }),
          ],
          { okAtMs: Date.now() - 120_000 },
        ),
      );
      const h = await loaded(snapshot);
      h.strip({ ...props, width: 392 });
      const section = keyed(h.status(), "provider.quota-providers.custom.credits.");
      expect(nodes(section).filter((n) => n.text === "Balance")).toHaveLength(1);
      expect(keyed(section, "age").text).toBe("2m ago");
      expect(named(section, "$" + amount)).toBeDefined();
      if (missing) {
        expect(nodes(section).some((n) => n.text === "Share")).toBe(false);
        expect(nodes(section).some((n) => n.key === "meter")).toBe(false);
      } else {
        expect(named(keyed(section, "identity"), "Balance")).toBeDefined();
        expect(keyed(section, "meter").w).toBe(amount.length > 6 ? 318 : 175);
      }
      h.dispose();
    }
  });

  it("gives each custom quota source its own Limits heading and filter", async () => {
    const snapshot = answer("OpenAI");
    const name = "Vercel AI Gateway";
    snapshot.providers.push(
      providerSnapshot("quota-providers", "Custom providers", [
        quotaRow("vercel.balance", { account: name, label: "Balance" }),
        quotaRow("vercel.used", { account: name, label: "Spend" }),
        quotaRow("team.balance", { account: "Team", label: "Team credit" }),
      ]),
    );
    const h = await loaded(snapshot);
    const tree = h.status();
    const vercel = keyed(tree, "provider.custom:" + name);
    expect(nodes(vercel).filter((node) => node.text === name)).toHaveLength(1);
    expect(JSON.stringify(vercel)).not.toContain("Team credit");
    expect(named(keyed(tree, "provider.custom:Team"), "Team")).toBeDefined();
    expect(JSON.stringify(tree)).not.toContain("Custom providers");
    keyed(tree, "filter.provider").onChange!({ value: "custom:" + name });
    expect(keyed(h.status(), "provider.custom:" + name)).toBeDefined();
    expect(nodes(h.status()).some((node) => node.key === "provider.custom:Team")).toBe(false);
    h.dispose();
  });

  it("keeps reading ages centered and styles only confirmed plan suffixes separately", async () => {
    const snapshot = answer("OpenAI");
    const provider = snapshot.providers[0];
    provider.okAtMs = Date.now();
    provider.rows = [
      quotaRow("openai.5h", {
        account: "alex@studio.example (Plus)",
        accountWithoutPlan: "alex@studio.example",
        window: "five_hour",
        resetsAt: new Date(Date.now() + 3600000).toISOString(),
        percentRemaining: 29,
        label: "5h",
      }),
    ];
    provider.pendingAccounts = [{ label: "Work (test)", active: false }];
    const h = await loaded(snapshot);
    for (const [width, pad, inset, meter] of [
      [480, 16, 13, 219],
      [441, 16, 13, 180],
      [440, 13, 11, 220],
      [360, 11, 10, 150],
      [328, 11, 10, 118],
      [288, 11, 10, 95],
    ]) {
      h.strip({ ...props, width: width + 32 });
      const section = keyed(h.status(), "provider.openai");
      expect(section.px).toBe(pad);
      const card = section.children![1];
      expect(card.px).toBe(inset);
      expect(named(card, "alex@studio.example").size).toBe(13);
      expect(named(card, "(Plus)").size).toBe(12);
      const age = named(card, "just now");
      expect(age.pin!.left + Number(age.w) / 2 + pad + inset).toBe(width / 2);
      expect(keyed(card, "meter")).toMatchObject({ w: meter, h: 8 });
      expect(
        nodes(keyed(card, "meter")).some((n) => (n.fill as { hex?: string })?.hex === "#C28C63"),
      ).toBe(true);
      expect(named(section, "Work (test)").size).toBe(13);
      if (width <= 360) expect(keyed(card, "reading")).toBeDefined();
    }
    h.dispose();
  });
  it("keeps a waiting login visible without marking both accounts current", async () => {
    const snapshot = answer("OpenAI");
    const provider = snapshot.providers[0];
    provider.tracksActiveLogin = true;
    provider.rows[0].account = "Work";
    provider.rows[0].activeLogin = true;
    provider.pendingAccounts = [{ label: "Personal", active: false }];
    const h = await loaded(snapshot);
    const dialog = h.status();
    expect(named(dialog, "Work")).toBeDefined();
    expect(named(dialog, "Personal")).toBeDefined();
    expect(named(dialog, "Waiting for quota data")).toBeDefined();
    expect(nodes(dialog).filter((node) => node.text === "Current")).toHaveLength(1);
    expect(JSON.stringify(h.strip())).not.toContain("Personal");
    expect(h.calls.map((call) => call.method)).toEqual(["snapshot"]);
    h.dispose();
  });
  it("registers native controls, opens status, and refreshes only the scoped local RPC", async () => {
    const h = host();
    expect(h.calls[0]).toMatchObject({
      id: "yuzhihe.vapor-quota",
      method: "snapshot",
      input: { sessionID: "a" },
      options: { server: "local", directory: "/one", timeout: 60 },
    });
    expect(h.bottom.at).toBe("session.header");
    expect(h.commands.quota.title).toBe("Vapor Quota");
    expect(h.dialog.title).toBe(`Vapor Quota v${version}`);
    h.commands.quota.run();
    expect(h.open).toHaveBeenCalledWith("quota");
    expect(JSON.stringify(h.status())).toContain("Asking the server");
    h.calls[0].finish(answer("Orchid", 1, { "statusLine.composerPill": true }));
    await settle();
    expect(vi.getTimerCount()).toBe(2);
    expect(JSON.stringify(h.status())).toContain("Orchid");
    expect(h.composer.show(props)?.label).toContain("74%");
    expect(keyed(h.strip()!, "quota-header").role).toBe("button");
    named(h.status(), "Refresh").onPress!();
    h.commands.refresh.run();
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]).toMatchObject({
      method: "refresh",
      input: { reason: "manual", sessionID: "a" },
      options: { server: "local", directory: "/one", timeout: 60 },
    });
    h.calls[1].finish(answer("Updated", 2));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Updated");
    expect(keyed(h.status(), "busy").children?.[0].name).toBe("quota-refresh");
    vi.advanceTimersByTime(900);
    expect(named(h.status(), "Refresh").help).toBe("Refreshed");
    h.dispose();
  });

  it("refreshes once on header open, shares pending work and refreshes again on reopen", async () => {
    const h = await loaded(answer("Orchid", 1));
    const press = () => keyed(h.strip()!, "quota-header").onPress!();
    press();
    expect(JSON.stringify(h.status())).toContain("Orchid");
    expect(h.calls[1]).toMatchObject({
      method: "refresh",
      input: { reason: "manual", sessionID: "a" },
      options: { server: "local", directory: "/one" },
    });
    h.strip({ ...props, width: 480 });
    h.commands.refresh.run();
    press();
    expect(h.open).toHaveBeenCalledTimes(1);
    // The host mock derives IsOpen from the recorded opens.
    h.open.mockClear();
    press();
    expect(h.calls).toHaveLength(2);
    h.calls[1].finish(answer("Updated", 2));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Updated");
    press();
    expect(h.calls).toHaveLength(2);
    h.open.mockClear();
    press();
    expect(h.calls.map((call) => call.method)).toEqual(["snapshot", "refresh", "refresh"]);
    h.dispose();
  });

  it("skips header refresh when Refresh on open is off, including empty readings and reopen", async () => {
    const store = new Map<string, boolean>([["refreshOnOpen", false]]);
    const h = host(first, null, "", undefined, undefined, false, store);
    const press = () => keyed(h.strip()!, "quota-header").onPress!();
    press();
    expect(h.open).toHaveBeenCalledTimes(1);
    expect(h.calls.map((call) => call.method)).toEqual(["snapshot"]);
    expect(JSON.stringify(h.status())).toContain("Asking the server");
    h.calls[0].finish(answer("Orchid", 1));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Orchid");
    h.open.mockClear();
    press();
    expect(h.calls.map((call) => call.method)).toEqual(["snapshot"]);
    h.open.mockClear();
    press();
    expect(h.calls.map((call) => call.method)).toEqual(["snapshot"]);
    named(h.status(), "Refresh").onPress!();
    expect(h.calls[1]).toMatchObject({
      method: "refresh",
      input: { reason: "manual", sessionID: "a" },
    });
    h.calls[1].finish(answer("Updated", 2));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Updated");
    h.dispose();
  });

  it("opens Limits from the optional composer and command without a provider refresh", async () => {
    const h = await loaded(answer("Orchid", 1, { "statusLine.composerPill": true }));
    const event = { type: "press", ...props };
    expect(h.panel).toBeUndefined();
    expect(h.title).toBeUndefined();
    const actions: ((press: typeof event) => void)[] = [h.composer.run, h.commands.quota.run];
    for (const run of actions) {
      run(event);
      const dialog = h.status();
      expect(keyed(dialog, "view.limits").fill).toEqual({ hex: "#232323" });
      expect(JSON.stringify(dialog)).not.toContain("[object Object]");
      expect(h.calls.map((call) => call.method)).toEqual(["snapshot"]);
    }
    expect(h.open).toHaveBeenCalledTimes(actions.length);
    h.dispose();
  });

  it("follows a remote session's server for quota, surfaces and events", async () => {
    const remote = "ssh:remote";
    const session = { ...first, serverId: remote, directory: "/private" };
    const remoteProps = { sessionId: "a", directory: "/private", server: remote };
    const h = host(session, remote);
    expect(h.calls[0]).toMatchObject({
      method: "snapshot",
      input: { sessionID: "a" },
      options: { server: remote, directory: "/private", timeout: 60 },
    });
    const snapshot = { ...answer("Remote"), sessionID: "a" };
    snapshot.providers.push(
      providerSnapshot(
        "xai",
        "Grok",
        [quotaRow("xai.week", { label: "Weekly", window: "week", percentRemaining: 61 })],
        { checkedAtMs: Date.now() },
      ),
    );
    expect(keyed(h.strip(remoteProps)!, "quota-header")).toBeDefined();
    h.calls[0].finish(snapshot);
    await settle();
    expect(JSON.stringify(h.status())).toContain("Remote");
    expect(JSON.stringify(h.status())).toContain("Grok");
    for (const server of ["local", "sidecar", "ssh:other"]) {
      expect(h.strip({ ...remoteProps, server })).toBeNull();
    }
    expect(h.strip({ ...remoteProps, directory: "/other" })).toBeNull();
    const wrong = { ...answer("Wrong", 99), sessionID: "a" };
    h.emit(
      changed,
      { snapshot: wrong, eventLocation: { directory: "/private" } },
      { serverId: "local", directory: "/private" },
    );
    expect(JSON.stringify(h.status())).not.toContain("Wrong");
    const updated = { ...answer("Updated", 2), sessionID: "a" };
    h.emit(
      changed,
      { snapshot: updated, eventLocation: { directory: "/private" } },
      { serverId: remote, directory: "/private" },
    );
    expect(JSON.stringify(h.status())).toContain("Updated");
    named(h.status(), "Refresh").onPress!();
    expect(h.calls[1]).toMatchObject({
      method: "refresh",
      input: { reason: "manual", sessionID: "a" },
      options: { server: remote, directory: "/private", timeout: 60 },
    });
    h.calls[1].finish({ ...answer("Refreshed", 3), sessionID: "a" });
    await settle();
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("follows a remote Home draft's server and composer directory", async () => {
    const remote = "http://remote:4096";
    const h = host(null, remote, "/private/draft");
    expect(h.calls[0]).toMatchObject({
      method: "snapshot",
      input: {},
      options: { server: remote, directory: "/private/draft", timeout: 60 },
    });
    h.calls[0].finish(answer("Remote Home", 1, { "statusLine.home": true }));
    await settle();
    const homeProps = { server: remote, directory: "/private/draft" };
    expect(h.strip(homeProps)).toBeNull();
    expect(JSON.stringify(h.status())).toContain("Remote Home");
    expect(h.strip({ server: "sidecar" })).toBeNull();
    expect(h.strip({ server: "local" })).toBeNull();
    h.dispose();
  });

  it("follows the selected server on Home when it changes", async () => {
    const remote = "ssh:remote";
    const localHome = { server: "local", directory: "/draft" };
    const remoteHome = { server: remote, directory: "/private/draft" };
    const h = host(null, "local", "/draft");
    expect(h.calls[0]).toMatchObject({
      method: "snapshot",
      input: {},
      options: { server: "local", directory: "/draft", timeout: 60 },
    });
    h.calls[0].finish(answer("Local Home", 1, { "statusLine.home": true }));
    await settle();
    expect(h.strip(localHome)).toBeNull();
    expect(JSON.stringify(h.status())).toContain("Local Home");
    h.select(remote, "/private/draft");
    expect(h.calls[1]).toMatchObject({
      method: "snapshot",
      input: {},
      options: { server: remote, directory: "/private/draft", timeout: 60 },
    });
    expect(h.strip(localHome)).toBeNull();
    expect(h.strip(remoteHome)).toBeNull();
    h.calls[1].finish(answer("Remote Home", 1, { "statusLine.home": true }));
    await settle();
    expect(h.strip(remoteHome)).toBeNull();
    const shownRemote = JSON.stringify(h.status());
    expect(shownRemote).toContain("Remote Home");
    expect(shownRemote).not.toContain("Local Home");
    h.select("local", "/draft");
    expect(h.calls[2]).toMatchObject({
      method: "snapshot",
      input: {},
      options: { server: "local", directory: "/draft", timeout: 60 },
    });
    expect(h.strip(localHome)).toBeNull();
    expect(h.strip(remoteHome)).toBeNull();
    h.calls[2].finish(answer("Local restored", 2, { "statusLine.home": true }));
    await settle();
    expect(h.strip(localHome)).toBeNull();
    expect(JSON.stringify(h.status())).toContain("Local restored");
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears a remote session's figures on disconnect and restores them on reconnect", async () => {
    const remote = "ssh:remote";
    const session = { ...first, serverId: remote, directory: "/private" };
    const remoteProps = { sessionId: "a", directory: "/private", server: remote };
    const h = host(session, remote);
    h.calls[0].finish({ ...answer("Remote"), sessionID: "a" });
    await settle();
    expect(JSON.stringify(h.status())).toContain("Remote");
    h.connected.emit(false);
    await settle();
    expect(h.composer.show(remoteProps)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(JSON.stringify(h.strip(remoteProps))).not.toContain("74%");
    expect(JSON.stringify(h.status())).toContain("server is offline");
    expect(JSON.stringify(h.status())).not.toContain("Remote");
    expect(h.calls).toHaveLength(1);
    // Refresh in the unavailable dialog retries with a fresh watch instead of calling the stopped client.
    named(h.status(), "Refresh").onPress!();
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]).toMatchObject({
      method: "snapshot",
      input: { sessionID: "a" },
      options: { server: remote, directory: "/private", timeout: 60 },
    });
    h.calls[1].fail({ type: "rpc.unavailable" });
    await settle();
    h.connected.emit(true);
    await settle();
    expect(h.calls).toHaveLength(3);
    expect(h.calls[2]).toMatchObject({
      method: "snapshot",
      input: { sessionID: "a" },
      options: { server: remote, directory: "/private", timeout: 60 },
    });
    h.calls[2].finish({ ...answer("Restored", 2), sessionID: "a" });
    await settle();
    expect(JSON.stringify(h.status())).toContain("Restored");
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the previous server's figures when switching between local and remote sessions", async () => {
    const remote = "ssh:remote";
    const remoteSession = { ...first, serverId: remote, directory: "/private" };
    const remoteProps = { sessionId: "a", directory: "/private", server: remote };
    const h = host();
    h.calls[0].finish(answer("Local"));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Local");
    h.route(remoteSession);
    expect(h.calls[1]).toMatchObject({
      method: "snapshot",
      input: { sessionID: "a" },
      options: { server: remote, directory: "/private", timeout: 60 },
    });
    expect(h.composer.show(remoteProps)).toBeNull();
    expect(keyed(h.strip(remoteProps)!, "quota-header")).toBeDefined();
    expect(JSON.stringify(h.status())).toContain("Asking the server");
    expect(JSON.stringify(h.status())).not.toContain("Local");
    h.emit(
      changed,
      { snapshot: answer("Local late", 5), eventLocation: { directory: "/one" } },
      { serverId: "local", directory: "/one" },
    );
    expect(JSON.stringify(h.status())).not.toContain("Local late");
    h.calls[1].finish({ ...answer("Remote"), sessionID: "a" });
    await settle();
    expect(JSON.stringify(h.status())).toContain("Remote");
    expect(JSON.stringify(h.status())).not.toContain("Local");
    h.route(first);
    expect(h.calls[2]).toMatchObject({
      method: "snapshot",
      input: { sessionID: "a" },
      options: { server: "local", directory: "/one", timeout: 60 },
    });
    expect(h.composer.show(props)).toBeNull();
    expect(keyed(h.strip(props)!, "quota-header")).toBeDefined();
    expect(JSON.stringify(h.status())).toContain("Asking the server");
    expect(JSON.stringify(h.status())).not.toContain("Remote");
    h.calls[2].finish(answer("Local again", 2));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Local again");
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("isolates the same folder path on two servers and ignores events from the other", async () => {
    const remote = "ssh:remote";
    const remoteSession = { ...first, serverId: remote };
    const remoteProps = { sessionId: "a", directory: "/one", server: remote };
    const h = host();
    h.calls[0].finish(answer("Local one"));
    await settle();
    h.route(remoteSession);
    expect(h.calls[1]).toMatchObject({
      method: "snapshot",
      options: { server: remote, directory: "/one", timeout: 60 },
    });
    h.calls[1].finish({ ...answer("Remote one"), sessionID: "a" });
    await settle();
    expect(keyed(h.strip(remoteProps)!, "quota-header").role).toBe("button");
    expect(JSON.stringify(h.status())).toContain("Remote one");
    const remoteUpdate = { ...answer("Remote event", 2), sessionID: "a" };
    h.emit(
      changed,
      { snapshot: remoteUpdate, eventLocation: { directory: "/one" } },
      { serverId: remote, directory: "/one" },
    );
    expect(JSON.stringify(h.status())).toContain("Remote event");
    h.route(first);
    expect(h.calls[2]).toMatchObject({
      method: "snapshot",
      options: { server: "local", directory: "/one", timeout: 60 },
    });
    h.calls[2].finish(answer("Local two", 2));
    await settle();
    expect(JSON.stringify(h.status())).toContain("Local two");
    h.emit(
      changed,
      {
        snapshot: { ...answer("Late remote", 3), sessionID: "a" },
        eventLocation: { directory: "/one" },
      },
      { serverId: remote, directory: "/one" },
    );
    expect(JSON.stringify(h.status())).toContain("Local two");
    expect(JSON.stringify(h.status())).not.toContain("Late remote");
    h.dispose();
  });

  it("shows a brief unavailable state when the remote server lacks a compatible plugin", async () => {
    const remote = "ssh:remote";
    const session = { ...first, serverId: remote, directory: "/private" };
    const remoteProps = { sessionId: "a", directory: "/private", server: remote };
    const h = host(session, remote);
    expect(keyed(h.strip(remoteProps)!, "quota-header")).toBeDefined();
    h.calls[0].fail({ type: "rpc.unavailable" });
    await settle();
    await vi.advanceTimersByTimeAsync(300);
    expect(h.calls).toHaveLength(2);
    h.calls[1].fail({ type: "rpc.unavailable" });
    await settle();
    await vi.advanceTimersByTimeAsync(700);
    expect(h.calls).toHaveLength(3);
    h.calls[2].fail({ type: "rpc.unavailable" });
    await settle();
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.calls).toHaveLength(4);
    h.calls[3].fail({ type: "rpc.unavailable" });
    await settle();
    expect(h.composer.show(remoteProps)).toBeNull();
    expect(JSON.stringify(h.strip(remoteProps))).not.toContain("74%");
    expect(JSON.stringify(h.status())).toContain("not loaded on this server");
    for (const call of h.calls) {
      expect(call.options).toMatchObject({ server: remote, directory: "/private", timeout: 60 });
    }
    h.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["/one", "/two"])(
    "drops out-of-order session replies after a switch to %s",
    async (directory) => {
      const h = host();
      const old = h.status();
      h.route({ ...first, id: "b", directory });
      named(old, "Refresh").onPress!();
      expect(h.calls).toHaveLength(2);
      const next = { sessionId: "b", directory };
      h.calls[1].finish({ ...answer("Second"), sessionID: "b" });
      await settle();
      h.calls[0].finish({ ...answer("Stale", 999), sessionID: "a" });
      await settle();
      expect(h.composer.show(props)).toBeNull();
      expect(h.strip()).toBeNull();
      expect(keyed(h.strip(next)!, "quota-header").role).toBe("button");
      expect(JSON.stringify(h.status())).toContain("Second");
      expect(JSON.stringify(h.status())).not.toContain("Stale");
      h.dispose();
    },
  );

  it("resets the revision on reconnect and ignores the old connection's failure", async () => {
    const h = host();
    h.calls[0].finish(answer("Before", 93));
    await settle();
    h.commands.refresh.run();
    h.connected.emit(false);
    expect(vi.getTimerCount()).toBe(0);
    h.connected.emit(true);
    h.calls[2].finish({ ...answer("After"), serverId: "restart" });
    await settle();
    h.calls[1].fail("expired transport");
    await settle();
    expect(JSON.stringify(h.status())).not.toContain("expired transport");
    expect(JSON.stringify(h.status())).toContain("After");
    h.dispose();
  });

  it("drops an old request failure when a new server announces itself before Connected", async () => {
    const h = host();
    h.calls[0].finish(answer("Before", 85));
    await settle();
    h.commands.refresh.run();
    h.emit(changed, {
      snapshot: { ...answer("After"), serverId: "replacement" },
      eventLocation: { directory: "/one" },
    });
    h.calls[1].fail("stale error");
    await settle();
    expect(JSON.stringify(h.status())).toContain("After");
    expect(JSON.stringify(h.status())).not.toContain("stale error");
    h.dispose();
  });

  it("filters exact event names, session, server and both directory fields before invalidating the dialog", async () => {
    const h = host();
    const loading = JSON.stringify(h.status());
    h.calls[0].finish(answer("Before"));
    await settle();
    const panel = JSON.stringify(h.status());
    expect(panel).not.toBe(loading);
    expect(JSON.stringify(h.status())).toBe(panel);
    const data = { snapshot: answer("Wrong", 99), eventLocation: { directory: "/one" } };
    h.emit(changed + ".other", data);
    h.emit(changed, data, { serverId: "remote" });
    h.emit(changed, data, { directory: "/two" });
    h.emit(changed, { ...data, eventLocation: { directory: "/two" } }, { directory: "/one" });
    h.emit(changed, { snapshot: data.snapshot });
    h.emit(changed, { ...data, snapshot: { ...data.snapshot, sessionID: "b" } });
    expect(JSON.stringify(h.status())).toBe(panel);
    h.emit(changed, { ...data, snapshot: answer("New", 2) });
    expect(JSON.stringify(h.status())).toContain("New");
    h.emit(changed, { snapshot: answer("Outer", 3) }, { directory: "/one" });
    expect(JSON.stringify(h.status())).toContain("Outer");
    h.emit(changed, { ...data, snapshot: { ...answer("Restart"), serverId: "next" } });
    h.emit(changed, data);
    expect(JSON.stringify(h.status())).toContain("Restart");
    h.dispose();
  });

  it("retains local providers on the way to Settings while refreshing the folder without session events", async () => {
    const app = host(first, "local", "/unrelated-draft");
    const snapshot = { ...answer("Live local"), sessionID: first.id };
    app.calls[0].finish(snapshot);
    await settle();
    app.route(null);
    expect(app.call("snapshot")).toMatchObject({
      input: {},
      options: { directory: first.directory },
    });
    expect(app.strip()).toBeNull();
    app.page();
    await settle();
    app.call("settingsSchema").reply({ rules: SETTINGS_SCHEMA, path: "/tmp/settings.jsonc" });
    await settle();
    app.call("settings").reply(snapshot.settings);
    await settle();
    expect(JSON.stringify(app.status())).toContain("Live local");
    for (const call of app.calls.slice(1)) {
      expect(call.options).toMatchObject({ server: "local", directory: first.directory });
      expect(call.input).not.toHaveProperty("sessionID");
    }
    app.emit(
      changed,
      { snapshot: { ...answer("Old session", 2), sessionID: first.id } },
      { directory: first.directory },
    );
    expect(JSON.stringify(app.status())).toContain("Live local");
    app.call("snapshot").finish(answer("Updated local", 3));
    await settle();
    expect(JSON.stringify(app.status())).toContain("Updated local");
    app.route({ ...first, id: "next", directory: "/two" });
    expect(JSON.stringify(app.status())).not.toContain("Updated local");
    expect(app.call("snapshot").options).toMatchObject({ directory: "/two" });
    app.dispose();
  });

  it("uses each server's own composer folder on initial Home", () => {
    const local = host(null, "local", "/draft");
    expect(local.call("snapshot").options).toMatchObject({
      server: "local",
      directory: "/draft",
    });
    local.dispose();
    const remote = host(null, "ssh:remote", "/private");
    expect(remote.call("snapshot").options).toMatchObject({
      server: "ssh:remote",
      directory: "/private",
    });
    remote.dispose();
  });

  it("follows a changed local Home folder after moving from a local session through remote", async () => {
    const remote = "ssh:remote";
    const h = host();
    h.calls[0].finish(answer("Local session"));
    await settle();
    h.route({ ...first, serverId: remote, directory: "/private" });
    expect(h.calls[1]).toMatchObject({
      method: "snapshot",
      options: { server: remote, directory: "/private", timeout: 60 },
    });
    h.calls[1].finish({ ...answer("Remote session"), sessionID: first.id });
    await settle();
    h.select("local", "/two");
    h.route(null);
    expect(h.calls[2]).toMatchObject({
      method: "snapshot",
      input: {},
      options: { server: "local", directory: "/two", timeout: 60 },
    });
    h.dispose();
  });

  it("reconnects when the local Home folder changes on the same server", async () => {
    const h = host(null, "local", "/one");
    expect(h.calls[0]).toMatchObject({
      method: "snapshot",
      options: { server: "local", directory: "/one", timeout: 60 },
    });
    h.select("local", "/two");
    expect(h.calls[1]).toMatchObject({
      method: "snapshot",
      options: { server: "local", directory: "/two", timeout: 60 },
    });
    h.dispose();
  });

  it("tracks a new Home draft after retaining the local session folder for Settings", () => {
    const h = host(first, "local", "/unrelated-draft");
    h.route(null);
    expect(h.call("snapshot").options).toMatchObject({ directory: "/one" });
    h.select("local", "/two");
    expect(h.call("snapshot").options).toMatchObject({ directory: "/two" });
    h.dispose();
  });

  it("withdraws contributions, cancels timers and subscriptions, and ignores late results", async () => {
    const h = host();
    h.commands.quota.run();
    h.calls[0].finish(answer("Ready", 1, { "statusLine.autoScrollSeconds": 2 }));
    await settle();
    expect(h.listeners()).toBe(8);
    h.commands.refresh.run();
    h.dispose();
    expect(h.listeners()).toBe(0);
    expect(h.withdrawn).toHaveBeenCalledTimes(8);
    expect(h.close).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    const redraws = h.redraw.mock.calls.length;
    h.calls[1].finish(answer("Late", 2));
    await vi.advanceTimersByTimeAsync(120000);
    expect(h.redraw).toHaveBeenCalledTimes(redraws);
    expect(h.calls).toHaveLength(2);
    expect(h.show).not.toHaveBeenCalled();
  });

  it.each(["flat", "nested"])("silently refreshes for %s folderless local turns", async (kind) => {
    const h = host();
    const options = { "toast.show": true };
    h.calls[0].finish(answer("Before", 1, options));
    await settle();
    const type = "session.execution.succeeded";
    const wrong = { directory: "/other" };
    const turn = { sessionID: "a" };
    h.emit(type, { sessionID: "b" });
    h.emit(type, { data: { sessionID: "b" } });
    h.emit(type, { sessionID: "b", data: turn });
    h.emit(type, turn, { serverId: "remote" });
    h.emit(type, { data: turn }, wrong);
    h.emit(type, { data: turn, eventLocation: wrong });
    h.emit(type, { data: { ...turn, eventLocation: wrong } }, { directory: "/one" });
    expect(h.calls).toHaveLength(1);
    h.emit(type, kind === "flat" ? turn : { data: turn });
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1].input).toEqual({ reason: "turn", sessionID: "a" });
    const reply = answer("Orchid", 2, options);
    reply.providers[0].rows[0].resetsAt = new Date(Date.now() + 3600000).toISOString();
    h.calls[1].finish(reply);
    await settle();
    expect(h.show).not.toHaveBeenCalled();
    h.dispose();
  });

  it.each([true, false])("only announces verified resets, enabled: %s", async (enabled) => {
    const h = host();
    expect(h.title).toBeUndefined();
    const options = enabled ? {} : { "toast.show": false };
    h.calls[0].finish(answer("First", 1, options));
    await settle();
    const eventLocation = { directory: "/one" };
    const turn = { sessionID: "a", eventLocation, name: "question", id: "question" };
    for (const type of [
      "session.compaction.ended",
      "session.tool.input.started",
      "session.tool.success",
    ])
      h.emit(type, turn);
    expect(h.calls).toHaveLength(1);
    h.emit("session.step.ended", turn);
    const snapshot = answer("First", 2, options);
    snapshot.resetNotices.push({
      id: "reset",
      atMs: Date.now(),
      rowId: "openai.week",
      providerId: "openai",
      label: "Weekly",
      window: "week",
      percentRemaining: 100,
    });
    h.calls[1].finish(snapshot);
    await settle();
    h.emit(changed, { snapshot, eventLocation });
    expect(h.show).toHaveBeenCalledTimes(enabled ? 1 : 0);
    if (enabled) {
      const [toast] = h.show.mock.calls[0];
      expect(toast.title).toBe("Quota available");
      expect(toast.description).toContain("100%");
      toast.actions![0].run();
      expect(h.open).toHaveBeenCalledWith("quota");
      await vi.advanceTimersByTimeAsync(9000);
      expect(h.show.mock.results[0].value.Dismiss).toHaveBeenCalledOnce();
    }
    h.dispose();
  });
});

function comparison(values: Record<string, unknown> = {}) {
  const snapshot = answer("OpenAI/Codex", 1, values);
  const hour = 3600000;
  const at = (hours: number) => new Date(Date.now() + hours * hour).toISOString();
  snapshot.providers[0].okAtMs = Date.now() - 120000;
  snapshot.providers[0].rows = [
    quotaRow("openai.short", {
      label: "Five hours",
      account: "work",
      window: "five_hour",
      percentRemaining: 38,
      windowStartedAt: at(-2),
      resetsAt: at(3),
    }),
    quotaRow("openai.week", {
      label: "Weekly",
      account: "work",
      window: "week",
      percentRemaining: 82,
      windowStartedAt: at(-126),
      resetsAt: at(42),
    }),
  ];
  snapshot.providers.push(
    providerSnapshot("other", "Orchid", [
      quotaRow("other.week", {
        label: "Weekly",
        window: "week",
        percentRemaining: 12,
      }),
    ]),
  );
  return snapshot;
}

async function loaded(snapshot: QuotaSnapshot) {
  const h = host();
  h.calls[0].finish(snapshot);
  await settle();
  return h;
}

describe("native Rune quota layouts", () => {
  it("keeps pill selections and warnings with longer accessible summaries", async () => {
    const snapshot = comparison({ "statusLine.composerPill": true });
    snapshot.providers.push(
      providerSnapshot("last", "Third", [quotaRow("last.week", { percentRemaining: 92 })]),
    );
    const h = await loaded(snapshot);
    expect(h.composer.show(props)).toMatchObject({
      label: "OpenAI/Codex 5h 38% left",
      tone: "warning",
    });
    expect(h.composer.show(props)?.title).toMatch(/work.*runs out in/u);
    h.composer.run(props);
    expect(h.open).toHaveBeenCalledTimes(1);
    const updated = comparison({ "statusLine.composerPill": true });
    updated.providers[0].rows[0].percentRemaining = 4;
    updated.providers[0].rows[1].account = "other";
    h.emit(changed, { snapshot: { ...updated, revision: 2 } }, { directory: "/one" });
    expect(h.composer.show(props)).toMatchObject({
      icon: "warning",
      tone: "danger",
      label: expect.stringMatching(/work.*5h 4% left$/u),
    });
    h.dispose();
  });

  it("groups accounts by provider, aligns meters and reset digits, and keeps refresh progress", async () => {
    const snapshot = comparison({ "colors.warningBelow": 44, "colors.lowBelow": 15 });
    const h = await loaded(snapshot);
    expect(h.dialog.size).toBe("tall");
    const meters = (tree: Tree) => nodes(tree).filter((node) => node.key === "meter");
    h.strip({ ...props, width: 320 });
    const narrow = meters(h.status());
    expect(narrow).toHaveLength(3);
    const available = 320 - 32 - 22 - 2 * 10;
    expect(narrow.every((m) => Number(m.w) <= available && Number(m.w) >= 48)).toBe(true);
    h.strip({ ...props, width: 1280 });
    const tree = h.status();
    expect(tree.h).toBeUndefined();
    expect(tree.children![1]).toMatchObject({ scrollY: true, shrink: true, minH: 0 });
    expect(named(tree, "Limits")).toMatchObject({ key: "view.limits", fill: { hex: "#232323" } });
    expect(tree.children![1].children![0]).toMatchObject({ key: "filters", w: "full", pt: 10 });
    expect(nodes(tree).some((node) => node.key === "session")).toBe(false);
    const section = keyed(tree, "provider.openai");
    const card = section.children![1];
    expect(card).toMatchObject({
      w: "full",
      px: 13,
      pt: 11,
      pb: 10,
      radius: 3,
      fill: { hex: "#404040" },
    });
    expect(named(section, "OpenAI/Codex")).toMatchObject({ size: 14, weight: "semibold" });
    expect(named(card, "2m ago")).toMatchObject({
      color: { hex: "#c6c6c6" },
      help: "checked 2 min ago",
    });
    expect(keyed(card, "age").pin!.left + Number(keyed(card, "age").w) / 2).toBe(211);
    expect(named(card, "Current")).toBeDefined();
    const times = nodes(card).filter((n) => n.key === "countdown");
    expect(times[0].help).toContain("resets in 3h · monthDayTime");
    expect(times.map((n) => n.children?.map((c) => c.text))).toEqual([
      ["3", "h", "00", "m"],
      ["1", "d", "18", "h"],
    ]);
    expect(times[0].children?.map((c) => c.w)).toEqual(times[1].children?.map((c) => c.w));
    expect(times[0].children?.map((c) => c.w)).toEqual([15, 12.375, 15, 12.375]);
    expect(times[0].children?.every((c) => c.size === 13 && c.lineHeight === 18 && c.noWrap)).toBe(
      true,
    );
    const other = keyed(tree, "provider.other");
    expect(other.children![1].fill).toEqual({ hex: "#2e2e2e" });
    expect(nodes(other).map((n) => n.text)).not.toContain("Resets in");
    expect(nodes(other).map((n) => n.text)).not.toContain("—");
    expect(Number(meters(other)[0].w)).toBeGreaterThan(Number(meters(card)[0].w));
    expect(named(other, "12%").color).toEqual({ hex: "#efefef" });
    expect(
      nodes(meters(other)[0]).some((n) => (n.fill as { hex?: string })?.hex === "#C28C63"),
    ).toBe(true);
    const [first, second] = meters(card);
    expect(narrow[0].w).toBe(available - 18 - 63 - 55 - 3 * 5);
    expect(first.w).toBe(219);
    expect(first.w).toEqual(second.w);
    expect(first.children).toHaveLength(1);
    expect(first.help).toContain("60%");
    const labels = nodes(tree)
      .map((node) => node.text)
      .join(" ");
    expect(labels).toMatch(/Remaining.*Resets in.*38%.*82%/u);
    expect(labels).toMatch(/Limits.*Usage/u);
    expect(
      nodes(tree.children![1])
        .map((node) => node.text)
        .join(" "),
    ).not.toMatch(/Cost|Tokens/u);
    h.strip({ ...props, width: 640 });
    expect(meters(h.status())).toHaveLength(3);
    const refresh = named(tree, "Refresh");
    expect(refresh).toMatchObject({ role: "button", opacity: 1 });
    refresh.onPress!();
    expect(named(h.status(), "Refresh")).toMatchObject({ opacity: 1, help: "Refreshing…" });
    vi.advanceTimersByTime(1300);
    expect(keyed(h.status(), "busy").children?.[0].name).toBe("quota-refresh-13");
    h.calls[1].fail("disconnected");
    await settle();
    expect(JSON.stringify(h.status())).toContain("disconnected");
    expect(named(h.status(), "Refresh").help).toBe("Refresh account limits");
    expect(named(h.status(), "OpenAI/Codex")).toBeDefined();
    h.dispose();
  });
  it("remembers independent provider filters without requesting quota", async () => {
    const h = await loaded(comparison());
    keyed(h.status(), "filter.provider").onChange!({ value: "other" });
    expect(nodes(h.status()).some((n) => n.key === "provider.openai")).toBe(false);
    keyed(h.status(), "view.usage").onPress!();
    expect(keyed(h.status(), "filter.provider").value).toBe("");
    keyed(h.status(), "view.limits").onPress!();
    expect(keyed(h.status(), "filter.provider").value).toBe("other");
    expect(h.calls.map((c) => c.method)).toEqual(["snapshot", "usage"]);
    h.dispose();
  });
});

async function studio(snapshot = comparison()) {
  const app = await loaded(snapshot);
  app.page();
  await settle();
  app.call("settingsSchema").reply({ rules: SETTINGS_SCHEMA, path: "/tmp/settings.jsonc" });
  await settle();
  app.call("settings").reply(snapshot.settings);
  await settle();
  app.call("status").reply({ text: "Local setup report" });
  app.call("noticeList").reply({ notices: [] });
  await settle();
  return app;
}
describe("Rune settings entry points", () => {
  it("lists connected and disabled providers, and saves a re-enabled provider without changing other settings", async () => {
    const snapshot = comparison({ "providers.off": ["cursor"] });
    snapshot.settings!.providers = [
      { id: "openai", label: "OpenAI" },
      { id: "cursor", label: "Cursor" },
      { id: "missing", label: "Missing" },
    ];
    const app = await studio(snapshot);
    expect(keyed(app.page(), "provider.openai").label).toMatch(/: On$/);
    expect(nodes(app.page()).some((node) => node.key === "provider.missing")).toBe(false);
    const disabled = keyed(app.page(), "provider.cursor");
    expect(disabled.label).toMatch(/: Off$/);
    disabled.onPress!();
    expect(app.call("saveSettings").input).toEqual({ patch: { providers: { off: [] } } });
    app.dispose();
  });
  it("shares the three sections across the panel and native settings without the old editor", async () => {
    const app = await studio();
    const page = app.page();
    named(app.status(), "Settings").onPress!();
    for (const tree of [page, app.status()]) {
      for (const label of ["Providers", "Quota resets", "Usage & data"])
        expect(named(tree, label)).toBeDefined();
      expect(JSON.stringify(tree)).not.toMatch(/Simulate|Discard|studio.actions/);
    }
    expect(keyed(app.page("toast.seconds"), "toast.seconds").editor).toBeDefined();
    expect(keyed(app.page("statusLine.show"), "statusLine.show").label).toMatch(/: On$/);
    expect(app.calls.map((c) => c.method)).not.toContain("saveSettings");
    app.dispose();
  });
  it("rolls back a refused header change and cancels timers on close", async () => {
    const app = await studio();
    keyed(app.page("statusLine.show"), "statusLine.show").onPress!();
    expect(keyed(app.page(), "statusLine.show").label).toMatch(/: Off$/);
    app.call("saveSettings").fail("write refused");
    await settle();
    expect(keyed(app.page(), "statusLine.show").label).toMatch(/: On$/);
    app.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("dispatches the reset sample with the draft duration through the real host Toast service", async () => {
    const app = await studio();
    keyed(app.page(), "toast.seconds").editor!.type("6");
    named(app.page(), "Preview").onPress!();
    expect(app.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Quota available",
        description: RESET_SAMPLE,
        duration: 6,
      }),
    );
    expect(app.call("saveSettings").input).toEqual({ patch: { toast: { seconds: 6 } } });
    expect(app.calls.map((c) => c.method)).not.toContain("refresh");
    await vi.advanceTimersByTimeAsync(6000);
    expect(app.show.mock.results[0].value.Dismiss).toHaveBeenCalledOnce();
    app.dispose();
  });
});
