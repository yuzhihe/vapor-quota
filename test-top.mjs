import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { rowsFromProviderResult } from "./dist/core/rows.js";
import { fetchEachLogin, quotaRow } from "./dist/providers/contract.js";
const ui = new Proxy({}, { get: (_, kind) => (props, children) => ({ kind, props, children }) });
const sandbox = {
  module: {},
  require: (key) => (key === "@opencode/ui" ? ui : { defineWindow: (fn) => fn }),
};
const src = readFileSync(new URL("./dist/gui-experimental/init.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const title = `Vapor Quota v${pkg.version}`;
assert(src.includes('at: "session.header"'));
runInNewContext(src, sandbox);
const settings = {
  layout: { bar: "rounded-blocks", barWidth: "fill" },
  colors: { warningBelow: 50, lowBelow: 20 },
  words: { percent: "left" },
};
for (const active of [0, 1, -1]) {
  const logins = ["OpenAI", "OpenAI 2"].map((label, i) => ({
    row: { id: `test${i}`, label, active: i === active },
    i,
  }));
  const accounts = await fetchEachLogin({
    providerName: "OpenAI",
    logins,
    fetchLogin: async ({ i }) => ({
      fallbackName: "OpenAI (Plus)",
      errors: [],
      rows: ["five_hour", "week"].map((window, n) =>
        quotaRow({
          window,
          key: n ? "weekly" : "five_hour",
          label: n ? "Weekly" : "5h",
          percentRemaining: [
            [40, 91],
            [0, 100],
          ][i][n],
          resetsAt: new Date(Date.now() + (n ? 601200000 : 13200000)).toISOString(),
        }),
      ),
    }),
  });
  const { rows, debug, rowLogins } = rowsFromProviderResult("openai", {
    attempted: true,
    accounts,
    debug: [],
  });
  assert.equal(rows.length, 4, JSON.stringify(debug));
  rows.forEach((row, i) => {
    row.activeLogin = rowLogins[i] === `test${active}`;
  });
  const provider = { providerId: "openai", tracksActiveLogin: true, rows };
  let opened;
  const render = (width) =>
    sandbox.topQuota(
      {
        snapshot: { providers: [provider] },
        settings,
        open: (tab) => {
          opened = tab;
        },
      },
      { Handler: (fn) => fn },
      width,
      "openai",
    );
  for (const width of [320, 420, 720, 820, 1024, 1440]) {
    const outer = render(width);
    const [out, spacer] = outer.children;
    assert.equal(spacer.props.w, 10);
    const [icon, content] = out.children;
    assert.equal(icon.kind, "icon");
    assert.equal(icon.props, active < 0 ? "quota-vapor" : "quota-openai");
    assert.equal(icon.children.color, "text-weak");
    assert.equal(icon.children.size, 17);
    opened = null;
    out.props.onPress();
    assert.equal(opened, "limits");
    assert.equal(out.props.help, active < 0 ? "Vapor Quota" : title);
    assert.equal(out.props.label, out.props.help);
    assert.equal(out.props.hover, "surface-hover");
    assert.equal(out.props.radius, 6);
    assert.equal(out.props.fill, undefined);
    assert.equal(provider.rows.length, 4);
    if (active < 0) {
      assert.equal(content, undefined);
      continue;
    }
    assert.equal(content.kind, "col");
    assert.equal(content.children.length, 2);
    assert.equal(out.props.h, 28);
    const [hour, week] = content.children;
    assert.equal(content.props.h, 20);
    assert.equal(hour.props.h + week.props.h + content.props.gap, 20);
    for (const line of [hour, week]) {
      assert.equal(line.props.gap, 3.6);
      assert.equal(line.children[0].props.w + line.props.gap, 19.8);
      assert.deepEqual(
        Array.from(line.children[3].children, (c) => c.props.w),
        [14, 7, 14, 10],
      );
      for (const i of [0, 2, 3]) {
        const cell = line.children[i];
        const style = i === 3 ? cell.children[0].children[0].children : cell.children[0].children;
        assert.equal(style.size, 10.5);
        assert.equal(style.lineHeight, 10);
        assert.equal(style.tabular, true);
        assert.equal(cell.props.justify, i === 0 ? "start" : "end");
        assert.equal(cell.props.opacity, i === 3 ? 0.95 : 1);
      }
    }
    assert.equal(hour.children[0].children[0].props, "5h");
    assert.equal(week.children[0].children[0].props, "7d");
    assert.deepEqual(
      Array.from(hour.children[3].children, (c) => c.children[0].props),
      ["3", "h", "40", "m"],
    );
    assert.deepEqual(
      Array.from(week.children[3].children, (c) => c.children[0].props),
      ["6", "d", "23", "h"],
    );
    assert.deepEqual(
      hour.children.map((c) => c.props.w),
      week.children.map((c) => c.props.w),
    );
    assert.equal(hour.children[1].props.w, 42);
    assert.equal(hour.children[2].children[0].props, active ? "0%" : "40%");
    assert.equal(week.children[2].children[0].props, active ? "100%" : "91%");
    assert.doesNotMatch(
      JSON.stringify(out.children),
      /OpenAI|status-success|status-warning|status-danger|当前|备用/,
    );
    if (width === 1024) console.log(active, out.props.label);
  }
  if (active === 0) {
    for (const [minutes, expected] of [
      [1, "0h01m"],
      [60, "1h00m"],
      [185, "3h05m"],
      [1439, "23h59m"],
      [1440, "1d00h"],
      [1800, "1d06h"],
      [10080, "7d00h"],
      [0, "—"],
      [null, "—"],
    ]) {
      provider.rows = rows.map((row) => ({
        ...row,
        resetsAt:
          minutes === null ? undefined : new Date(Date.now() + minutes * 60000).toISOString(),
      }));
      for (const line of render(320).children[0].children[1].children) {
        const timer = line.children[3];
        assert.equal(timer.props.w, 45);
        assert.equal(
          timer.children.map((c) => (c.kind === "text" ? c.props : c.children[0].props)).join(""),
          expected,
        );
      }
    }
    console.log("PASS: reset countdown alignment and time boundaries.");
    for (const [h, w, expected] of [
      [30, 20, [false, false]],
      [29, 20, [true, false]],
      [30, 19, [false, true]],
      [0, 0, [true, true]],
      [100, 100, [false, false]],
    ]) {
      provider.rows = rows.map((row) => ({
        ...row,
        percentRemaining: row.window === "week" ? w : h,
      }));
      const [button] = render(1024).children;
      const lines = button.children[1].children;
      for (const [i, line] of lines.entries()) {
        const colors = line.children.map((cell) => JSON.stringify(cell).includes("#C28C63"));
        assert.equal(colors[1], expected[i]);
        assert(!colors[0] && !colors[2] && !colors[3]);
      }
      assert(!JSON.stringify(button.children[0]).includes("#C28C63"));
    }
    console.log("PASS: 30/20 boundaries and independent bar tints.");
  }
  provider.rows = rows.filter((r) => r.window !== "week");
  if (active >= 0) assert.equal(render(500).children[0].children[1].children.length, 1);
  provider.error = { code: "unknown" };
  assert.equal(render(500).children[0].children.length, 1);
}
// Model selection can change before the server replaces its previous snapshot.
const renderHeader = (selected, providers, ids = ["openai"]) => {
  let opened;
  const screen = {
    snapshot: { providers, currentModelProviderIds: ids },
    settings,
    open: (tab) => {
      opened = tab;
    },
  };
  const button = sandbox.topQuota(screen, { Handler: (fn) => fn }, 320, selected).children[0];
  button.props.onPress();
  assert.equal(opened, "limits");
  return button.children;
};
const go = {
  providerId: "opencode-go",
  rows: [
    { id: "opencode-go.monthly", window: "month", percentRemaining: 1 },
    { id: "opencode-go.weekly", window: "week", percentRemaining: 55 },
    { id: "opencode-go.rolling", window: "five_hour", percentRemaining: 24 },
  ],
};
const oa = {
  providerId: "openai",
  tracksActiveLogin: true,
  rows: [
    {
      id: "openai.five_hour",
      activeLogin: true,
      account: "test",
      window: "five_hour",
      percentRemaining: 91,
    },
  ],
};
const both = [oa, go];
const [goIcon, goContent] = renderHeader("opencode-go", both);
assert.equal(goIcon.props, "quota-opencode-go");
assert.deepEqual(
  Array.from(goContent.children, (r) => r.children[2].children[0].props),
  ["24%", "55%"],
);
assert.equal(renderHeader("codex", both, ["opencode-go"])[0].props, "quota-openai");
assert.equal(renderHeader(undefined, both, ["opencode-go"])[0].props, "quota-opencode-go");
for (const keys of Object.values({
  "open-design": ["open-design", "opendesign", "Open Design"],
  vercel: [
    "vercel",
    "vercel-token-plan",
    "Vercel Token Plan",
    "vercel-ai-gateway",
    "vercel-gateway",
  ],
  commandcode: ["commandcode", "command-code", "Command Code"],
})) {
  for (const key of keys) {
    const result = renderHeader(key, both);
    assert.equal(result[0].props, "quota-vapor");
    assert.equal(result.length, 1);
  }
  assert.equal(renderHeader(undefined, both, [keys[0]])[0].props, "quota-vapor");
}
assert.equal(
  renderHeader("commandcode", [
    {
      providerId: "commandcode",
      rows: go.rows.slice(1).map((r) => ({ ...r, id: r.id.replace("opencode-go", "commandcode") })),
    },
  ])[1].children.length,
  2,
);
for (const key of [
  "autodl",
  "Auto-DL",
  "custom-openai",
  "vercel-other",
  "open-design-proxy",
  "",
  "deepseek",
  "openrouter",
]) {
  const result = renderHeader(key, both);
  assert.equal(result.length, 1, key);
  assert.equal(result[0].props, "quota-vapor");
}
const cash = (decimal, code = "CNY", prominence = "primary") => ({
  type: "balance",
  prominence,
  amount: { decimal, unit: { kind: "currency", code } },
});
const header = (providerId, rows) => renderHeader(providerId, [{ providerId, rows }]);
for (const [code, decimal, expected] of [
  ["CNY", "28.5", "¥28.50"],
  ["USD", "0", "$0.00"],
  ["USD", "-1.23", "-$1.23"],
  ["CNY", "-0.01", "-¥0.01"],
]) {
  const [icon, value] = header("deepseek", [cash(decimal, code), cash("3", code, "supplementary")]);
  assert.equal(icon.props, "quota-deepseek");
  assert.equal(value.props, expected);
  assert.equal(value.children.color, "text-weak");
}
for (const rows of [
  [cash("10"), cash("20", "USD")],
  [cash("3", "CNY", "supplementary")],
  [cash("NaN")],
  [{ type: "usage", text: "$2.50" }],
  [
    { ...cash("3"), account: "A" },
    { ...cash("5"), account: "B" },
  ],
  [{ type: "balance", amount: { decimal: "8", unit: { kind: "count", unit: "credit" } } }],
  [
    { window: "day", percentRemaining: 20 },
    { window: "day", percentRemaining: 70 },
  ],
  [{ window: "day", percentRemaining: 50, expiresAtMs: 1 }],
])
  assert.equal(header("deepseek", rows).length, 1);
for (const [window, label] of [
  ["hour", "1h"],
  ["day", "1d"],
  ["month", "30d"],
  ["year", "1y"],
]) {
  for (const percentRemaining of [-1, 19, 20, 100]) {
    const [, content] = header("opencode", [
      { type: "budget", window, percentRemaining },
      cash("21", "USD"),
    ]);
    assert.equal(content.props.h, 10);
    const cells = content.children[0].children;
    assert.equal(cells[0].children[0].props, label);
    assert.equal(cells[2].children[0].props, `${Math.max(0, percentRemaining)}%`);
    assert.equal(JSON.stringify(cells[1]).includes("#C28C63"), percentRemaining < 20);
  }
}
const claude = header("anthropic", [
  { id: "anthropic.weekly", window: "week", percentRemaining: 70 },
  { id: "anthropic.weekly_fable", window: "week", percentRemaining: 10 },
]);
assert.equal(claude[1].children[0].children[2].children[0].props, "70%");
assert.equal(header("google-agy", go.rows).length, 1);
assert.equal(
  renderHeader("anthropic", [
    { providerId: "anthropic", rows: go.rows },
    { providerId: "anthropic-api", rows: [cash("8")] },
  ]).length,
  1,
);
const catalog = runInNewContext("CATALOG", sandbox);
for (const [id, entry] of catalog) {
  if (id === "quota-providers") continue;
  for (const runtime of [id, ...entry.runtimeIds, ...entry.synonyms]) {
    const result = sandbox.headerSource({ providers: [{ providerId: id }] }, runtime);
    assert.equal(result.provider?.providerId, id, runtime);
  }
}
console.log("PASS: provider routing, ambiguity, currency, single/multi periods and thresholds.");
{
  let slot,
    model = "openai",
    memoKey,
    cached;
  const ctx = {
    GetService: (id) =>
      ({
        Composer: { Model: () => ({ providerId: model }) },
        Sessions: { Routed: () => ({ id: "sample" }) },
        App: {},
        Dialog: { IsOpen: () => false },
      })[id],
    Disposing: { Connect() {} },
    AddSlot: (s) => {
      slot = s;
    },
    AddDialog() {},
    AddTitlebarItem() {},
    AddComposerPill() {},
    AddCommand() {},
  };
  const isolated = {
    ...sandbox,
    setInterval() {
      return 1;
    },
    clearInterval() {},
  };
  runInNewContext(src + "\naddPanel=()=>({})", isolated);
  const screen = {
    sessionID: "sample",
    version: 1,
    snapshot: { providers: both },
    settings: { statusLine: { show: true, withSidePanel: true } },
  };
  isolated.addSurfaces({ ctx, layout: {}, current: () => screen }, { window: () => false });
  const view = {
    Handler: (f) => f,
    Memo: (_, key, fn) => {
      if (key !== memoKey) {
        memoKey = key;
        cached = fn();
      }
      return cached;
    },
  };
  const show = (compact) => slot.render(view, { sessionId: "sample", compact });
  const normal = show(false);
  assert.equal(show(true), normal);
  model = "opencode-go";
  assert.equal(show(true).children[0].children[0].props, "quota-opencode-go");
  model = "autodl";
  assert.equal(show(false).children[0].children.length, 1);
  model = "openai";
  screen.state = "error";
  screen.version++;
  assert.equal(show(false).children[0].children.length, 1);
  assert.equal(show(false).children[0].children[0].props, "quota-vapor");
  assert.equal(show(false).children[0].props.help, "Vapor Quota");
  console.log("PASS: live slot memo changes only with selection or data, offline fallback.");
}
for (const icon of runInNewContext("Object.values(headerIcons)", sandbox)) {
  const svg = readFileSync(
    new URL(`./dist/gui-experimental/icons/quota-${icon}.svg`, import.meta.url),
    "utf8",
  );
  assert.match(svg, /currentColor/);
  assert.doesNotMatch(svg, /<script|<image|href=/i);
}
{
  let id = "openai",
    picker,
    tick,
    dispose,
    shown,
    refreshes = 0;
  const signal = (fn) => ({
    Connect(cb) {
      fn(cb);
      return {
        Disconnect() {
          fn(undefined);
        },
      };
    },
  });
  const services = {
    Composer: {
      Model: () => ({ providerId: id }),
      PickerChanged: signal((cb) => {
        picker = cb;
      }),
    },
    Sessions: { Routed: () => ({ id: "test" }) },
    App: {
      VisibilityChanged: signal((cb) => {
        shown = cb;
      }),
    },
  };
  sandbox.setInterval = (cb) => {
    tick = cb;
    return 1;
  };
  sandbox.clearInterval = () => {
    tick = undefined;
  };
  const read = sandbox.watchHeaderProvider(
    {
      GetService: (k) => services[k],
      Disposing: signal((cb) => {
        dispose = cb;
      }),
    },
    () => refreshes++,
  );
  tick();
  assert.equal(refreshes, 0);
  id = "autodl";
  picker();
  assert.equal(read(), id);
  tick();
  assert.equal(refreshes, 1);
  id = "opencode-go";
  tick();
  assert.equal(refreshes, 2);
  shown(false);
  assert.equal(tick, undefined);
  shown(true);
  tick();
  dispose();
  assert.equal(tick, undefined);
  assert.equal(picker, undefined);
  assert.equal(shown, undefined);
}
for (const canvas of [true, false]) {
  const ctx = {
    ...sandbox,
    require: (key) =>
      key === "@opencode/ui" && !canvas ? { box: ui.box, hex: ui.hex } : sandbox.require(key),
  };
  runInNewContext(src, ctx);
  for (const low of [false, true])
    for (const w of [30, 42])
      for (const p of [0, 9, 20, 30, 40, 91, 100]) {
        const bar = ctx.quotaMonoBar(p, w, low);
        const solid = bar.children.filter(
          (c) => c.kind === "box" && c.props.h === 8 && c.props.fill !== "surface-1",
        );
        for (const segment of solid) assert.equal(segment.props.opacity, low ? 1 : 0.8);
        assert.equal(
          solid.reduce((v, c) => v + c.props.w, 0),
          Math.round((p * w) / 100),
        );
        assert.equal(
          bar.children.some((c) => c.kind === "canvas" || c.props.h === 1),
          p < 100,
        );
      }
}
console.log(
  "PASS: 18 layouts, both bar renderers, missing-week and panel clicks; simulated logins only.",
);
