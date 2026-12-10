import type { ProfileFighterId } from "./fighter-profiles";

// Icons are self-contained until separate weapon artwork is supplied.
const weaponIcon = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
export type ExtraAdventureFighterId = "papero" | "aitana" | "domi";
export type AdventureFighterId = ProfileFighterId | ExtraAdventureFighterId;
export const ADVENTURE_EQUIPMENT = {
  salt: { asset: "/assets/new-fighters/papero-saco.png", width: 512, height: 342, color: "#eee5cb", reach: 58, speed: 500, size: 74 },
  whip: { asset: "/assets/new-fighters/aitana-cuerda.png", width: 600, height: 200, color: "#48cfff", reach: 38, speed: 510, size: 112 },
  katana: { asset: weaponIcon('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 65"><path d="M32 44 Q89 43 144 6 Q127 37 40 53 Z" fill="#e6f7ff" stroke="#7294aa" stroke-width="3"/><path d="M30 38 L42 58" stroke="#e9bd57" stroke-width="6"/><path d="M8 59 L34 46" stroke="#372b46" stroke-width="9" stroke-linecap="round"/></svg>'), width: 150, height: 65, color: "#d7efff", reach: 25, speed: 460, size: 110 },

  scythe: { asset: "/assets/new-fighters/angerfist-guadana.webp", width: 312, height: 630, color: "#cdb2ff", reach: 19, speed: 470, size: 106 },
  bulldog: { asset: "/assets/new-fighters/mad-dog-mordisco.webp", width: 460, height: 283, color: "#eed17d", reach: 62, speed: 680, size: 96 },
  whiskey: { asset: "/assets/new-fighters/dalmau-jack-daniels.webp", width: 169, height: 460, color: "#ffa33b", reach: 74, speed: 570, size: 72 },
};

export type AdventureEquipment = keyof typeof ADVENTURE_EQUIPMENT;

const EQUIPMENT_BY_FIGHTER: Partial<Record<AdventureFighterId, AdventureEquipment>> = {
  papero: "salt", aitana: "whip", domi: "katana",
  angerfist: "scythe",
  "mad-dog": "bulldog",
  dalmau: "whiskey",
};

export function adventureEquipment(fighter: AdventureFighterId) {
  return EQUIPMENT_BY_FIGHTER[fighter];
}
