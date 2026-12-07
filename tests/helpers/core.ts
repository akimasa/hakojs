import type Hakojima from "../../src/core/Hakojima";
import type { Island } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import { lands as LandKind } from "../../src/core/lands";
import { getIsland } from "../../src/core/queries";
import settings from "../../src/core/settings";

export function makeEmptyLands() {
  return Array.from({ length: settings.islandSize }, () =>
    Array.from({ length: settings.islandSize }, () => ({
      kind: LandKind.Sea,
      value: 0,
    })),
  );
}

export function mustGetIsland(hako: Hakojima, id: number): Island {
  const island = getIsland(hako, id);
  if (!island) {
    throw new Error(`Expected island ${id} to exist`);
  }
  return island;
}

export async function mustCreateIsland(
  hako: Hakojima,
  name: string,
  password = "pw",
): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password,
    password2: password,
  });
  if (!res.ok) {
    throw new Error(`Expected createNewIsland(${name}) to succeed: ${res.err}`);
  }
  return res.id;
}
