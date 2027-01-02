import type { UsageModelRow } from "../core/usage.js";

// Strip a routing namespace only when the *model family* also matches. For
// instance, openai/private and anthropic/private are unrelated deployment ids.
const families: [RegExp, RegExp][] = [
  [/^openai$/u, /^(?:gpt-|o[134](?:-|$)|codex-)/u],
  [/^anthropic$/u, /^claude-/u],
  [/^google$/u, /^(?:gemini|gemma)-/u],
  [/^deepseek(?:-ai)?$/u, /^deepseek-/u],
  [/^meta(?:-llama)?$/u, /^llama-?/u],
  [/^(?:alibaba|qwen)$/u, /^qwen(?:\d|-)/u],
  [/^mistral(?:ai)?$/u, /^(?:mistral|mixtral|codestral|devstral)-/u],
  [/^x-?ai$/u, /^grok-/u],
  [/^moonshot(?:ai)?$/u, /^kimi-/u],
  [/^z-?ai$/u, /^glm-/u],
  [/^minimax(?:ai)?$/u, /^minimax-/u],
];

function identity(model: UsageModelRow) {
  const raw = model.catalogModelID ?? model.modelID;
  const parts = raw.toLowerCase().split("/");
  const id = parts.at(-1)!;
  if (
    parts.length <= 2 &&
    families.some(
      ([vendor, family]) => (parts.length === 1 || vendor.test(parts[0])) && family.test(id),
    )
  )
    return id;
  // Require exact case for unknown custom ids. Keep dates and speed tiers intact.
  return raw;
}

function displayName(id: string, members: UsageModelRow[]) {
  const snapshot = /^deepseek-v4\.1-flash-(\d{4})$/u.exec(id);
  if (snapshot) return `DeepSeek V4.1 Flash ${snapshot[1]}`;
  const names = [...new Set(members.map((m) => m.modelID))].sort();
  if (names.length === 1) return names[0];
  return names.find((name) => !name.includes("/")) ?? id;
}

export function modelAliasGroups(models: readonly UsageModelRow[]) {
  const buckets = new Map<string, UsageModelRow[]>();
  for (const model of models) {
    const id = identity(model);
    const members = buckets.get(id) ?? [];
    members.push(model);
    buckets.set(id, members);
  }
  const groups: { key: string; name: string; models: UsageModelRow[] }[] = [];
  for (const [id, members] of buckets) {
    // If one provider exposes two distinct routes for this identity, do not
    // silently collapse them. Keep their original names and provenance visible.
    const ambiguous = new Set(members.map((m) => m.providerID)).size !== members.length;
    if (ambiguous) {
      for (const m of members)
        groups.push({
          key: `${m.providerID}\n${m.modelID}`,
          name: `${m.providerID}/${m.modelID}`,
          models: [m],
        });
    } else {
      const first = members[0];
      groups.push({
        key: members.length > 1 ? `model:${id}` : `${first.providerID}\n${first.modelID}`,
        name: displayName(id, members),
        models: members,
      });
    }
  }
  return groups;
}
