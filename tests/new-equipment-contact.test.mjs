import assert from "node:assert/strict";
import test from "node:test";
import {
  EQUIPMENT_STRIKES, attackFacesTarget, combatContact, directionToOpponent,
  equipmentJumpedOver, fighterAttackRange,
} from "../app/combat-contact.mjs";

const specials = [
  { fighter: "Papero", move: "sackStrike", reach: 25 },
  { fighter: "Papero", move: "saltCloud", reach: 38 },
  { fighter: "Aitana", move: "ropeCrack", reach: 35 },
  { fighter: "Aitana", move: "ropeSweep", reach: 40, low: true },
  { fighter: "Domi", move: "katanaCut", reach: 28 },
  { fighter: "Domi", move: "katanaSpin", reach: 34 },
];

// Compose the same contact helpers used by the fight at the impact frame.
function contact({ move, direction, attackerX, targetX, attackerAirborne = false, targetAirborne = false, evading = false }) {
  return combatContact({
    inFront: attackFacesTarget(direction, attackerX, targetX) && !equipmentJumpedOver(move, attackerAirborne, targetAirborne),
    distance: Math.abs(targetX - attackerX),
    range: fighterAttackRange(move, "punch", attackerAirborne),
    evading,
    crouching: false,
    normalPunch: false,
  });
}

for (const { fighter, move, reach, low = false } of specials) {
  test(`${fighter}: ${move} conecta a ambos lados hasta su alcance y falla fuera`, () => {
    assert.deepEqual(EQUIPMENT_STRIKES[move], { reach, travel: false });
    assert.equal(fighterAttackRange(move, "punch"), reach);

    for (const sign of [-1, 1]) {
      const attackerX = 50;
      const targetX = attackerX + sign * reach;
      const direction = directionToOpponent(attackerX, targetX);
      const attack = { move, direction, attackerX, targetX };
      assert.equal(contact(attack), "hit", `${direction}: golpe en el límite`);
      assert.equal(contact({ ...attack, targetX: targetX + sign * 0.1 }), "miss", `${direction}: fuera de alcance`);
      assert.equal(contact({ ...attack, targetX: attackerX - sign * 1 }), "miss", `${direction}: rival detrás`);
      assert.equal(contact({ ...attack, evading: true }), "evaded", `${direction}: rival esquiva`);
    }
  });

  test(`${fighter}: ${move} ${low ? "pasa bajo un rival que salta" : "alcanza a un rival que salta"}`, () => {
    for (const sign of [-1, 1]) {
      const attackerX = 50;
      const targetX = attackerX + sign * 10;
      const direction = directionToOpponent(attackerX, targetX);
      const attack = { move, direction, attackerX, targetX };
      assert.equal(contact(attack), "hit", `${direction}: rival en el suelo`);
      assert.equal(contact({ ...attack, targetAirborne: true }), low ? "miss" : "hit", `${direction}: rival en el aire`);
      assert.equal(contact({ ...attack, attackerAirborne: true, targetAirborne: true }), "hit", `${direction}: ambos en el aire`);
    }
  });
}

test("los golpes bajos existentes conservan la esquiva mediante salto", () => {
  for (const move of ["scytheSweep", "bulldogCharge", "bulldogBite"]) {
    assert.equal(equipmentJumpedOver(move, false, true), true, move);
    assert.equal(equipmentJumpedOver(move, true, true), false, move);
    assert.equal(equipmentJumpedOver(move, false, false), false, move);
  }
});
