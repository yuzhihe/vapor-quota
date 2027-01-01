import { isTicked, PROVIDERS_KEY, withTick } from "../client/settings-draft.js";
import { en, t } from "../gui/i18n.js";
import { controlFor, PROVIDER_KEYS, typedNumber } from "../gui/settings-model.js";
import { isSettingsFilePath } from "../rpc.js";
import { RESET_SAMPLE } from "../tui/toasts.js";
import { picker, type Editors } from "./controls.js";
import { providerIcon } from "./header.js";
import type { RuneNode } from "./host-types.js";
import type { Desktop, Screen } from "./surfaces.js";
import {
  body,
  chevron,
  choiceGroup,
  interactive,
  panelColors,
  panelMetrics,
  reveal,
  ui,
} from "./theme.js";

const chart = "layout.mistChart";
const panelWidth = "layout.panelWidth";
const priceLabel = (source: unknown) =>
  source === "runtime" ? "Downloaded" : source === "bundled" ? "Bundled" : "Automatic";
const pricing = [
  "providers.pricing.source",
  "providers.pricing.autoRefreshDays",
  "providers.pricing.refreshConnectedProviders",
];
const advanced = [
  "system.exportFile",
  "system.telemetry",
  "statusLine.show",
  "statusLine.composerPill",
];
const resets = ["toast.show", "toast.seconds", "providers.checking.waitForQuotaReset"];
const labels: Record<string, string> = {
  [panelWidth]: "Panel width",
  "toast.show": "Reset notifications",
  "toast.seconds": "Duration",
  "providers.openai.codexCliSource": "Codex CLI quota",
  "providers.openai.resetCredits": "Manual resets",
  "providers.checking.waitForQuotaReset": "Wait before retrying",
  "providers.pricing.source": "Price source",
  "providers.pricing.autoRefreshDays": "Update prices every",
  "providers.pricing.refreshConnectedProviders": "Connected provider prices",
  "providers.cursor.includedApiUsd": "Included API usage",
  "providers.cursor.billingCycleStartDay": "Billing day",
  "providers.opencode.monthlyLimitUsd": "Monthly limit",
  "system.exportFile": "Export quota as JSON",
  "system.telemetry": "Telemetry",
  "statusLine.show": "Session header",
  "statusLine.composerPill": "Message box indicator",
};
const title = (key: string) => labels[key] ?? t("setting." + key);
const hints: Record<string, string> = {
  "toast.show": "Notify me when a new reading confirms a reset.",
  "providers.checking.waitForQuotaReset":
    "Retry one minute after the expected reset, up to five hours per wait.",
  "providers.openai.codexCliSource": "Use the matching local ChatGPT sign-in.",
  "providers.openai.resetCredits": "Show available manual resets for each account.",
  "system.exportFile": "Update a local file when quota changes.",
  "system.telemetry": "Send quota and cache age metrics through OpenTelemetry.",
  "providers.pricing.refreshConnectedProviders":
    "Match additional providers locally using models.dev prices.",
};
const reviews: Record<string, string> = {
  "system.exportFile": "The local JSON file can contain account names and usage. Keep it private.",
  "system.telemetry":
    "Your configured OpenTelemetry destination will receive quota and cache age metrics.",
  "providers.openai.codexCliSource":
    "Read the local Codex sign-in for the matching ChatGPT account.",
  "providers.openai.resetCredits": "A manual refresh may also check when available resets expire.",
};
const note = (text: string, error = false) =>
  ui.text(text, {
    ...body,
    wrap: true,
    color: error ? "status-danger-strong" : "text-weak",
  });

// The modal and the global page share one settings state, but own separate host editors.
export function renderPage(
  desktop: Desktop,
  screen: Screen,
  editors: Editors,
  target?: string,
  dark = true,
  width = 480,
) {
  const colors = panelColors(dark);
  const metrics = panelMetrics(width);
  const { inset } = metrics;
  const narrowSettings = width <= 390;
  const compactSettings = width <= 325;
  const button = (text: string, onPress: () => void, disabled = false) =>
    ui.row(
      {
        ...interactive,
        label: text,
        px: 7,
        minH: 26,
        radius: 3,
        align: "center",
        hover: colors.hover,
        press: colors.on,
        opacity: disabled ? 0.4 : 1,
        onPress: () => {
          if (!disabled) onPress();
        },
      },
      [ui.text(text, { size: 12, weight: "medium", color: colors.dim })],
    );
  function toggle(
    key: string,
    label: string,
    checked: boolean,
    set: (value: boolean) => void,
    ownHover = true,
  ): RuneNode {
    return ui.box(
      {
        key,
        role: "switch",
        label: `${label}: ${checked ? "On" : "Off"}`,
        focusable: true,
        cursor: "pointer",
        w: 32,
        h: 32,
        hoverGroup: ownHover,
        onPress: () => set(!checked),
      },
      [
        ui.box(
          {
            key: "track",
            pin: { left: 0, top: 7 },
            w: 32,
            h: 18,
            radius: 3,
            fill: checked ? colors.track : colors.off,
          },
          [
            ui.box({
              key: "thumb",
              w: 12,
              h: 12,
              radius: 2,
              pin: { left: checked ? 17 : 3, top: 3 },
              fill: checked ? colors.paper : colors.thumb,
              layout: true,
            }),
            ui.box({
              w: 32,
              h: 18,
              radius: 3,
              pin: { left: 0, top: 0 },
              border: colors.stroke,
              borderWidth: 1,
              opacity: dark ? 0.13 : 0.11,
            }),
            ui.box({
              w: 32,
              h: 18,
              radius: 3,
              pin: { left: 0, top: 0 },
              outline: colors.stroke,
              outlineWidth: 2,
              opacity: dark ? 0.13 : 0.11,
              revealOnHover: true,
            }),
          ],
        ),
      ],
    );
  }
  // The template draws separators with ::before: they must not add to row height.
  const ruleLine = (indent = false) =>
    ui.box({ w: "full", h: 0, pl: inset + (indent ? 26 : 0), pr: inset }, [
      ui.box({ w: "full", h: 0 }, [
        ui.box({ pin: { left: 0, top: 0 }, w: "full", h: 1, fill: colors.edge }),
      ]),
    ]);
  const group = (key: string, label: string, rows: RuneNode[]) =>
    ui.col({ key, w: "full", gap: 7, layout: true }, [
      ui.text(label, { size: 15, lineHeight: 23, pl: 3, weight: "semibold", color: colors.ink }),
      ui.col({ key: key + ".rows", w: "full" }, rows),
    ]);
  const details = (key: string, rows: RuneNode[], indent = false) =>
    ui.col(
      {
        key: "options." + key,
        w: "full",
        pl: indent && !narrowSettings ? 26 : 0,
        pt: indent ? 4 : 6,
        pb: indent ? 9 : 10,
        fill: indent ? colors.soft : colors.group,
        ...reveal,
      },
      rows.flatMap((row, i) => (i ? [ruleLine(), row] : [row])),
    );
  const state = screen.preferences;
  const page = state.page();
  if (page.state === "idle")
    void Promise.resolve().then(() => {
      if (state.page().state === "idle") void state.load();
    });
  if (page.state === "error")
    return ui.col({ gap: 8 }, [note(page.message, true), button("Retry", () => void state.load())]);
  if (page.state !== "ready") return note(t("settings.loading"));
  const {
    draft,
    schema: { rules, path },
  } = page;
  const saved = draft.saved();
  if (!saved) return note(t("settings.unavailable"), true);
  const action = state.action();
  const content: RuneNode[] = [];
  if (action.state === "error") content.push(note(action.message, true));
  const copy = (text: string) => desktop.ctx.GetService("System").CopyText(text);
  function row(
    id: string,
    title: string,
    control?: RuneNode,
    description?: string,
    press?: () => void,
  ): RuneNode {
    // Keep the native search anchor for the host's targeted settings navigation.
    if (target === id) return ui.settingsRow({ id, title, description }, control);
    if (state.invalid.has(id) && description)
      return ui.col({ key: "invalid." + id, w: "full" }, [
        row(id, title, control),
        ui.text(description, {
          w: "full",
          px: inset,
          pt: 1,
          pb: 6,
          size: 12,
          lineHeight: 18,
          textAlign: "end",
          color: "status-danger-strong",
          wrap: true,
        }),
      ]);
    const duration = id === "toast.seconds";
    return ui.row(
      {
        key: "row." + id,
        w: "full",
        minH: duration ? 38 : 39,
        pb: duration ? 9 : 0,
        px: inset,
        gap: duration ? 6 : narrowSettings ? 8 : 12,
        align: "center",
        wrap: duration ? compactSettings : !press,
        layout: true,
        radius: 3,
        ...(press ? { hoverGroup: true, cursor: "pointer", onPress: press } : {}),
      },
      [
        ui.col(
          {
            grow: 1,
            minW: press || duration ? 0 : 100,
            shrink: true,
            gap: 4,
            pt: duration ? 0 : id === "toast.show" ? 4 : description ? 8 : 6,
            pb: duration ? 0 : description ? 8 : 6,
          },
          [
            ui.text(title, {
              size: 14,
              lineHeight: 19.6,
              color: colors.ink,
              weight: "medium",
              wrap: true,
            }),
            ...(description
              ? [
                  ui.text(description, {
                    size: 12,
                    lineHeight: 18,
                    wrap: true,
                    color: state.invalid.has(id) ? "status-danger-strong" : colors.hint,
                  }),
                ]
              : []),
          ],
        ),
        ...(control ? [control] : []),
      ],
    );
  }
  function reviewed(key: string, text: string, apply: () => void, fingerprint?: string) {
    const pending = state.review();
    if (!pending || pending.key !== key || pending.fingerprint !== fingerprint) return [];
    return [
      details("review." + key, [
        ui.col({ w: "full", gap: 6, px: inset, py: 8, fill: colors.group }, [
          note(text),
          ui.row({ gap: 8, justify: "end", w: "full" }, [
            button("Cancel", () => state.confirm()),
            button("Enable", () => {
              if (state.review() !== pending) return;
              state.confirm();
              apply();
            }),
          ]),
        ]),
      ]),
    ];
  }
  function setting(key: string) {
    const label = title(key);
    const rule = rules[key];
    const value = draft.value(key);
    const control = controlFor(key, rule);
    const invalid = state.invalid.get(key);
    const change = (next: unknown) =>
      state.edit(() => {
        state.invalid.delete(key);
        if (next == null) draft.reset(key);
        else draft.set(key, next);
      });
    let input: RuneNode | undefined;
    if (control.kind === "switch") {
      const set = (on: boolean) => {
        if (on && reviews[key]) return state.confirm({ key });
        change(on);
      };
      input = toggle(key, label, value === true, set, false);
      const help = "setting." + key + ".description";
      const description = hints[key] ?? (Object.hasOwn(en, help) ? t(help) : undefined);
      return ui.col({ key: "switch." + key, w: "full", layout: true }, [
        row(key, label, input, description, () => set(value !== true)),
        ...reviewed(key, reviews[key], () => change(true)),
      ]);
    }
    if (control.kind === "select") {
      const choices = control.options;
      input = picker(
        desktop.menus,
        {
          key,
          label,
          maxW: narrowSettings ? Math.floor((metrics.content - inset * 2) * 0.55) : 150,
          value: String(value),
          options: choices.map(({ value, words }) => ({
            value: String(value),
            label:
              key === pricing[0]
                ? priceLabel(value)
                : Object.hasOwn(en, words.key)
                  ? t(words.key, words.params)
                  : String(value),
          })),
          onChange(event) {
            const item = choices.find((option) => String(option.value) === event.value);
            if (item) change(item.value);
          },
        },
        { dark, width },
      );
    }
    if (control.kind === "number") {
      const inputText = editors.pending(key);
      const displayed = inputText ?? invalid ?? String(value ?? "");
      const draftNumber = typedNumber(control, displayed);
      const editingInvalid = draftNumber === undefined && displayed !== control.word;
      const field = editors.field(
        key,
        label,
        invalid ?? String(value ?? ""),
        (text) => {
          const next = text === control.word ? text : typedNumber(control, text);
          if (next === undefined) state.edit(() => state.invalid.set(key, text));
          else change(next);
        },
        editingInvalid,
        control.nullable ? "Auto" : undefined,
        {
          width: key === "toast.seconds" ? 32 : key.endsWith("Usd") ? 82 : 57,
          dark,
          saved: String(value ?? ""),
          cancel: () => state.invalid.delete(key),
        },
      );
      const step = (by: number) => {
        const next = typedNumber(control, String(Number(draftNumber) + by));
        const disabled = editingInvalid || next == null;
        return ui.box(
          {
            ...interactive,
            key: by < 0 ? "minus" : "plus",
            radius: 3,
            h: 25,
            w: compactSettings ? 22 : 25,
            py: 3,
            center: true,
            label: by < 0 ? "One second less" : "One second more",
            opacity: disabled ? 0.4 : 1,
            cursor: disabled ? "default" : "pointer",
            hover: disabled ? undefined : colors.hover,
            press: disabled ? undefined : colors.on,
            onPress: () => {
              if (disabled) return;
              editors.commit(key);
              if (state.invalid.has(key)) return;
              const updated = typedNumber(control, String(Number(draft.value(key)) + by));
              if (updated != null) change(updated);
            },
          },
          [
            ui.icon(by < 0 ? "quota-minus" : "quota-plus", {
              size: 14,
              color: disabled ? colors.dim : colors.ink,
            }),
          ],
        );
      };
      const unit = key.endsWith("Usd") ? "USD" : key === pricing[1] ? "days" : undefined;
      input =
        key === "toast.seconds"
          ? ui.row({ gap: narrowSettings ? 3 : 6, align: "center" }, [
              ui.row(
                {
                  ...interactive,
                  label: "Preview",
                  gap: 5,
                  align: "center",
                  px: narrowSettings ? 4 : 7,
                  h: 26,
                  radius: 3,
                  hover: colors.hover,
                  opacity: editingInvalid ? 0.4 : 1,
                  press: colors.on,
                  onPress: () => {
                    editors.commit(key);
                    if (!state.invalid.has(key))
                      screen.testToast(RESET_SAMPLE, Number(draft.value(key)));
                  },
                },
                [
                  ...(compactSettings
                    ? []
                    : [ui.icon("quota-bell", { size: 14, color: colors.ink })]),
                  ui.text("Preview", { size: 12, weight: "medium", color: colors.ink }),
                ],
              ),
              ui.row({ gap: 2, align: "center", radius: 3, fill: colors.group, pad: 2 }, [
                step(-1),
                field,
                ui.text("sec", { size: 12, color: colors.dim }),
                step(1),
              ]),
            ])
          : unit
            ? ui.row({ gap: 6, align: "center" }, [
                field,
                ui.text(unit, { size: 13, color: colors.ink }),
              ])
            : field;
    }
    const help = "setting." + key + ".description";
    const previewField =
      key === "toast.seconds" ||
      key === pricing[0] ||
      key === pricing[1] ||
      (PROVIDER_KEYS.cursor ?? []).includes(key) ||
      (PROVIDER_KEYS.opencode ?? []).includes(key);
    const description = !previewField && Object.hasOwn(en, help) ? t(help) : undefined;
    return row(key, label, input, invalid !== undefined ? t("settings.invalid") : description);
  }
  const fields = (keys: readonly string[]) =>
    keys.filter((key) => rules[key] && !rules[key].fileOnly).map(setting);
  const off = () => (draft.value(PROVIDERS_KEY) as string[] | undefined) ?? [];
  const providers: RuneNode[] = [];
  const expanded = state.providerDetails(
    target,
    Object.keys(PROVIDER_KEYS).find((id) => target && PROVIDER_KEYS[id].includes(target)),
  );
  let previousOpen = false;
  for (const { id, label } of saved.providers) {
    const found = screen.snapshot?.providers.find((p) => p.providerId === id);
    if (!found && !off().includes(id) && !(id === "custom" && saved.custom.length)) continue;
    const key = "provider." + id;
    const nested = PROVIDER_KEYS[id] ?? [];
    const enabled = isTicked(off(), id);
    const control = toggle(key, t("providers.switch", { name: label }), enabled, (on) =>
      state.edit(() => draft.set(PROVIDERS_KEY, withTick(off(), id, on))),
    );
    const open = expanded === id;
    if (providers.length && !open && !previousOpen) providers.push(ruleLine(true));
    previousOpen = open;
    providers.push(
      ui.row(
        {
          key: "row." + id,
          w: "full",
          minH: 39,
          px: inset,
          gap: narrowSettings ? 8 : 12,
          align: "center",
          radius: 3,
          fill: open ? colors.on : undefined,
          hover: !open && nested.length ? colors.hover : undefined,
          hoverTransition: 0.12,
          hoverGroup: !!nested.length,
          layout: true,
        },
        [
          ui.row(
            {
              key: "disclose." + id,
              grow: 1,
              shrink: true,
              minW: 0,
              minH: 36,
              align: "center",
              gap: 9,
              ...(nested.length
                ? {
                    role: "button",
                    focusable: true,
                    cursor: "pointer",
                    label: (open ? "Collapse " : "Expand ") + label,
                    onPress: () => state.toggleProviderDetails(id),
                  }
                : {}),
            },
            [
              ui.icon(providerIcon(id), {
                size: 17,
                color: enabled || open ? colors.ink : colors.dim,
                hoverGroupColor: colors.ink,
              }),
              ui.text(label, {
                size: 14,
                lineHeight: 19.6,
                weight: "medium",
                truncate: true,
                shrink: true,
                minW: 0,
                color: enabled || open ? colors.ink : colors.dim,
                hoverGroupColor: colors.ink,
                help: label,
              }),
              ...(nested.length ? [chevron(open, dark)] : []),
              ...(found?.error ? [note(t("providers.failing"), true)] : []),
            ],
          ),
          control,
        ],
      ),
    );
    if (open) {
      const options = fields(nested);
      if ((id === "cursor" || id === "opencode") && options.length) {
        const last = options.pop()!;
        options.push(
          ui.col({ w: "full" }, [
            last,
            ui.text(
              id === "cursor"
                ? "Enter a monthly amount to override your plan. Leave the billing day blank for calendar months."
                : "Leave blank to use the console budget or credit limit.",
              { size: 12, lineHeight: 18, color: colors.hint, wrap: true, px: inset, pt: 6, pb: 4 },
            ),
          ]),
        );
      }
      providers.push(details(id, options, true));
    }
  }
  for (const entry of saved.custom) {
    const { id, label, request } = entry;
    const key = "custom." + id;
    const open = expanded === key;
    const enabled = draft.customOn(id);
    const testKey = "test." + id;
    const test = state.providerTest(id, entry.fingerprint);
    const busy = test?.state === "saving";
    const testLabel = busy ? "Testing…" : test ? "Test again" : "Test";
    const canTest =
      enabled &&
      entry.enabled &&
      isTicked(off(), "custom") &&
      !draft.changedSinceReview(id) &&
      !busy;
    const review = state.review();
    const description = [
      draft.changedSinceReview(id) ? t("providers.custom.changed") : "",
      request
        ? t("providers.custom.remote", { key: request.key, url: request.url })
        : t("providers.custom.local"),
      request?.insecure ? t("providers.custom.insecure") : "",
    ]
      .filter(Boolean)
      .join(" ");
    const apply = (on: boolean) => {
      if (draft.saved()?.custom.find((item) => item.id === id)?.fingerprint === entry.fingerprint)
        state.edit(() => draft.switchCustom(id, on));
    };
    if (canTest && review?.key === testKey && review.fingerprint === entry.fingerprint) {
      const finish = (run: boolean) => {
        if (state.review() !== review) return;
        state.confirm();
        if (run) void state.testProvider(id, entry.fingerprint);
      };
      // Replace the settings controls while confirming: hidden switches and
      // editors must not receive clicks or keyboard input through the card.
      return ui.col(
        {
          key: "test.confirm",
          w: "full",
          align: "center",
          py: 18,
          px: 5,
          radius: 5,
          fill: ui.hex("#00000055"),
        },
        [
          ui.col(
            {
              w: Math.min(348, metrics.content - 10),
              pad: 18,
              gap: 8,
              radius: 6,
              border: colors.edge,
              fill: colors.paper,
              shadow: "floating",
            },
            [
              ui.text(`Test ${label}?`, {
                size: 15,
                weight: "semibold",
                color: colors.ink,
                wrap: true,
              }),
              ui.text(description, { size: 13, lineHeight: 20.8, color: colors.dim, wrap: true }),
              ui.text(request ? "This sends one quota request." : "This checks local usage only.", {
                size: 13,
                lineHeight: 20.8,
                color: colors.dim,
                wrap: true,
              }),
              ui.row(
                { w: "full", pt: 10, gap: 7, justify: "end", wrap: true },
                ["Cancel", "Run test"].map((text, index) =>
                  ui.box(
                    {
                      ...interactive,
                      key: testKey + "." + index,
                      label: text,
                      w: index ? 82 : 72,
                      h: 30,
                      center: true,
                      radius: 3,
                      fill: index ? colors.ink : colors.group,
                      hover: index ? colors.track : colors.hover,
                      press: index ? colors.dim : colors.on,
                      onPress: () => finish(index === 1),
                    },
                    [
                      ui.text(text, {
                        size: 13,
                        weight: "medium",
                        color: index ? colors.paper : colors.ink,
                      }),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ],
      );
    }
    const set = (on: boolean) => {
      if (on) state.confirm({ key, fingerprint: entry.fingerprint });
      else apply(false);
    };
    if (providers.length && !open && !previousOpen) providers.push(ruleLine(true));
    previousOpen = open;
    providers.push(
      ui.row(
        {
          key: "row." + key,
          w: "full",
          minH: 39,
          px: inset,
          gap: narrowSettings ? 8 : 12,
          align: "center",
          radius: 3,
          fill: open ? colors.on : undefined,
          hover: open ? colors.on : colors.hover,
          hoverGroup: true,
          hoverTransition: 0.12,
          layout: true,
        },
        [
          ui.row(
            {
              ...interactive,
              key: "disclose." + key,
              grow: 1,
              shrink: true,
              minW: 0,
              minH: 36,
              align: "center",
              gap: 9,
              hover: undefined,
              press: undefined,
              label: (open ? "Collapse " : "Expand ") + label,
              onPress: () => state.toggleProviderDetails(key),
            },
            [
              ui.icon(
                providerIcon(
                  screen.snapshot?.customRowProviders?.[`quota-providers.custom.${id}.`] ?? "",
                ),
                { size: 17, color: colors.dim },
              ),
              ui.text(label, {
                size: 14,
                lineHeight: 19.6,
                weight: "medium",
                truncate: true,
                shrink: true,
                minW: 0,
                color: enabled || open ? colors.ink : colors.dim,
                hoverGroupColor: colors.ink,
                help: label,
              }),
              ...(compactSettings
                ? []
                : [
                    ui.box({ px: 5, py: 1, radius: 2, fill: colors.edge }, [
                      ui.text("Custom", { size: 11, lineHeight: 16, color: colors.dim }),
                    ]),
                  ]),
              chevron(open, dark),
            ],
          ),
          toggle(key, t("providers.switch", { name: label }), enabled, set),
        ],
      ),
      ...(open
        ? [
            details(
              key,
              [
                row(
                  testKey,
                  "Quota request",
                  ui.row(
                    {
                      ...interactive,
                      label: testLabel,
                      px: 7,
                      h: 26,
                      radius: 3,
                      align: "center",
                      gap: 5,
                      fill: colors.on,
                      hover: canTest ? colors.edge : colors.on,
                      press: colors.on,
                      focusable: canTest,
                      cursor: canTest ? "pointer" : "default",
                      opacity: canTest || busy ? 1 : 0.5,
                      onPress: () => {
                        if (canTest)
                          state.confirm({ key: testKey, fingerprint: entry.fingerprint });
                      },
                    },
                    [ui.text(testLabel, { size: 12, weight: "medium", color: colors.ink })],
                  ),
                ),
                ui.col({ w: "full", gap: 6, px: inset, pt: 6, pb: 4 }, [
                  ui.text(description, {
                    size: 12,
                    lineHeight: 18,
                    color:
                      draft.changedSinceReview(id) || request?.insecure
                        ? "status-danger-strong"
                        : colors.hint,
                    wrap: true,
                  }),
                  ...(test && "message" in test
                    ? [
                        ui.row({ w: "full", gap: 5, align: "center" }, [
                          ...(test.state === "success"
                            ? [ui.icon("quota-check", { size: 14, color: colors.ink })]
                            : []),
                          ui.text(test.message, {
                            size: 12,
                            lineHeight: 18,
                            wrap: true,
                            shrink: true,
                            color: test.state === "error" ? "status-danger-strong" : colors.ink,
                          }),
                        ]),
                      ]
                    : []),
                  ui.text(
                    "Add or edit entries under providers.custom. Use credential names only.",
                    { size: 12, lineHeight: 18, color: colors.hint, wrap: true },
                  ),
                  ...(isSettingsFilePath(path)
                    ? [
                        ui.box({ w: "full", px: 8, py: 6, radius: 3, fill: colors.edge }, [
                          ui.text(path, {
                            size: 12,
                            lineHeight: 18,
                            mono: true,
                            color: colors.ink,
                            wrap: true,
                          }),
                        ]),
                      ]
                    : []),
                ]),
              ],
              true,
            ),
          ]
        : []),
      ...reviewed(
        key,
        `Enable ${label} for future quota checks? ${description}`,
        () => apply(true),
        entry.fingerprint,
      ),
    );
  }
  const section = state.section(
    target,
    target && pricing.includes(target)
      ? "pricing"
      : target && (advanced.includes(target) || target === "file.path")
        ? "advanced"
        : undefined,
  );
  function disclosure(id: string, label: string, detail: string, provider = false) {
    const open = (provider ? expanded : section) === id;
    return ui.row(
      {
        ...interactive,
        key: "disclose." + id,
        w: "full",
        gap: 10,
        px: inset,
        py: 4,
        minH: 40,
        align: "center",
        radius: 3,
        layout: true,
        fill: open ? colors.on : undefined,
        hover: open ? colors.on : colors.hover,
        hoverGroup: true,
        hoverTransition: 0.12,
        label: (open ? "Collapse " : "Expand ") + label,
        onPress: () => (provider ? state.toggleProviderDetails(id) : state.toggleSection(id)),
      },
      [
        ui.text(label, {
          size: 14,
          lineHeight: 19.6,
          color: colors.ink,
          weight: "medium",
          grow: 1,
          wrap: true,
        }),
        ui.text(detail, {
          ...body,
          color: colors.dim,
          textAlign: "end",
          shrink: true,
          minW: 0,
          truncate: true,
          help: detail,
        }),
        chevron(open, dark),
      ],
    );
  }
  const providerCount = providers.length;
  if (!saved.custom.length) {
    providers.push(disclosure("custom-guide", "Custom providers", "None configured", true));
    if (expanded === "custom-guide")
      providers.push(
        details("custom", [
          ui.col({ w: "full", gap: 6 }, [
            ui.text(
              "Add a definition under providers.custom in the settings file. Reference credentials by name, then review the request here before enabling it.",
              { size: 12, lineHeight: 18, color: colors.hint, wrap: true, px: inset, pt: 6, pb: 4 },
            ),
            ...(isSettingsFilePath(path)
              ? [
                  ui.box({ px: inset, w: "full" }, [
                    ui.box({ px: 8, py: 6, radius: 3, fill: colors.edge, w: "full" }, [
                      ui.text(path, {
                        size: 12,
                        lineHeight: 18,
                        mono: true,
                        color: colors.ink,
                        wrap: true,
                      }),
                    ]),
                  ]),
                ]
              : []),
          ]),
        ]),
      );
  }
  content.push(
    group("providers", "Providers", [
      ui.col(
        { key: "provider-list", w: "full", fill: colors.group, radius: 3 },
        providers.slice(0, providerCount),
      ),
      ...providers.slice(providerCount),
    ]),
    group("resets", "Quota resets", [
      ...fields([resets[0]]),
      ...(draft.value("toast.show") || target === "toast.seconds"
        ? [...fields(["toast.seconds"])]
        : []),
      ruleLine(),
      ...fields([resets[2]]),
    ]),
  );
  const source = String(draft.value(pricing[0]));
  const narrow = desktop.narrowPanel.Get();
  const selectWidth = (next: boolean) => {
    if (next !== narrow) desktop.narrowPanel.Set(next);
  };
  const widths = choiceGroup(
    "row",
    {
      key: panelWidth,
      label: title(panelWidth),
      role: "group",
      gap: 2,
      pad: 2,
      radius: 4,
      fill: colors.group,
    },
    ["Wide", "Narrow"].map((label, index) => {
      const selected = narrow === (index === 1);
      return ui.box(
        {
          ...interactive,
          key: `${panelWidth}.${index}`,
          label: label + (selected ? ", selected" : ""),
          w: compactSettings ? 56 : 64,
          h: 26,
          center: true,
          radius: 2,
          fill: selected ? colors.paper : undefined,
          hover: selected ? colors.paper : colors.hover,
          press: selected ? colors.paper : colors.on,
          shadow: selected ? "raised" : undefined,
          outline: selected ? colors.edge : undefined,
          outlineWidth: selected ? 0.5 : undefined,
          onPress: () => selectWidth(index === 1),
        },
        [
          ui.text(label, {
            size: 13,
            lineHeight: 18.2,
            color: selected ? colors.ink : colors.dim,
            weight: selected ? "semibold" : "medium",
          }),
        ],
      );
    }),
    selectWidth,
  );
  const data = [
    row(panelWidth, title(panelWidth), widths),
    ruleLine(),
    ...fields([chart]),
    disclosure("pricing", "API pricing", priceLabel(source)),
  ];
  if (section === "pricing") {
    const start = data.length;
    data.push(
      ...fields(
        pricing.filter((key) => key !== pricing[1] || source !== "bundled" || target === key),
      ),
    );
    const prices = state.prices();
    data.push(
      row(
        "prices",
        "Estimated API cost",
        button(
          prices.state === "saving" ? "Refreshing…" : "Refresh prices",
          () => void state.download(),
          prices.state === "saving",
        ),
        "message" in prices
          ? prices.message
          : "Usage shows estimated API costs. Your actual bill may differ.",
      ),
    );
    data.push(details("pricing", data.splice(start)));
  }
  if (section !== "pricing" && section !== "advanced") data.push(ruleLine());
  data.push(disclosure("advanced", "Advanced", "Export, telemetry & files"));
  if (section === "advanced") {
    const start = data.length;
    data.push(...fields(advanced));
    if (isSettingsFilePath(path))
      data.push(
        ui.col({ w: "full", px: inset, pb: 4, gap: 6 }, [
          // The path and its help belong below the row, not in the switch label.
          target === "file.path"
            ? ui.settingsRow(
                { id: "file.path", title: "Settings file" },
                button("Copy path", () => copy(path)),
              )
            : ui.row({ w: "full", minH: 39, align: "center", gap: 12 }, [
                ui.text("Settings file", {
                  size: 14,
                  lineHeight: 19.6,
                  weight: "medium",
                  color: colors.ink,
                  grow: 1,
                }),
                button("Copy path", () => copy(path)),
              ]),
          ui.box({ w: "full", px: 8, py: 6, radius: 3, fill: colors.edge }, [
            ui.text(path, {
              size: 12,
              lineHeight: 18,
              mono: true,
              color: colors.ink,
              wrap: true,
            }),
          ]),
          ui.text("Edit the export and Claude CLI paths in this file.", {
            size: 12,
            lineHeight: 18,
            color: colors.hint,
            wrap: true,
          }),
        ]),
      );
    const report = state.info.status;
    data.push(
      row(
        "status",
        en["window.title"],
        report.state === "ready" ? button("Copy diagnostics", () => copy(report.text)) : undefined,
        report.state === "error" ? report.message : undefined,
      ),
    );
    const notices = state.info.notices;
    if (notices.state === "ready" && notices.text !== t("plugin.noNotices"))
      data.push(row("notices", "Notices", undefined, notices.text));
    data.push(details("advanced", data.splice(start)));
  }
  content.push(group("data", "Usage & data", data));
  return ui.col({ gap: 20, w: "full", minW: 0 }, content);
}

export function registerSettings(desktop: Desktop, editors: Editors) {
  return desktop.ctx.AddSettingsPage({
    id: "quota",
    title: en["settings.title"],
    description: en["window.title"],
    icon: "quota-vapor",
    entries: [...resets, panelWidth, chart, ...pricing, ...advanced].map((id) => ({
      id,
      title: title(id),
    })),
    render(_view, props) {
      const screen = desktop.current();
      return editors.render(() =>
        screen
          ? renderPage(desktop, screen, editors, props.target, _view.dark ?? true)
          : note(t("settings.unavailable"), true),
      );
    },
  });
}
