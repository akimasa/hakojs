export enum lands {
  Sea,
  Waste,
  Plains,
  Town,
  Forest,
  Farm,
  Factory,
  Base,
  Defence,
  Mountain,
  Monster,
  Sbase,
  Oil,
  Monument,
  Haribote,
}

/**
 * Compute base or submerged base level from accumulated experience points.
 */
export function expToLevel(
  kind: lands,
  exp: number,
  baseLevelUp: number[],
  sBaseLevelUp: number[],
): number {
  const table = kind === lands.Base ? baseLevelUp : sBaseLevelUp;
  for (let i = table.length + 1; i > 1; i--) {
    if (exp >= table[i - 2]) {
      return i;
    }
  }
  return 1;
}
