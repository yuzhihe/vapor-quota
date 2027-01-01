// The subset of Desktop's plugin contract 1.21 used by this window.
export type RuneConnection = { Disconnect(): void };
export type RuneSignal<T = void> = { Connect(callback: (value: T) => void): RuneConnection };
export type RuneSession = { id: string; directory: string; serverId: string; parentId?: string };
export type RuneEvent = {
  type: string;
  serverId: string;
  server?: string;
  directory?: string;
  data: unknown;
};
export type RuneServer = {
  RpcAsync(
    id: string,
    method: string,
    input: unknown,
    options: {
      server?: string;
      directory?: string;
      timeout: number;
    },
  ): Promise<{ ok: boolean; status: number; json?: unknown; error?: string }>;
  OnEvent(prefix: string, options: { server?: string }): RuneSignal<RuneEvent>;
  Connected: RuneSignal<boolean>;
};
export type RuneContribution = { Refresh(): void; Withdraw(): void };
export type RuneNode = object;
export type RuneView = {
  readonly dark?: boolean;
  readonly reducedMotion?: boolean;
  Memo(key: string, version: string, build: () => RuneNode | null): RuneNode | null;
  Handler(fn: () => void): () => void;
};
export type RuneColor = string | object;
export type RuneLayout = {
  opacity?: number;
  key?: string;
  label?: string;
  help?: string;
  pt?: number;
  pb?: number;
  pl?: number;
  pr?: number;
  pin?: { left: number; top: number } | { left: number; bottom: number; top?: never };
  pad?: number;
  px?: number;
  py?: number;
  w?: number | "full";
  h?: number | "full";
  grow?: number;
  shrink?: boolean;
  minW?: number;
  minH?: number;
  maxH?: number;
  maxW?: number;
};
export type RuneBox = RuneLayout & {
  role?: "button" | "switch" | "list" | "group";
  focusable?: boolean;
  focusGroup?: boolean;
  hover?: RuneColor;
  press?: RuneColor;
  pressScale?: number;
  shadow?: "raised" | "floating";
  menuTrigger?: boolean;
  loop?: string;
  exit?: string;
  matched?: string;
  hoverTransition?: number;
  layout?: boolean;
  rotate?: number;
  enter?: string;
  cursor?: "pointer" | "default" | "grabbing" | "text";
  onDrag?: (event: { phase?: "down" | "move" | "up"; fx?: number }) => void;
  hoverGroup?: boolean;
  hoverGroupColor?: RuneColor;
  offset?: { x: number; y: number };
  revealOnHover?: boolean;
  onHover?: (event: { entered?: boolean }) => void;
  gap?: number;
  wrap?: boolean;
  justify?: "end" | "between";
  fill?: RuneColor;
  gradient?: RuneColor[];
  angle?: number;
  radius?: number;
  border?: RuneColor;
  borderWidth?: number;
  outline?: RuneColor;
  outlineWidth?: number;
  scrollY?: boolean;
  scrollX?: boolean;
  clip?: boolean;
  align?: "center" | "start";
  center?: boolean;
  onPress?: () => void;
};
export type RuneEditor = {
  Text(): string;
  SetText(text: string): void;
  Focused(): boolean;
  Focus(): void;
  Blur(): void;
  Version(): number;
  Changed: RuneSignal<string>;
  Submitted: RuneSignal<string>;
  KeyPressed?: RuneSignal<string>;
  FocusChanged: RuneSignal<boolean>;
};
export type RuneEntry = { id: string; title: string; description?: string; keywords?: string };
export type RuneDrop = {
  group?: string;
  data?: string;
  placement?: "before" | "inside" | "after";
};
export type RuneUI = {
  icon(
    name: string,
    props: {
      size: number;
      color: RuneColor;
      hoverGroupColor?: RuneColor;
      offset?: { x: number; y: number };
    },
  ): RuneNode;
  dragItem?(
    props: RuneLayout & { group: string; data: string; disabled?: boolean },
    children: RuneNode[],
  ): RuneNode;
  dropZone?(
    props: RuneLayout & { group: string; onDrop(event: RuneDrop): void },
    children: RuneNode[],
  ): RuneNode;
  frame?(
    props: RuneBox & {
      direction?: "row" | "col";
      keys?: string[];
      onKey?(event: { keyName?: string }): void;
    },
    children: RuneNode[],
  ): RuneNode;
  surface?(
    props: RuneLayout & {
      onScroll?(event: { dx: number; dy: number; shift?: boolean; precise?: boolean }): void;
      onPointerDown?(event: { x: number; button: string }): void;
      onPointerMove?(event: { x: number; buttons: number; inside: boolean }): void;
      onPointerUp?(): void;
    },
  ): RuneNode;
  switch(
    props: RuneLayout & {
      checked: boolean;
      disabled?: boolean;
      onChange(event: { checked: boolean }): void;
    },
  ): RuneNode;
  select(
    props: RuneLayout & {
      value?: string;
      options: { value: string; label: string }[];
      placeholder?: string;
      onChange(event: { value: string }): void;
    },
  ): RuneNode;
  pill(
    props: RuneLayout & { key: string; text: string; pressed?: boolean; onPress(): void },
  ): RuneNode;
  field(
    props: RuneLayout & {
      editor: RuneEditor;
      invalid?: boolean;
      placeholder?: string;
      variant?: "bare";
      keys?: string[];
    },
  ): RuneNode;
  tooltip?(props: RuneLayout & { side: "top" }, children: RuneNode[]): RuneNode;
  settingsRow(props: RuneLayout & RuneEntry, control?: RuneNode): RuneNode;
  settingsList(props: RuneLayout & { title?: string }, rows: RuneNode[]): RuneNode;
  hex(code: string): RuneColor;
  divider?(props?: RuneLayout & { color?: RuneColor; vertical?: boolean }): RuneNode;
  box(props: RuneBox, children?: RuneNode[]): RuneNode;
  canvas?(
    props: RuneLayout & {
      shapes: {
        kind: "line";
        from: [number, number];
        to: [number, number];
        color: RuneColor;
        width: number;
      }[];
    },
  ): RuneNode;
  row(props: RuneBox, children: RuneNode[]): RuneNode;
  col(props: RuneBox, children: RuneNode[]): RuneNode;
  text(
    text: string,
    props: RuneLayout & {
      color?: RuneColor;
      hoverGroupColor?: RuneColor;
      size?: number;
      weight?: "semibold" | "medium";
      lineHeight?: number;
      tabular?: boolean;
      textAlign?: "start" | "end" | "center";
      noWrap?: boolean;
      truncate?: boolean;
      mono?: boolean;
      wrap?: boolean;
    },
  ): RuneNode;
  button(
    props: RuneLayout & {
      text: string;
      size?: "small";
      variant?: "ghost" | "primary" | "neutral";
      loading?: boolean;
      disabled?: boolean;
      onPress: () => void;
    },
  ): RuneNode;
};
export type RuneProps = {
  active?: boolean;
  pane?: "side" | "split" | "bottom";
  placement?: "side" | "mobile";
  sessionId?: string;
  directory?: string;
  server?: string;
  width?: number;
  compact?: boolean;
};
export type RunePill = {
  label: string;
  icon: string;
  title?: string;
  tone?: "success" | "warning" | "danger";
};
export type RuneRender = (view: RuneView, props: RuneProps) => RuneNode | null;
export type RuneServices = {
  Store: {
    Value(
      name: string,
      initial: boolean,
    ): {
      Get(): boolean;
      Set(value: boolean): void;
      Changed: RuneSignal<boolean>;
    };
  };
  Popover: {
    Open(spec: {
      id: string;
      anchorKey: string;
      triggerKey: string;
      gap: number;
      side?: "bottom";
      align?: "end";
    }): void;
    IsOpen(id: string): boolean;
    Close(): void;
  };
  Menu?: {
    OpenAsync(spec: {
      anchorKey: string;
      label: string;
      minWidth: number;
      items: { id: string; title: string; checked: boolean; icon?: string }[];
    }): Promise<string | null>;
  };
  App: { VisibilityChanged?: RuneSignal<boolean> };
  Composer: { Directory(): string };
  Server: RuneServer;
  Servers: { Current(): string | null; Changed?: RuneSignal<[]> };
  Sessions: {
    Routed(): RuneSession | null;
    RoutedChanged: RuneSignal<RuneSession | undefined>;
    Changed: RuneSignal<RuneSession>;
  };
  System: { CopyText(text: string): void };
  Layout: {
    OpenSettings(pageId?: string): void;
    Narrow(): boolean;
  };
  Dialog: { Open(id: string): void; Close(): void; IsOpen(id: string): boolean };
  I18n: { Date(ms: number, style: "monthDayTime"): string };
  Theme: { Current(): { id: string } };
  Toast: {
    Show(spec: {
      title: string;
      description: string;
      variant: "default" | "success" | "error";
      duration: number;
      actions?: { label: string; run(): void }[];
    }): { Dismiss(): void };
  };
};
export type RuneContext = {
  readonly id: string;
  GetService<K extends keyof RuneServices>(key: K): RuneServices[K];
  Disposing: RuneSignal;
  CreateEditor(initial?: string): RuneEditor;
  AddPopover?(spec: {
    id: string;
    width?: number;
    render(view: RuneView): RuneNode | null;
  }): RuneContribution;
  AddSettingsPage(spec: {
    id: string;
    title: string;
    description: string;
    icon: string;
    entries: RuneEntry[];
    render(view: RuneView, props: { target?: string }): RuneNode | null;
    renderActions?(view: RuneView): RuneNode | null;
  }): RuneContribution;
  AddCommand(spec: { id: string; title: string; run(): void }): RuneContribution;
  AddComposerPill(spec: {
    id: string;
    show(props: RuneProps): RunePill | null;
    run(props: RuneProps): void;
  }): RuneContribution;
  AddSlot(spec: {
    id: string;
    at: "window.bottom" | "session.header";
    order?: number;
    render: RuneRender;
  }): RuneContribution;
  AddDialog(spec: {
    onDismiss?(): void;
    size?: "tall";
    radius?: number;
    id: string;
    title: string;
    render(view: RuneView): RuneNode | null;
  }): RuneContribution;
};
