import type { Plugin } from "@opencode/plugin";
import { sanitizeSingleLineDisplaySnippet } from "../lib/display-sanitize.js";
import { responseLimits, socketLimits } from "./passive-limits.js";
import { keyedLogins } from "./provider-source.js";
import { withTimeout, type QuotaStore, type StoreProvider } from "./store.js";
import type { QuotaRow } from "./types.js";

const providers = ["openai", "anthropic"] as const;
type Owner = { id: string; generation: number };

/** Only connection metadata. Never resolve a token while identifying an observation. */
export async function passiveAccounts(integration: Plugin.Context["integration"], only?: string) {
  const result = new Map<string, NonNullable<StoreProvider["accounts"]>>(
    providers.map((id) => [id, []]),
  );
  const listed = await integration.list().catch(() => undefined);
  await Promise.all(
    providers.map(async (id) => {
      if (only && id !== only) return;
      const active = await integration.connection.active(id).catch(() => undefined);
      const connections = listed?.data.find((info) => info.id === id)?.connections ?? [];
      const unique = new Map(
        [...connections, active].flatMap((c) =>
          c?.type === "credential" ? [[c.id, c] as const] : [],
        ),
      );
      const logins = await keyedLogins(id, [...unique.keys()]);
      result.set(
        id,
        [...unique.values()].map((connection, index) => ({
          login: logins[index]!,
          active: active?.type === "credential" && connection.id === active.id,
          label:
            sanitizeSingleLineDisplaySnippet(connection.label, 40) ||
            (id === "openai" ? "OpenAI" : "Claude"),
        })),
      );
    }),
  );
  return result;
}

export async function listenForLimits(
  ctx: Plugin.Context,
  store: Pick<QuotaStore, "observe">,
  enabled: (id: string) => boolean,
) {
  const generations = new Map<string, number>();
  const generation = (id: string) => generations.get(id) ?? 0;
  const requests = new WeakMap<Request, Owner>();
  const sockets = new Map<string, { owner?: Owner }>();
  async function owner(provider: string): Promise<Owner | undefined> {
    if (!enabled(provider)) return;
    const started = generation(provider);
    const active = await withTimeout(
      Promise.resolve().then(() => ctx.integration.connection.active(provider)),
      250,
      "Account metadata unavailable",
    ).catch(() => undefined);
    if (active?.type === "credential" && generation(provider) === started && enabled(provider))
      return { id: active.id, generation: started };
  }
  async function publish(provider: string, ticket: Owner | undefined, rows: QuotaRow[]) {
    if (!ticket || !rows.length) return;
    const valid = () => ticket.generation === generation(provider) && enabled(provider);
    if (!valid()) return;
    // Reserve the observation order before any asynchronous account lookup.
    const update = store.observe(
      provider,
      async () => (await keyedLogins(provider, [ticket.id]))[0],
      rows,
      valid,
    );
    // A slow metadata read or disk must never hold up the model stream.
    await withTimeout(update, 100, "Quota observation continues in background");
  }
  for (const providerID of providers) {
    await ctx.session.hook(
      "http.request",
      async ({ request }) => {
        const current = await owner(providerID);
        if (current) requests.set(request, current);
      },
      { providerID },
    );
    await ctx.session.hook(
      "http.response",
      async ({ request, response }) => {
        const ticket = requests.get(request);
        requests.delete(request);
        await publish(providerID, ticket, responseLimits(providerID, response.headers)).catch(
          () => {},
        );
      },
      { providerID },
    );
  }
  await ctx.session.hook(
    "experimental.ws.handshake",
    async ({ sessionID }) => {
      sockets.delete(sessionID);
      if (!enabled("openai")) return;
      if (sockets.size >= 256) sockets.delete(sockets.keys().next().value!);
      // Late metadata for an older handshake must not overwrite a newer connection.
      const socket: { owner?: Owner } = {};
      sockets.set(sessionID, socket);
      socket.owner = await owner("openai");
    },
    { providerID: "openai" },
  );
  await ctx.session.hook(
    "experimental.ws.receive",
    async ({ sessionID, frame }) => {
      const ticket = sockets.get(sessionID)?.owner;
      if (ticket) await publish("openai", ticket, socketLimits(frame)).catch(() => {});
    },
    { providerID: "openai" },
  );
  return (disabledOnly = false) => {
    for (const id of providers) {
      if (disabledOnly && enabled(id)) continue;
      generations.set(id, generation(id) + 1);
      if (id === "openai") sockets.clear();
    }
  };
}
