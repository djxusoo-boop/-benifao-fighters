import type { ProfileFighterId } from "./fighter-profiles";

export const ADVENTURE_EQUIPMENT = {
  scythe: { asset: "/assets/new-fighters/angerfist-guadana.webp", width: 312, height: 630, color: "#cdb2ff", reach: 19, speed: 470, size: 106 },
  bulldog: { asset: "/assets/new-fighters/mad-dog-mordisco.webp", width: 460, height: 283, color: "#eed17d", reach: 62, speed: 680, size: 96 },
  whiskey: { asset: "/assets/new-fighters/dalmau-jack-daniels.webp", width: 169, height: 460, color: "#ffa33b", reach: 74, speed: 570, size: 72 },
};

export type AdventureEquipment = keyof typeof ADVENTURE_EQUIPMENT;

const EQUIPMENT_BY_FIGHTER: Partial<Record<ProfileFighterId, AdventureEquipment>> = {
  angerfist: "scythe",
  "mad-dog": "bulldog",
  dalmau: "whiskey",
};

export function adventureEquipment(fighter: ProfileFighterId) {
  return EQUIPMENT_BY_FIGHTER[fighter];
}
