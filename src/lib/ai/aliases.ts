import { fail, ok, type Result } from "@/lib/result";

/**
 * Prompts never contain uuids: items are `i1…`, bullets `i1.b2`. After the model answers, aliases
 * map back to real ids; an alias that does not map is a fabrication failure (spec §5).
 */
export interface AliasSource {
  id: string;
  bullets: { id: string }[];
}

export type AliasTarget =
  { kind: "item"; itemId: string } | { kind: "bullet"; itemId: string; bulletId: string };

const ALIAS = /^i([1-9]\d*)(?:\.b([1-9]\d*))?$/;

export function buildAliases(items: AliasSource[]) {
  const itemIndex = new Map<string, number>();
  const bulletIndex = new Map<string, number>(); // "itemId\u0000bulletId" → 1-based position
  items.forEach((item, i) => {
    itemIndex.set(item.id, i + 1);
    item.bullets.forEach((bullet, j) => bulletIndex.set(`${item.id}\u0000${bullet.id}`, j + 1));
  });

  return {
    itemAlias(itemId: string): string | null {
      const n = itemIndex.get(itemId);
      return n === undefined ? null : `i${String(n)}`;
    },
    /** A bullet only has an alias under the item it belongs to. */
    bulletAlias(itemId: string, bulletId: string): string | null {
      const item = itemIndex.get(itemId);
      const bullet = bulletIndex.get(`${itemId}\u0000${bulletId}`);
      return item === undefined || bullet === undefined
        ? null
        : `i${String(item)}.b${String(bullet)}`;
    },
    resolve(alias: string): AliasTarget | null {
      const match = ALIAS.exec(alias);
      if (!match) return null;
      const item = items[Number(match[1]) - 1];
      if (!item) return null;
      if (match[2] === undefined) return { kind: "item", itemId: item.id };
      const bullet = item.bullets[Number(match[2]) - 1];
      return bullet ? { kind: "bullet", itemId: item.id, bulletId: bullet.id } : null;
    },
  };
}

export type Aliases = ReturnType<typeof buildAliases>;

/**
 * Like resolveAliases, but for free-form citations. Text that is not shaped like an alias (a label
 * such as "skills" or "post") is dropped; an alias-shaped id that does not exist is still a
 * fabrication and fails.
 */
export function resolveCitations(aliases: Aliases, list: string[]): Result<AliasTarget[]> {
  const shaped = list.map((s) => s.trim()).filter((s) => ALIAS.test(s));
  return resolveAliases(aliases, shaped);
}

/** Resolves every alias or fails naming the unknown ones (code `schema`). */
export function resolveAliases(aliases: Aliases, list: string[]): Result<AliasTarget[]> {
  const resolved: AliasTarget[] = [];
  const unknown: string[] = [];
  for (const alias of list) {
    const target = aliases.resolve(alias);
    if (target) resolved.push(target);
    else unknown.push(alias);
  }
  if (unknown.length > 0) {
    return fail("schema", `The model referred to items that do not exist: ${unknown.join(", ")}.`);
  }
  return ok(resolved);
}
