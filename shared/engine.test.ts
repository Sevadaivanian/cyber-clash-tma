import assert from 'node:assert/strict';
import { getBotSquadForRound } from './data.ts';
import { simulateBattle } from './engine.ts';
import { computeSynergies, rollShop, tryAutoMerge } from './shop.ts';
import type { PlacedUnit } from './types.ts';

// 1. Determinism test
const player: PlacedUnit[] = [
  { uid: 'p1', defId: 'sentinel', star: 1, x: 1, y: 0, modules: ['nano_armor'] },
  { uid: 'p2', defId: 'sniper', star: 1, x: 0, y: 2, modules: ['energy_core'] },
  { uid: 'p3', defId: 'phantom', star: 1, x: 3, y: 1, modules: [] },
];
const enemy = getBotSquadForRound(1);

const res1 = simulateBattle(player, enemy, 424242);
const res2 = simulateBattle(player, enemy, 424242);

assert.equal(res1.winner, res2.winner);
assert.equal(res1.durationTicks, res2.durationTicks);
assert.equal(res1.events.length, res2.events.length);
assert.ok(res1.events.length > 5, 'Battle should emit multiple events');

// 2. Auto-merge test
const board: PlacedUnit[] = [
  { uid: 'u1', defId: 'sentinel', star: 1, x: 0, y: 0, modules: ['nano_armor'] },
];
const { board: mergedBoard, merged } = tryAutoMerge(board, {
  uid: 'u2',
  defId: 'sentinel',
  star: 1,
  x: 1,
  y: 0,
  modules: ['cryo_shield'],
});
assert.equal(merged, true);
assert.equal(mergedBoard.length, 1);
assert.equal(mergedBoard[0].star, 2);
assert.deepEqual(mergedBoard[0].modules, ['nano_armor', 'cryo_shield']);

// 3. Synergy & shop test
const syn = computeSynergies([
  { uid: 'a', defId: 'sentinel', star: 1, x: 0, y: 0, modules: [] },
  { uid: 'b', defId: 'juggernaut', star: 1, x: 1, y: 0, modules: [] },
]);
assert.equal(syn.aegis.count, 2);
assert.equal(syn.aegis.tier, 1);

const offers = rollShop(3, 12345);
assert.equal(offers.length, 4);

console.log(`All engine tests passed! Sample battle winner=${res1.winner}, ticks=${res1.durationTicks}, events=${res1.events.length}`);
