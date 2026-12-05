export interface ParsedPrize {
  flags: number;
  monsters: number;
  turns: number[];
}

/**
 * Parse Perl-compatible prize string (`flags,monsters,turn1,turn2,...`).
 */
export function parsePrize(prize?: string): ParsedPrize {
  if (!prize) {
    return { flags: 0, monsters: 0, turns: [] };
  }
  const match = prize.match(/^([0-9]*),([0-9]*),(.*)$/);
  if (!match) {
    return { flags: 0, monsters: 0, turns: [] };
  }
  const flags = Number.parseInt(match[1] || "0", 10) || 0;
  const monsters = Number.parseInt(match[2] || "0", 10) || 0;
  const turns = (match[3] || "")
    .split(",")
    .filter((s) => s.length > 0)
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => !Number.isNaN(n));
  return { flags, monsters, turns };
}

/**
 * Format parsed prize data back into Perl-compatible string (`flags,monsters,t1,t2,`).
 */
export function formatPrize(p: ParsedPrize): string {
  const turnsStr = p.turns.length > 0 ? `${p.turns.join(",")},` : "";
  return `${p.flags},${p.monsters},${turnsStr}`;
}
