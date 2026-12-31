import { providerIcon } from "./header.js";
import type {
  RuneContext,
  RuneEditor,
  RuneConnection,
  RuneNode,
  RuneServices,
  RuneUI,
} from "./host-types.js";
import { choiceGroup, interactive, panelColors, ui } from "./theme.js";

export function emptyState(
  dark: boolean,
  message: string,
  action?: { label: string; run(): void },
): RuneNode {
  const colors = panelColors(dark);
  return ui.col({ key: "empty", w: "full", py: 32, px: 12, gap: 8, align: "center" }, [
    ui.text(message, {
      size: 13,
      lineHeight: 18.2,
      color: colors.dim,
      wrap: true,
      textAlign: "center",
    }),
    ...(action
      ? [
          ui.box(
            {
              ...interactive,
              label: action.label,
              fill: colors.group,
              hover: colors.on,
              press: colors.on,
              px: 10,
              py: 5,
              radius: 3,
              onPress: action.run,
            },
            [
              ui.text(action.label, {
                size: 13,
                lineHeight: 18.2,
                weight: "medium",
                color: colors.ink,
              }),
            ],
          ),
        ]
      : []),
  ]);
}

type Choice = Parameters<RuneUI["select"]>[0] & { key: string; label: string };
// One anchored list per window. Only keep callbacks for the current route.
export function createChoices(ctx: RuneContext) {
  if (!ctx.AddPopover) return;
  const popover = ctx.GetService("Popover");
  if (!popover) return;
  type Spec = Parameters<NonNullable<RuneServices["Menu"]>["OpenAsync"]>[0];
  let active: { id: string; spec: Spec; resolve: (value: string | null) => void } | undefined;
  function cancel() {
    const previous = active;
    active = undefined;
    if (!previous) return;
    if (popover.IsOpen(previous.id)) popover.Close();
    previous.resolve(null);
  }
  const addPopover = ctx.AddPopover.bind(ctx);
  const lists = [166, 225, 285].map((width) =>
    addPopover({
      id: `quota-choices-${width}`,
      width,
      render(view) {
        const current = active;
        if (!current) return null;
        const { spec } = current;
        const dark = view.dark ?? true;
        const colors = panelColors(dark);
        return choiceGroup(
          "col",
          {
            // Popovers are measured before their anchor has a width. Give
            // Rune a concrete basis so the text cannot collapse to zero.
            w: width,
            minW: width,
            label: spec.label,
            role: "list",
            pad: 5,
            gap: 2,
            radius: 7,
            outline: colors.edge,
            outlineWidth: 1,
            shadow: "floating",
            enter: view.reducedMotion ? undefined : "fade spring:0.165",
            exit: view.reducedMotion ? undefined : "fade spring:0.105",
            fill: colors.menu,
            scrollY: true,
          },
          spec.items.map((item) =>
            ui.row(
              {
                ...interactive,
                key: item.id,
                label: item.title + (item.checked ? ", selected" : ""),
                w: width - 10,
                h: 32,
                px: 9,
                gap: 9,
                align: "center",
                radius: 4,
                hover: colors.hover,
                press: colors.on,
                hoverTransition: view.reducedMotion ? 0 : 0.095,
                onPress() {
                  if (active !== current || !popover.IsOpen(current.id)) return;
                  active = undefined;
                  popover.Close();
                  current.resolve(item.id);
                },
              },
              [
                ...(item.icon ? [ui.icon(item.icon, { size: 16, color: colors.dim })] : []),
                ui.text(item.title, {
                  size: 13,
                  lineHeight: 18.2,
                  color: colors.ink,
                  w: width - 53 - (item.icon ? 25 : 0),
                  truncate: true,
                  noWrap: true,
                }),
                ui.box(
                  { w: 16, h: 16, center: true },
                  item.checked ? [ui.icon("quota-check", { size: 15, color: colors.ink })] : [],
                ),
              ],
            ),
          ),
        );
      },
    }),
  );
  return {
    contribution: {
      Withdraw() {
        cancel();
        for (const list of lists) list.Withdraw();
      },
    },
    cancel,
    menu: {
      OpenAsync(spec: Spec) {
        cancel();
        return new Promise<string | null>((resolve) => {
          const desired = Math.max(
            ...spec.items.map((item) => 59 + (item.icon ? 25 : 0) + item.title.length * 6.5),
          );
          const id = `quota-choices-${desired <= 166 ? 166 : desired <= 225 ? 225 : 285}`;
          active = { id, spec, resolve };
          popover.Open({ id, anchorKey: spec.anchorKey, triggerKey: spec.anchorKey, gap: 5 });
        });
      },
    },
  };
}
export function picker(
  menu: RuneServices["Menu"],
  props: Choice,
  style = { dark: true, width: 480 },
) {
  const { key, label, value, options, onChange } = props;
  const text = options.find((item) => item.value === value)?.label;
  if (!menu?.OpenAsync || !text) return ui.select(props);
  const colors = panelColors(style.dark);
  const filter = key.startsWith("filter.");
  const group = key === "group";
  const small = filter && style.width <= 360;
  const provider = key === "filter.provider";
  const size = small ? 12 : 13;
  // The all-providers value is empty; native menu item IDs must be nonempty.
  const entries = options.map((option, index) => ({
    id: key + "." + index,
    title: option.label,
    checked: option.value === value,
    ...(provider && option.value ? { icon: providerIcon(option.value) } : {}),
  }));
  return ui.row(
    {
      ...interactive,
      key,
      label: `${label}: ${text}`,
      menuTrigger: true,
      w: key === "filter.range" ? (small ? 83 : 91) : undefined,
      shrink: true,
      minW: 0,
      maxW: props.maxW,
      align: "center",
      gap: filter ? 7 : 5,
      h: filter ? 28 : 29,
      pl: small ? 4 : filter ? 6 : 7,
      pr: small ? 4 : filter ? 6 : group ? 7 : 1,
      offset: group ? { x: -7, y: 0 } : undefined,
      radius: 4,
      hoverGroup: true,
      hover: colors.hover,
      press: colors.on,
      hoverTransition: 0.12,
      onPress() {
        void menu.OpenAsync({ anchorKey: key, label, minWidth: 148, items: entries }).then(
          (id) => {
            const next = options[entries.findIndex((entry) => entry.id === id)];
            if (next && next.value !== value) onChange({ value: next.value });
          },
          () => {},
        );
      },
    },
    [
      ...(provider && value ? [ui.icon(providerIcon(value), { size: 15, color: colors.dim })] : []),
      ui.text(text, {
        size,
        lineHeight: size * 1.4,
        color: filter || group ? colors.dim : colors.ink,
        hoverGroupColor: colors.ink,
        truncate: true,
        shrink: true,
        minW: 0,
        tabular: true,
      }),
      ui.box({ w: 12, h: 15, center: true }, [
        ui.icon("quota-pair", { size: 12, color: colors.dim }),
      ]),
    ],
  );
}

type Field = {
  editor: RuneEditor;
  change(text: string): void;
  saved: string;
  pending: boolean;
  syncing: boolean;
  cancel?: () => void;
  connections: RuneConnection[];
};

// Desktop owns editors for the window lifetime. Reuse disconnected editors when
// rows change, leaving every field still on screen (and its focus) intact.
export function createEditors(ctx: RuneContext, refresh: () => void) {
  const fields = new Map<string, Field>();
  const spare: RuneEditor[] = [];
  const rendered = new Set<string>();
  function release(key: string, field: Field) {
    for (const connection of field.connections) connection.Disconnect();
    fields.delete(key);
    spare.push(field.editor);
  }
  function detach() {
    for (const [key, field] of fields) release(key, field);
    rendered.clear();
  }
  function commit(field: Field) {
    if (!field.pending) return;
    field.pending = false;
    field.change(field.editor.Text());
  }
  function setText(field: Field, text: string) {
    field.syncing = true;
    try {
      field.editor.SetText(text);
    } finally {
      field.syncing = false;
    }
  }
  function bind(
    key: string,
    initial: string,
    change: (text: string) => void,
    deferred: boolean,
    cancel?: () => void,
  ) {
    rendered.add(key);
    let field = fields.get(key);
    if (!field) {
      const reused = spare.pop();
      if (reused?.Focused()) reused.Blur();
      const editor = reused ?? ctx.CreateEditor(initial);
      const created: Field = {
        editor,
        change,
        saved: initial,
        pending: false,
        syncing: false,
        connections: [],
      };
      created.connections.push(
        editor.Changed.Connect((text) => {
          if (created.syncing) return;
          if (!deferred) return created.change(text);
          created.pending = true;
          refresh();
        }),
        editor.Submitted.Connect(() => commit(created)),
        editor.FocusChanged.Connect((focused) => {
          if (!focused) commit(created);
          refresh();
        }),
      );
      if (deferred && editor.KeyPressed)
        created.connections.push(
          editor.KeyPressed.Connect((name) => {
            if (name !== "Escape") return;
            created.pending = false;
            setText(created, created.saved);
            created.cancel?.();
            refresh();
          }),
        );
      fields.set(key, created);
      field = created;
    }
    const { editor } = field;
    if (
      !field.pending &&
      editor.Text() !== initial &&
      (!editor.Focused() || field.saved !== initial)
    )
      setText(field, initial);
    field.change = change;
    field.saved = initial;
    field.cancel = cancel;
    return editor;
  }
  return {
    pending(key: string) {
      const field = fields.get(key);
      return field?.pending ? field.editor.Text() : undefined;
    },
    commit(key: string) {
      const field = fields.get(key);
      if (field) commit(field);
    },
    field(
      key: string,
      label: string,
      text: string,
      change: (text: string) => void,
      invalid = false,
      placeholder?: string,
      inline?: { width: number; dark?: boolean; saved?: string; cancel?(): void },
    ) {
      const duration = key === "toast.seconds";
      const numeric = !key.startsWith("range.");
      const editor = bind(key, text, change, numeric, inline?.cancel);
      const bound = fields.get(key)!;
      if (inline?.saved !== undefined) bound.saved = inline.saved;
      const w = inline?.width ?? 132;
      const colors = panelColors(inline?.dark ?? true);
      const displayValue = numeric && !editor.Focused() && editor.Text();
      const field = ui.field({
        key,
        label,
        editor,
        variant: "bare",
        keys: numeric && editor.KeyPressed && (bound.pending || invalid) ? ["Escape"] : undefined,
        invalid,
        opacity: displayValue ? 0 : 1,
        placeholder,
        w: numeric
          ? Math.min(
              w - (duration ? 4 : 8),
              Math.max(10, (editor.Text() || placeholder || "").length * 8 + 3),
            )
          : "full",
        shrink: true,
        minW: 0,
      });
      return ui.box(
        {
          key: "field." + key,
          cursor: "text",
          onPress: () => editor.Focus(),
          w,
          h: duration ? 24 : 28,
          px: duration ? 2 : numeric ? 4 : 7,
          py: duration ? 2 : numeric ? 4 : 5,
          radius: duration ? 2 : numeric ? 3 : 4,
          fill: key.startsWith("range.") ? colors.group : colors.paper,
          border: numeric && !duration ? colors.fieldBorder : undefined,
          borderWidth: numeric && !duration ? 1 : undefined,
          outline: invalid ? colors.warn : editor.Focused() ? colors.ring : undefined,
          outlineWidth: editor.Focused() ? 2 : 1,
          shrink: true,
          minW: 0,
        },
        [
          numeric
            ? ui.box({ w: "full", h: "full", center: true }, [
                ...(displayValue
                  ? [
                      ui.text(displayValue, {
                        key: "number",
                        size: 13,
                        lineHeight: 18,
                        tabular: true,
                        w: "full",
                        noWrap: true,
                        color: colors.ink,
                        textAlign: "center",
                        weight: duration ? "medium" : undefined,
                      }),
                    ]
                  : []),
                field,
              ])
            : field,
        ],
      );
    },
    version: () => Array.from(fields.values(), (field) => field.editor.Version()).join(","),
    render<T>(build: () => T) {
      rendered.clear();
      const page = build();
      for (const [key, field] of fields) if (!rendered.has(key)) release(key, field);
      return page;
    },
    detach,
    dispose() {
      detach();
      spare.length = 0;
    },
  };
}
export type Editors = ReturnType<typeof createEditors>;
