import { WINDOWS } from "../core/windows.js";
import { en } from "../gui/i18n.js";
import { CATALOG, normalizeQuotaProviderId } from "../lib/provider-metadata.js";
import { amountText } from "../view/format.js";
import { body, ui } from "./theme.js";

// Only the affected window's bar changes color. Keep the hatch visible even at 0%.
export function quotaMonoBar(percent, w, low = false, panel = false) {
  const h = 8;
  const end = Math.round((w * Math.min(100, Math.max(0, percent))) / 100);
  const tint = low ? ui.hex("#C28C63") : panel ? panel.dim : "text-weak";
  const strokes = [];
  const rect = (left, top, width, height, opacity) =>
    strokes.push(ui.box({ pin: { left, top }, w: width, h: height, fill: tint, opacity }));
  for (let i = 0; i < 10; i++) {
    const x = Math.round((i * w) / 10);
    if (x >= end) break;
    rect(x, 0, Math.min(Math.round(((i + 1) * w) / 10), end) - x, h, low ? 1 : 0.8);
  }
  for (let i = 1; i < 10; i++) {
    const x = Math.round((i * w) / 10);
    if (x >= end) break;
    strokes.push(
      ui.box({
        pin: { left: x - 1, top: 0 },
        w: 1,
        h,
        fill: panel ? panel.background : "surface-1",
        opacity: 0.2,
      }),
    );
  }
  // The installed 1.21 GUI contract also works without the newer canvas API.
  if (end < w && typeof ui.canvas === "function") {
    const shapes = [];
    for (let x = end - h + 4; x < w; x += 4) {
      const a = Math.max(x, end),
        b = Math.min(x + h, w);
      if (a < b)
        shapes.push({
          kind: "line",
          from: [a, h - a + x],
          to: [b, h - b + x],
          color: tint,
          width: 1,
        });
    }
    strokes.push(ui.canvas({ w, h, pin: { left: 0, top: 0 }, opacity: 0.53, shapes }));
  } else if (panel && end < w) {
    // Wider panel bars would otherwise need one node per pixel of each stroke.
    const lines = [];
    for (let x = 0; x <= w - end + h / 2; x += 4)
      lines.push(ui.box({ pin: { left: x - 6, top: 3.5 }, w: 12, h: 1, rotate: -45, fill: tint }));
    strokes.push(
      ui.box({ pin: { left: end, top: 0 }, w: w - end, h, clip: true, opacity: 0.53 }, lines),
    );
  } else {
    for (let y = 0; y < h; y++)
      for (let x = end + 3 - (y % 4); x < w; x += 4) rect(x, y, 1, 1, 0.58);
  }
  return ui.box({ w, h, clip: true }, strokes);
}
// Monochrome assets from anomalyco/opencode, packages/ui/src/assets/icons/{provider,app}
// at d348fa4018cd78c29aeb2e8958276c5e0a3fa0f7 (see icons/LICENSE-opencode.txt).
// Command Code: commandcodeai/command-code .github/commandcode/symbols/black-symbol-commandcode.svg
// Open Design: thelandinlook/open-design apps/web/public/brand-icon.svg
const headerIcons = {
  commandcode: "commandcode",
  "open-design": "open-design",
  vercel: "vercel",
  openai: "openai",
  anthropic: "anthropic",
  "anthropic-api": "anthropic",
  copilot: "github-copilot",
  "google-gemini-cli": "google",
  "google-ai-plan": "google-ai-plan",
  "google-agy": "antigravity",
  "google-agy-acp": "antigravity",
  deepseek: "deepseek",
  cursor: "cursor",
  openrouter: "openrouter",
  "opencode-go": "opencode-go",
  opencode: "opencode",
  "alibaba-coding-plan": "alibaba",
  "alibaba-token-plan": "alibaba",
  "kimi-code-plan-cn": "kimi-for-coding",
  "kimi-code-plan-global": "kimi-for-coding",
  "minimax-coding-plan": "minimax",
  "minimax-china-coding-plan": "minimax",
  "ollama-cloud": "ollama-cloud",
  zai: "zai",
  zhipu: "zhipuai",
  xai: "xai",
  xiaomi: "xiaomi",
};
const vercelIds = ["vercel", "vercel-token-plan", "vercel-ai-gateway", "vercel-gateway"];
export function providerIcon(id) {
  if (vercelIds.includes(id)) return "quota-vercel";
  const key = id === "google" ? "google-gemini-cli" : id === "github-copilot" ? "copilot" : id;
  return Object.hasOwn(headerIcons, key) ? "quota-" + headerIcons[key] : "quota-provider";
}
function headerSource(snapshot, selected) {
  // A live composer selection wins over the previous turn's snapshot. Never
  // match substrings of a model name: resellers have their own quota pools.
  const raw = selected?.trim().toLowerCase();
  const runtime = /^command[-_ ]code$/.test(raw) ? "commandcode" : raw;
  // Brand aliases are display-only; they must never borrow another subscription.
  const brand = (
    runtime ??
    (snapshot?.currentModelProviderIds?.length === 1 ? snapshot.currentModelProviderIds[0] : "")
  ).replace(/[\s_]+/g, "-");
  if (brand === "open-design" || brand === "opendesign") return { icon: "quota-open-design" };
  if (vercelIds.includes(brand)) return { icon: providerIcon(brand) };
  const ids = runtime
    ? CATALOG.filter(
        ([id, entry]) =>
          id === normalizeQuotaProviderId(runtime) || entry.runtimeIds.includes(runtime),
      ).map(([id]) => id)
    : selected === undefined
      ? (snapshot?.currentModelProviderIds ?? [])
      : [];
  const icon =
    ids.length &&
    ids.every((id) => headerIcons[id] === headerIcons[ids[0]]) &&
    Object.hasOwn(headerIcons, ids[0])
      ? "quota-" + headerIcons[ids[0]]
      : brand
        ? providerIcon(brand)
        : "quota-vapor";
  if (!runtime && ids.length !== 1) return { icon };
  const matches = (snapshot?.providers ?? []).filter((p) => ids.includes(p.providerId));
  if (matches.length !== 1 || matches[0].error || !ids.length) return { icon };
  const provider = matches[0];
  if (provider.providerId.startsWith("ext-") || provider.providerId === "quota-providers")
    return { icon };
  return { icon, provider };
}
function headerDetails(provider, hidden) {
  let rows = provider.rows ?? [];
  // Filter to the active login BEFORE inspecting rows. Never fill holes using
  // another account, nor choose an arbitrary model among competing windows.
  if (provider.tracksActiveLogin || provider.providerId === "openai") {
    rows = rows.filter((row) => row.activeLogin === true);
  } else if (new Set(rows.map((row) => row.account)).size !== 1) return {};
  if (hidden?.includes(provider.providerId)) return {};
  rows = rows.filter(
    (row) =>
      !hidden?.includes(row.id) &&
      row.prominence !== "supplementary" &&
      (row.expiresAtMs == null || row.expiresAtMs > Date.now()),
  );
  // Family-specific buckets and extra budgets aren't the account's main quota.
  if (["google-agy", "google-agy-acp", "google-gemini-cli"].includes(provider.providerId))
    return {};
  rows = rows.filter(
    (row) =>
      !["anthropic.weekly_fable", "anthropic.extra_usage", "copilot.additional_budget"].includes(
        row.id,
      ),
  );
  const periods = [];
  for (const key of ["five_hour", "week", "hour", "day", "month", "year"]) {
    const matches = rows.filter(
      (row) =>
        row.window === key &&
        Number.isFinite(row.percentRemaining) &&
        (!row.type || row.type === "quota" || row.type === "budget"),
    );
    if (matches.length > 1) return {};
    const row = matches[0];
    if (row)
      periods.push({ ...row, percentRemaining: Math.max(0, Math.min(100, row.percentRemaining)) });
    if (periods.length === 2) break;
  }
  if (periods.length) return { periods };
  const balances = rows.filter(
    (row) => row.type === "balance" && row.amount?.unit?.kind === "currency",
  );
  if (balances.length !== 1) return {};
  const amount = balances[0].amount;
  if (!/^[A-Z]{3}$/.test(amount.unit.code) || !/^-?\d{1,9}(?:\.\d+)?$/.test(amount.decimal))
    return {};
  const money = amountText(amount);
  return {
    balance:
      amount.unit.code === "CNY" ? money.replace(/ CNY$/, "").replace(/^(-?)/, "$1¥") : money,
  };
}
// Visible outline relative to the SVG midpoint, in points at 17px.
const quotaIconCenterY = {
  "quota-commandcode": -0.05,
  "quota-vercel": 0.03,
  "quota-anthropic": 0.38,
  "quota-deepseek": -0.13,
  "quota-antigravity": -0.1,
  "quota-minimax": -0.13,
};
export function topQuota(screen, view, width, selected) {
  const source = headerSource(screen.state === "error" ? undefined : screen.snapshot, selected);
  const { periods, balance } = source.provider
    ? headerDetails(source.provider, screen.settings?.statusLine?.hidden)
    : {};
  const icon = periods || balance ? source.icon : "quota-vapor";
  const title = periods || balance ? en["window.title"] : en["command.quota"];
  const button = {
    key: "quota-header",
    role: "button",
    focusable: true,
    h: 28,
    px: 6,
    radius: 6,
    hover: "surface-hover",
    label: title,
    help: title,
    onPress: view.Handler(() => screen.open("limits", "header")),
  };
  const wrap = (content) =>
    ui.row({ gap: 0, align: "center" }, [
      ui.row({ ...button, gap: 8, align: "center" }, [
        // Counter the half-point snap of a 17px icon inside the 28px button.
        ui.icon(icon, {
          size: 17,
          color: "text-weak",
          offset: { x: 0, y: -0.5 - (quotaIconCenterY[icon] ?? 0) },
        }),
        ...(content ? [content] : []),
      ]),
      ui.box({ w: 10, h: 1 }),
    ]);
  if (balance)
    return wrap(
      ui.text(balance, { ...body, size: 11, lineHeight: 16, noWrap: true, color: "text-weak" }),
    );
  if (!periods) return wrap();
  // Keep the header footprint stable when Rune toggles the context count.
  const trackSize = 42;
  const labelGap = 4.8;
  const valueGap = 3.6;
  const labelWidth = periods.some((row) => WINDOWS[row.window].short.length > 2) ? 21 : 15;
  const rowHeight = 10;
  const now = Date.now();
  const text = (s) =>
    ui.text(s, {
      ...body,
      size: 10.5,
      lineHeight: rowHeight,
      noWrap: true,
      color: "text-weak",
      offset: { x: 0, y: 1 },
    });
  const cell = (w, children, justify = "start", opacity = 1) =>
    ui.row({ w, h: rowHeight, align: "center", justify, opacity }, children);
  function countdown(reset) {
    const minutes = Math.ceil((reset - now) / 60000);
    if (!(minutes > 0)) return cell(45, [text("—")], "end", 0.95);
    const days = minutes >= 1440;
    const major = Math.floor(minutes / (days ? 1440 : 60));
    const minor = days ? Math.floor(minutes / 60) % 24 : minutes % 60;
    if (major > 99) return cell(45, [text(`${major}d`)], "end", 0.95);
    // Reserve two hour digits for the last day. Unit widths never shift the numbers.
    return cell(
      45,
      [
        cell(14, [text(String(major))], "end"),
        cell(7, [text(days ? "d" : "h")]),
        cell(14, [text(String(minor).padStart(2, "0"))], "end"),
        cell(10, [text(days ? "h" : "m")]),
      ],
      "end",
      0.95,
    );
  }
  function meter(row) {
    const label = WINDOWS[row.window].short;
    const threshold = row.window === "five_hour" ? 30 : 20;
    const percent = row.percentRemaining;
    const reset = Date.parse(row?.resetsAt || "");
    const value = `${Math.round(percent)}%`;
    const bar = quotaMonoBar(percent, trackSize, percent < threshold);
    return ui.row({ h: rowHeight, gap: valueGap, align: "center" }, [
      cell(labelWidth + labelGap - valueGap, [text(label)]),
      cell(trackSize, [bar]),
      cell(31, [text(value)], "end"),
      countdown(reset),
    ]);
  }
  return wrap(
    ui.col({ h: rowHeight * periods.length, gap: 0, justify: "center" }, periods.map(meter)),
  );
}
export function watchHeaderProvider(ctx, refresh) {
  const composer = ctx.GetService("Composer");
  const sessions = ctx.GetService("Sessions");
  function read() {
    const session = sessions.Routed();
    if (!session || session.parentId || !composer?.Model) return undefined;
    return composer.Model()?.providerId ?? "";
  }
  if (!composer?.Model) return read;
  let last = read();
  function check() {
    const next = read();
    if (next === last) return;
    last = next;
    refresh();
  }
  // The picker signal misses keyboard shortcuts. Only read local selection;
  // never poll provider APIs, and only redraw the slot on a provider change.
  const picker = composer?.PickerChanged?.Connect(check);
  let timer;
  function visible(shown) {
    if (timer !== undefined) clearInterval(timer);
    timer = shown && composer?.Model ? setInterval(check, 1000) : undefined;
  }
  const visibility = ctx.GetService("App").VisibilityChanged?.Connect(visible);
  visible(true);
  const disposal = ctx.Disposing.Connect(() => {
    visible(false);
    picker?.Disconnect();
    visibility?.Disconnect();
    disposal?.Disconnect();
  });
  return read;
}
