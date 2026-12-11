import assert from "node:assert/strict";
import test from "node:test";
import { advanceCombatStride, advanceWalkPhase, attackFacesTarget, clampFighterStep, combatApproachGap, combatContact, directionToOpponent, equipmentStrikePath, fighterAttackRange, projectileTravelPx, shieldCrossedTarget, shieldThrowPath, weaponEndpoint, visibleFighterBounds } from "../app/combat-contact.mjs";

const base = { inFront: true, distance: 12, range: 19, evading: false, crouching: false, normalPunch: true };
test("only attacks in reach and facing the opponent connect", () => {
  assert.equal(combatContact(base), "hit");
  assert.equal(combatContact({ ...base, distance: 20 }), "miss");
  assert.equal(combatContact({ ...base, inFront: false }), "miss");
});
test("jump steps stay on the correct side and can escape an overlap", () => {
  assert.equal(clampFighterStep(40, 50, 35, 15), 35);
  assert.equal(clampFighterStep(40, 50, 45, 15), 40);
  assert.equal(clampFighterStep(20, 50, 45, 15), 35);
  assert.equal(clampFighterStep(80, 50, 45, 15), 65);
  assert.equal(clampFighterStep(60, 50, 65, 15), 65);
  assert.equal(clampFighterStep(40, 50, 55, 15), 40);
  assert.equal(clampFighterStep(40, 50, 30, 15), 30);
  assert.equal(clampFighterStep(60, 50, 45, 15), 60);
  assert.equal(clampFighterStep(40, 50, 80, 15), 40);
  assert.equal(clampFighterStep(60, 50, 20, 15), 60);
});
test("attack facing follows the opponent's live side, including overlap", () => {
  assert.equal(directionToOpponent(30, 70), "toward-right");
  assert.equal(directionToOpponent(70, 30), "toward-left");
  assert.equal(attackFacesTarget("toward-right", 30, 70), true);
  assert.equal(attackFacesTarget("toward-left", 70, 30), true);
  assert.equal(attackFacesTarget("toward-right", 70, 30), false);
  assert.equal(attackFacesTarget("toward-left", 30, 70), false);
  assert.equal(attackFacesTarget("toward-right", 50, 50), true);
});
test("ranged and extended new-fighter specials reach the visible opponent", () => {
  for (const move of ["fish", "fishstorm", "toad", "venom", "shield", "staff", "anchor", "chain", "jager", "amber", "artichokes"]) {
    assert.equal(fighterAttackRange(move, "punch"), 70, `${move} range`);
  }
  assert.equal(fighterAttackRange("scepter", "punch"), 28);
  assert.equal(fighterAttackRange(null, "punch"), 19);
  assert.equal(fighterAttackRange(null, "kick"), 24);
  assert.equal(fighterAttackRange("shield", "punch", true), 77);
});
test("Toni's visible projectiles can reach across the full arena", () => {
  for (const move of ["goldPistol", "fingerPeinetas"]) {
    const range = fighterAttackRange(move, "punch");
    assert.equal(combatContact({ ...base, distance: 90, range, normalPunch: false }), "hit");
    assert.equal(combatContact({ ...base, distance: 90, range, normalPunch: false, evading: true }), "evaded");
  }
});
test("evasion needs an attack in reach; crouching avoids punches but not kicks", () => {
  assert.equal(combatContact({ ...base, evading: true }), "evaded");
  assert.equal(combatContact({ ...base, evading: true, distance: 40 }), "miss");
  assert.equal(combatContact({ ...base, crouching: true }), "miss");
  assert.equal(combatContact({ ...base, crouching: true, normalPunch: false }), "hit");
});
test("large fighters stay fully inside the arena on desktop and mobile widths", () => {
  const desktop = visibleFighterBounds(705, 274, 7, 93, 12, 28);
  assert.ok(desktop.min > 25 && desktop.min < 26);
  assert.equal(desktop.max, 100 - desktop.min);
  const mobile = visibleFighterBounds(360, 180, 7, 93, 12, 20);
  assert.ok(mobile.min > 33 && mobile.min < 35);
  assert.equal(mobile.max, 100 - mobile.min);
  assert.deepEqual(visibleFighterBounds(0, 180), { min: 7, max: 93 });
});
test("large fighters can close into normal-punch reach on desktop and mobile", () => {
  const desktopGap = combatApproachGap(705, 274);
  const mobileGap = combatApproachGap(360, 180);
  assert.ok(desktopGap >= 14 && desktopGap <= 17.5);
  assert.ok(mobileGap >= 14 && mobileGap <= 17.5);
  assert.ok(desktopGap < 19 && mobileGap < 19);
  assert.equal(combatApproachGap(0, 180), 17.5);
});

test("combat locomotion stays consistent across 30 and 60 FPS", () => {
  for (const retreating of [false, true]) {
    const travel = (fps) => {
      let velocity = 0;
      let held = 0;
      let distance = 0;
      for (let frame = 0; frame < fps; frame += 1) {
        const result = advanceCombatStride({ velocity, held, input: 1, airborne: false, retreating, speed: 0.9, elapsed: 1000 / fps });
        ({ velocity, held } = result);
        distance += result.distance;
      }
      return distance;
    };
    assert.ok(Math.abs(travel(30) / travel(60) - 1) < 0.015);
  }
});

test("a long stall cannot advance the fighter by more than 50 milliseconds of motion", () => {
  const input = { velocity: 0, held: 0, input: 1, airborne: false, retreating: false, speed: 1 };
  assert.deepEqual(advanceCombatStride({ ...input, elapsed: 1000 }), advanceCombatStride({ ...input, elapsed: 50 }));
});

test("walking poses follow travel, hold on a stop, and reverse when backing away", () => {
  assert.equal(advanceWalkPhase(0, 4.8), 1);
  assert.equal(advanceWalkPhase(0, -4.8), 3);
  assert.equal(advanceWalkPhase(1.5, 0), 1.5);
  const halfStep = advanceWalkPhase(3.5, 2.4);
  assert.equal(advanceWalkPhase(halfStep, 2.4), advanceWalkPhase(3.5, 4.8));
});

test("weapon art stops at its contact limit on either side of the arena", () => {
  for (const [move, reach] of [["anchor", 70], ["hoe", 32], ["hoeSweep", 35], ["scepter", 28]]) {
    assert.equal(weaponEndpoint(move, 10, 89, false), 10 + reach);
    assert.equal(weaponEndpoint(move, 89, 10, false), 89 - reach);
    assert.equal(weaponEndpoint(move, 50, 55, false), 55);
    assert.equal(weaponEndpoint(move, 10, 89, true), 10 + reach + 7);
  }
  assert.equal(weaponEndpoint("shield", 10, 89, false), null);
});


test("the bulldog and bottle stop at their reach and never travel behind the caster", () => {
  const bulldogReach = fighterAttackRange("bulldogCharge", "punch");
  const bottleReach = fighterAttackRange("bottleThrow", "punch");
  assert.equal(equipmentStrikePath(12, 88, "toward-right", bulldogReach), 57);
  assert.equal(equipmentStrikePath(93, 7, "toward-left", bottleReach), 31);
  assert.equal(equipmentStrikePath(60, 40, "toward-right", bottleReach), 60);
  assert.equal(equipmentStrikePath(38, 56, "toward-right", bottleReach), 56);
});

test("aimed projectiles reach the opponent or their maximum range in either direction", () => {
  assert.equal(projectileTravelPx(20, 22, 32, "toward-right", 58, 800), 80);
  assert.equal(projectileTravelPx(80, 78, 68, "toward-left", 58, 800), -80);
  assert.equal(projectileTravelPx(10, 12, 95, "toward-right", 58, 800), 448);
  assert.equal(projectileTravelPx(90, 88, 5, "toward-left", 58, 800), -448);
  assert.equal(projectileTravelPx(40, 42, 30, "toward-right", 58, 800), 0);
});

test("Bacora's W uses the same capped destination on either side", () => {
  assert.deepEqual(shieldThrowPath(10, 95), { hand: 12, end: 80 });
  assert.deepEqual(shieldThrowPath(90, 5), { hand: 88, end: 20 });
  assert.deepEqual(shieldThrowPath(10, 95, true), { hand: 12, end: 87 });
  assert.deepEqual(shieldThrowPath(66, 65), { hand: 65, end: 65 });
});

test("a moving defender must meet the outbound shield to receive the hit", () => {
  assert.equal(shieldCrossedTarget(6, -7), true);
  assert.equal(shieldCrossedTarget(-6, 7), true);
  assert.equal(shieldCrossedTarget(6, 3), true);
  assert.equal(shieldCrossedTarget(-6, -3), true);
  assert.equal(shieldCrossedTarget(15, 8), false);
  assert.equal(shieldCrossedTarget(-15, -8), false);
});
