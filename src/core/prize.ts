export interface ParsedPrize {
  flags: number;
  monsters: number;
  monstersMask: bigint;
  turns: number[];
}

/**
 * Parse Perl-compatible prize string (`flags,monsters,turn1,turn2,...`).
 */
export function parsePrize(prize?: string): ParsedPrize {
  if (!prize) {
    return { flags: 0, monsters: 0, monstersMask: 0n, turns: [] };
  }
  const match = prize.match(/^([0-9]*),([0-9]*),(.*)$/);
  if (!match) {
    return { flags: 0, monsters: 0, monstersMask: 0n, turns: [] };
  }
  const flags = Number.parseInt(match[1] || "0", 10) || 0;
  const monstersMask = BigInt(match[2] || "0");
  const monsters = Number(monstersMask & 0x7fffffffn);
  const turns = (match[3] || "")
    .split(",")
    .filter((s) => s.length > 0)
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => !Number.isNaN(n));
  return { flags, monsters, monstersMask, turns };
}

export function hasMonsterPrize(
  parsed: ParsedPrize,
  monsterKind: number,
): boolean {
  if (monsterKind < 0) return false;
  const mask = parsed.monstersMask ?? BigInt(parsed.monsters >>> 0);
  return (mask & (1n << BigInt(monsterKind))) !== 0n;
}

export function addMonsterPrize(
  parsed: ParsedPrize,
  monsterKind: number,
): ParsedPrize {
  if (monsterKind < 0) return parsed;
  const currentMask =
    (parsed.monstersMask ?? 0n) | BigInt((parsed.monsters || 0) >>> 0);
  const nextMask = currentMask | (1n << BigInt(monsterKind));
  return {
    ...parsed,
    monstersMask: nextMask,
    monsters: Number(nextMask & 0x7fffffffn),
  };
}

/**
 * Format parsed prize data back into Perl-compatible string (`flags,monsters,t1,t2,`).
 */
export function formatPrize(p: ParsedPrize): string {
  const turnsStr = p.turns.length > 0 ? `${p.turns.join(",")},` : "";
  const mask = (p.monstersMask ?? 0n) | BigInt((p.monsters || 0) >>> 0);
  return `${p.flags},${mask.toString()},${turnsStr}`;
}
