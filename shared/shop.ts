import { MODULE_IDS, MODULES, SHOP_UNIT_IDS, SYNERGIES, UNITS, getMaxTeamSize } from './data.ts';
import { SeededRNG } from './prng.ts';
import type { PlacedUnit, ShopOffer, StarLevel, SynergyId } from './types.ts';

export interface ActiveSynergy {
  id: SynergyId;
  count: number;
  tier: 0 | 1 | 2; // 0 = inactive, 1 = first threshold, 2 = second threshold
}

export function computeSynergies(board: PlacedUnit[]): Record<SynergyId, ActiveSynergy> {
  const uniqueByType: Record<SynergyId, Set<string>> = {
    aegis: new Set(),
    volt: new Set(),
    virus: new Set(),
    mech: new Set(),
  };

  for (const unit of board) {
    const def = UNITS[unit.defId];
    if (def) {
      uniqueByType[def.synergy].add(def.id);
    }
  }

  const result = {} as Record<SynergyId, ActiveSynergy>;
  for (const id of Object.keys(SYNERGIES) as SynergyId[]) {
    const count = uniqueByType[id].size;
    const [t1, t2] = SYNERGIES[id].thresholds;
    const tier: 0 | 1 | 2 = count >= t2 ? 2 : count >= t1 ? 1 : 0;
    result[id] = { id, count, tier };
  }
  return result;
}

export function rollShop(round: number, seed: number): ShopOffer[] {
  const rng = new SeededRNG(seed);
  const offers: ShopOffer[] = [];

  // Filter units available by round tier
  const availableUnits = SHOP_UNIT_IDS.filter((id) => {
    const tier = UNITS[id].tier;
    if (round <= 2) return tier <= 2;
    return true;
  });

  for (let slot = 0; slot < 4; slot++) {
    // 4th slot has 35% chance to be a module from round 2+
    if (slot === 3 && round >= 2 && rng.next() < 0.38) {
      const modId = rng.pick(MODULE_IDS);
      offers.push({
        slot,
        kind: 'module',
        id: modId,
        cost: MODULES[modId].cost,
        bought: false,
      });
    } else {
      const unitId = rng.pick(availableUnits);
      offers.push({
        slot,
        kind: 'unit',
        id: unitId,
        cost: UNITS[unitId].cost,
        bought: false,
      });
    }
  }

  return offers;
}

export function findFreeCell(board: PlacedUnit[]): { x: number; y: number } | null {
  // Prefer front-to-back or center-out
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 4; x++) {
      if (!board.some((u) => u.x === x && u.y === y)) {
        return { x, y };
      }
    }
  }
  return null;
}

/**
 * Attempts to merge 2 identical units (same defId & star < 3) on the board.
 * Returns a new board array if merged, or null if no merge occurred.
 */
export function tryAutoMerge(board: PlacedUnit[], newUnit: PlacedUnit): { board: PlacedUnit[]; merged: boolean } {
  let working = [...board];
  let current = newUnit;
  let merged = false;

  while (current.star < 3) {
    const matchIdx = working.findIndex(
      (u) => u.uid !== current.uid && u.defId === current.defId && u.star === current.star
    );
    if (matchIdx === -1) break;

    const partner = working[matchIdx];
    working.splice(matchIdx, 1);

    const combinedModules = [...partner.modules, ...current.modules].slice(0, 2);
    current = {
      ...partner,
      star: (current.star + 1) as StarLevel,
      modules: combinedModules,
    };
    merged = true;
  }

  // Replace or push current
  const existingIdx = working.findIndex((u) => u.uid === current.uid);
  if (existingIdx >= 0) {
    working[existingIdx] = current;
  } else {
    working.push(current);
  }

  return { board: working, merged };
}

export function canPlaceNewUnit(board: PlacedUnit[], defId: string, round: number): boolean {
  // If we already have a 1-star copy on the board, buying it will merge instead of taking a new slot!
  const hasMergeTarget = board.some((u) => u.defId === defId && u.star === 1);
  if (hasMergeTarget) return true;
  return board.length < getMaxTeamSize(round);
}
