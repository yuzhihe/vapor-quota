/** The snapshot's display settings, with the Settings page's unsaved changes on top. */
import type { QuotaSnapshot } from "../core/types.js";
import { settingsFromValues, type SurfaceSettings } from "../settings/display.js";

export function surfaceSettings(
  snapshot: QuotaSnapshot | undefined,
  preview?: Readonly<Record<string, unknown>>,
): SurfaceSettings {
  const settings = settingsFromValues({ ...snapshot?.settings?.values, ...preview });
  // Native rounded bars need no special font. Terminals use plain blocks.
  settings.layout.bar = "rounded-blocks";
  return settings;
}
