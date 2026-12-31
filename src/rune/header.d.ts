import type { RuneColor, RuneContext, RuneNode, RuneView } from "./host-types.js";
import type { Screen } from "./surfaces.js";
export function quotaMonoBar(
  percent: number,
  width: number,
  low?: boolean,
  panel?: { dim: RuneColor; background: RuneColor },
): RuneNode;
export function providerIcon(id: string): string;
export function topQuota(
  screen: Omit<Screen, "snapshot"> & { snapshot?: Screen["snapshot"] },
  view: RuneView,
  width?: number,
  selected?: string,
): RuneNode;
export function watchHeaderProvider(
  ctx: RuneContext,
  refresh: () => void,
): () => string | undefined;
