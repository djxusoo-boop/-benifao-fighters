"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import OnlineCount from "./OnlineCount";
import OnlineRoom, { type OnlineInput, type OnlineMode } from "./OnlineRoom";
import type { RoomRole } from "./online-peer";
import OrbMode from "./OrbMode";
import PlatformMode from "./PlatformMode";
import CoopMode from "./CoopMode";
import PrisonSlugMode from "./PrisonSlugMode";
import ArcadeCrowd from "./ArcadeCrowd";
import GamepadManager from "./GamepadManager";
import ArcadeDeviceManager from "./ArcadeDeviceManager";
import Leaderboard, { type LeaderboardMode } from "./Leaderboard";
import FighterWalkLayers from "./FighterWalkLayers";
import FighterVisibilityGuard from "./FighterVisibilityGuard";
import AutoFullscreen from "./AutoFullscreen";
import { GAME_VERSION } from "./game-version";
import { markFrameLoaded } from "./frame-registry";
import { isAppleMobile, retainPreloadImage } from "./mobile-resources.mjs";
import { spookyContact, spookyPath } from "./spooky-path.mjs";
import { FIGHTER_FRAMES } from "./fighter-frames";
import { advanceCombatStride, advanceWalkPhase, attackFacesTarget, clampFighterStep, combatApproachGap, combatContact, directionToOpponent, EQUIPMENT_STRIKES, equipmentJumpedOver, equipmentStrike, equipmentStrikePath, fighterAttackRange, projectileTravelPx, shieldCrossedTarget, shieldThrowPath, weaponEndpoint, visibleFighterBounds } from "./combat-contact.mjs";
import { joystickIntent, trackHeldPointer } from "./touch-joystick.mjs";
import GameErrorBoundary from "./GameErrorBoundary";
import LobbyJump from "./LobbyJump";
import { FIGHTER_PROFILES, defenseMultiplier, pickWinQuote, powerMultiplier, speedMultiplier } from "./fighter-profiles";
import { balanceFactor as fighterBalanceFactor, normalAttackDuration } from "./fighter-balance.mjs";
import { ArcadeAudio, type HitKind, type MusicTheme } from "./arcade-audio";
import { SUPER_MOVES } from "./super-moves";
import { SUPER_ANIM, companionFrame, superFrame, superFramesFor } from "./super-anim";
import LobbyEditor, { DEFAULT_LOBBY_DESIGN, type LobbyDesign } from "./LobbyEditor";
import GameDiagnostics from "./GameDiagnostics";
import { arrangedOrder } from "./lobby-order.mjs";

type FighterId = "maletilla" | "vanessa" | "josevictor" | "cristian" | "cesaret" | "borja" | "bacora" | "bonviure" | "elchica" | "ogalla" | "xuso" | "bomba" | "rafeta" | "tonimassama" | "nova" | "estefy" | "mad-dog" | "angerfist" | "dalmau" | "papero" | "aitana" | "domi";
type Phase = "select" | "intro" | "fight" | "ko" | "over" | "orbs" | "platform" | "coop" | "prison-slug" | "campaign-final";
type Action = "idle" | "walk" | "dash" | "dodge" | "crouch" | "punch" | "kick" | "special" | "jump" | "block" | "hit" | "launched" | "knockdown" | "getup";
type Side = "player" | "cpu";
type SpecialMove = keyof typeof EQUIPMENT_STRIKES | "bottles" | "mushrooms" | "microphone" | "ears" | "bags" | "money" | "vinyl" | "speakers" | "fish" | "fishstorm" | "toad" | "venom" | "shield" | "staff" | "anchor" | "chain" | "jager" | "amber" | "scepter" | "artichokes" | "dog" | "howl" | "hoe" | "hoeSweep" | "flag" | "flagSweep" | "goldPistol" | "fingerPeinetas" | "prism" | "prismBurst" | "machete" | "leafStorm";
type NormalMove = "punch" | "kick";
type AttackLevel = 0 | 1 | 2;
type WalkIntent = "advance" | "retreat" | "neutral";
type AttackDirection = "toward-left" | "toward-right";
type Difficulty = "easy" | "normal" | "hard";
type BattleMode = "cpu" | "local";

function heldDirection(keys: ReadonlySet<string>, side: Side, battleMode: BattleMode) {
  const player = side === "player";
  const arrows = player ? battleMode === "cpu" : battleMode === "local";
  const left = keys.has(player ? "touch-left" : "touch-cpu-left") || (player && keys.has("a")) || (arrows && keys.has("arrowleft"));
  const right = keys.has(player ? "touch-right" : "touch-cpu-right") || (player && keys.has("d")) || (arrows && keys.has("arrowright"));
  return Number(right) - Number(left);
}

type AiStyle = "balanced" | "aggressive" | "defensive";
type ControlSize = "large" | "xl";
type FighterStyle = "classic" | "neon" | "gold";
type ArcadeTool = "moves" | "profile" | "controls" | null;
type DamagePop = { id: number; side: Side; x: number; amount: number; kind: "normal" | "special" | "super" | "guard" | "counter" };
type SuperFlash = { id: number; side: Side; fighter: FighterId } | null;
type ArcadeRun = { rivals: FighterId[]; index: number; score: number; continues: number; savedDifficulty: Difficulty; status: "fighting" | "between" | "lost" | "cleared"; pendingStart: boolean; lastScore: number };
const ARCADE_LENGTH = 6;
const arcadeDifficultyFor = (index: number): Difficulty => index < 2 ? "easy" : index < ARCADE_LENGTH - 1 ? "normal" : "hard";
type SuperAnim = { id: number; fighter: FighterId; frame: number; companion: number; companionX: number; origin: number; target: number; laneTop: number; laneHeight: number };
type SuperFx = { id: number; side: Side; fighter: FighterId; origin: number; target: number } | null;
type MatchStats = { hits: number; damage: number; specials: number; supers: number; perfectGuards: number; maxCombo: number; perfectRounds: number };
const freshMatchStats = (): MatchStats => ({ hits: 0, damage: 0, specials: 0, supers: 0, perfectGuards: 0, maxCombo: 0, perfectRounds: 0 });
type MovementGear = "still" | "start" | "stride";
type AttackVariant = 0 | 1 | 2 | 3;
type FighterPosePhase = 0 | 1 | 2 | 3 | 4;
type LobbyEditGroup = "field" | "labels" | "fighterNames" | "fighterTitles" | "modeNames" | "modeSubtitles";
type LobbyEditTarget = { group: LobbyEditGroup; key: string; label: string };
type FightCall = { text: string; side: Side; id: number } | null;
type AttackInput = { level: AttackLevel; normalMove: NormalMove };
type QueuedAttack = (AttackInput & { ready: boolean }) | null;
const ATTACK_BUFFER_MS = 190;
const NORMAL_LINK_BUFFER_MS = 340;
const DOWNED_ACTIONS = new Set<Action>(["launched", "knockdown", "getup"]);
const LIGHT_SPECIAL_DURATION_MS = 820;
type ArcadeProgress = { fights: number; adventures: number; orbs: number; bestCombo: number; crowns?: number; medals?: number; bestTournament?: number; bestOrb?: number; bestAdventure?: number; losses?: number; trainingSessions?: number; winsByFighter?: Partial<Record<FighterId, number>> };
type CampaignStep = 0 | 1 | 2 | 3 | 4;
type ArcadePickupKind = 0 | 1 | 2;
type FightPickup = { kind: ArcadePickupKind; x: number; expiresAt: number };
type AnalyticsConsent = "unknown" | "accepted" | "limited";
type ActivityMode = "arcade" | "fight" | "training" | "orbs" | "central" | "coop" | "slug" | "tournament";

type GameState = {
  phase: Phase;
  playerHealth: number;
  cpuHealth: number;
  playerEnergy: number;
  cpuEnergy: number;
  playerX: number;
  cpuX: number;
  playerAction: Action;
  cpuAction: Action;
  playerAirborne: boolean;
  cpuAirborne: boolean;
  playerMove: SpecialMove | null;
  cpuMove: SpecialMove | null;
  playerAttackDirection: AttackDirection;
  cpuAttackDirection: AttackDirection;
  playerCast?: { origin: number; target: number; airborne: boolean; superAttack?: boolean };
  cpuCast?: { origin: number; target: number; airborne: boolean; superAttack?: boolean };
  playerAttackVariant: AttackVariant;
  cpuAttackVariant: AttackVariant;
  playerPosePhase: FighterPosePhase;
  cpuPosePhase: FighterPosePhase;
  timer: number;
  winner: Side | "draw" | null;
  impact: number;
  impactLevel: 0 | 1 | 2 | 3;
  lastContact?: { target: Side; x: number; y: number; guarded: boolean };
};

function impactOnTarget(game: GameState, target: Side, guarded = false, low = false) {
  const x = target === "player" ? game.playerX : game.cpuX;
  const from = target === "player" ? game.cpuX : game.playerX;
  const airborne = target === "player" ? game.playerAirborne : game.cpuAirborne;
  const crouched = (target === "player" ? game.playerAction : game.cpuAction) === "crouch";
  // Mark the near side of the body before knockback moves the defender.
  const contactX = x + Math.sign(from - x) * Math.min(3, Math.abs(x - from) / 2);
  return { target, x: contactX, y: airborne ? 34 : low || crouched ? 64 : 48, guarded };
}

const FIGHTERS: Record<FighterId, { name: string; title: string; specialOne: string; specialTwo: string; color: string }> = {
  papero: { name: "PAPERO", title: "EL DEL SACO", specialOne: "SACAZO", specialTwo: "NUBE DE SAL", color: "#f2e7cb" },
  aitana: { name: "AITANA", title: "EL LÁTIGO AZUL", specialOne: "LATIGAZO AZUL", specialTwo: "BARRIDO DE CUERDA", color: "#55c8ff" },
  domi: { name: "DOMI", title: "FILO DE ACERO", specialOne: "CORTE DE KATANA", specialTwo: "TAJO DESCENDENTE", color: "#f46b72" },
  "mad-dog": { name: "MAD DOG", title: "", specialOne: "EMBESTIDA DEL BULLDOG", specialTwo: "MORDISCO DEL BULLDOG", color: "#eed17d" },
  "angerfist": { name: "ANGERFIST", title: "", specialOne: "TAJO DE GUADAÑA", specialTwo: "BARRIDO DE GUADAÑA", color: "#cdb2ff" },
  "dalmau": { name: "DALMAU", title: "", specialOne: "GOLPE DE BOTELLA", specialTwo: "BOTELLA AL VUELO", color: "#ffa33b" },
  maletilla: {
    name: "MALETILLA",
    title: "EL AMO DEL RUIDO",
    specialOne: "RÁFAGA DE CLORETILO",
    specialTwo: "TORMENTA DE SETAS",
    color: "#ff8b2b",
  },
  vanessa: {
    name: "VANESSA",
    title: "HARDCORE GIRL",
    specialOne: "MICRÓFONO GIGANTE",
    specialTwo: "OREJAS AL VUELO",
    color: "#ff3f75",
  },
  josevictor: {
    name: "JOSEVICTOR",
    title: "EL REY DEL BILLETE",
    specialOne: "BOLSAS AL VUELO",
    specialTwo: "RÁFAGA DE BILLETES",
    color: "#f2c94c",
  },
  cristian: {
    name: "CRISTIAN",
    title: "EL DIOS DE LAS MEZCLAS",
    specialOne: "LLUVIA DE VINILOS",
    specialTwo: "IMPACTO KRK 8",
    color: "#63f2d0",
  },
  cesaret: { name: "CESARET", title: "EL REY DE LA PESCA", specialOne: "GOLPE DE PESCADO", specialTwo: "LLUVIA DE PECES", color: "#62c8e7" },
  borja: { name: "BORJA", title: "EL DOMADOR DEL SAPO", specialOne: "ATAQUE DEL SAPO", specialTwo: "VENENO DEL SAPO", color: "#a9e450" },
  bacora: { name: "BACORA", title: "EL GUARDIÁN DE LA W", specialOne: "LANZAMIENTO DE LA W", specialTwo: "GOLPE DE VARA", color: "#e6b82e" },
  bonviure: { name: "BONVIURE", title: "EL ANCLA NEGRA", specialOne: "BARRIDO DE ANCLA", specialTwo: "LATIGAZO DE CADENA", color: "#a68c72" },
  elchica: { name: "EL CHICA", title: "EL REY DEL JÄGER", specialOne: "BOTELLA DEL CHICA", specialTwo: "SALPICADURA ÁMBAR", color: "#ec8d27" },
  ogalla: { name: "OGALLA", title: "EL REY DE LA ALCACHOFA", specialOne: "BASTÓN DE ALCACHOFA", specialTwo: "LLUVIA DE ALCACHOFAS", color: "#c89a46" },
  xuso: { name: "XUSO", title: "EL DÚO DEL PERRO", specialOne: "MORDISCO DE SPOOKY", specialTwo: "MEADA DE SPOOKY", color: "#7dff38" },
  bomba: { name: "EL BOMBA", title: "EL AZADÓN", specialOne: "AZADAZO", specialTwo: "BARRIDO DE AZADA", color: "#ff9a31" },
  rafeta: { name: "RAFETA", title: "PORTAESTANDARTE", specialOne: "EMBESTIDA DE BANDERA", specialTwo: "GIRO DEL ESTANDARTE", color: "#e8c44d" },
  tonimassama: { name: "TONI MASSAMA", title: "EL REY DE LA PEINETA", specialOne: "DISPARO DORADO", specialTwo: "PEINETAS VOLADORAS", color: "#f0bd42" },
  nova: { name: "YOYE", title: "PRISMA DE NEÓN", specialOne: "RÁFAGA PRISMÁTICA", specialTwo: "LÁSER ARCOÍRIS", color: "#ff4be9" },
  estefy: { name: "ESTEFY", title: "LA CAPITANA DEL MACHETE", specialOne: "MACHETAZO", specialTwo: "TORMENTA DE HOJAS", color: "#ffd21f" },
};

// Mad Dog is temporarily unavailable while his character is being revised.
const FIGHTER_ORDER: FighterId[] = ["maletilla", "vanessa", "josevictor", "cristian", "borja", "bacora", "bonviure", "elchica", "ogalla", "xuso", "bomba", "rafeta", "tonimassama", "nova", "estefy", "angerfist", "dalmau", "papero", "aitana", "domi"];
const MODE_ORDER = ["arcade", "fight", "coop", "orbs", "central", "slug", "tournament", "training", "ranking", "moves", "profile"] as const;
type LobbyModeId = typeof MODE_ORDER[number];
const SHORT_SPECIALS: Record<FighterId, [string, string]> = {
  papero: ["SACAZO", "SAL"], aitana: ["LÁTIGO", "BARRIDO"], domi: ["CORTE", "TAJO"],
  "mad-dog": ["EMBESTIDA", "MORDISCO"], angerfist: ["TAJO", "BARRIDO"], dalmau: ["BOTELLA", "LANZAR"],
  maletilla: ["CLORETILO", "SETAS"], vanessa: ["MICRO", "OREJAS"],
  josevictor: ["BOLSAS", "BILLETES"], cristian: ["VINILOS", "KRK 8"],
  cesaret: ["PESCADO", "PECES"], borja: ["SAPO", "VENENO"],
  bacora: ["ESCUDO", "VARA"], bonviure: ["ANCLA", "CADENA"],
  elchica: ["BOTELLA", "ÁMBAR"], ogalla: ["BASTÓN", "ALCACHOFAS"],
  xuso: ["MORDISCO", "MEADA"], bomba: ["AZADA", "BARRIDO"], rafeta: ["BANDERA", "GIRO"], tonimassama: ["PISTOLA", "PEINETAS"], nova: ["PRISMA", "LÁSER"], estefy: ["MACHETE", "HOJAS"],
};

const STAGES = [
  { id: "central-exterior", eyebrow: "FONDO 01 · CENTRAL", name: "CENTRAL · EXTERIOR", detail: "El aparcamiento despierta", image: "/assets/central-01.jpg" },
  { id: "central-store", eyebrow: "FONDO 02 · CENTRAL", name: "TIENDA CENTRAL", detail: "El estilo de la noche", image: "/assets/central-02.jpg" },
  { id: "central-terrace", eyebrow: "FONDO 03 · CENTRAL", name: "TERRAZA CENTRAL", detail: "La previa del combate", image: "/assets/central-03.jpg" },
  { id: "central-dancefloor", eyebrow: "FONDO 04 · CENTRAL", name: "PISTA CENTRAL", detail: "Luces, humo y presión", image: "/assets/central-04.jpg" },
  { id: "factory-gate", eyebrow: "FONDO 05 · LA FÁBRICA", name: "PORTAL DE LA FÁBRICA", detail: "La entrada legendaria", image: "/assets/central-05.jpg" },
  { id: "factory-club", eyebrow: "FONDO 06 · LA FÁBRICA", name: "FÁBRICA · DISCOTECA", detail: "La multitud entra en juego", image: "/assets/central-06.jpg" },
  { id: "factory-aerial", eyebrow: "FONDO 07 · LA FÁBRICA", name: "VISTA AÉREA", detail: "La fiesta desde el cielo", image: "/assets/central-07.jpg" },
  { id: "factory-parking", eyebrow: "FONDO 08 · LA FÁBRICA", name: "PARKING DE LA FÁBRICA", detail: "Motores antes del combate", image: "/assets/central-08.jpg" },
] as const;

const GAME_TITLE = "HARDCORE FIGHTERS";
const GAME_EDITION = "WEB · ARCADE EDITION";

const ROUND_SECONDS = 99;
const SUPER_MAX = 100;
// Meter gained per event. Dealing damage fills faster than taking it.
const SUPER_GAIN = { dealt: 11, dealtSpecial: 7, taken: 9, guarded: 4, perfect: 18 } as const;
const CPU_SPECIAL_COOLDOWN: Record<Difficulty, number> = { easy: 3400, normal: 2100, hard: 1300 };
const CPU_DAMAGE_SCALE: Record<Difficulty, number> = { easy: 0.62, normal: 1, hard: 1.12 };
const AI_TICK: Record<Difficulty, number> = { easy: 480, normal: 340, hard: 250 };
const CAMPAIGN_BOSS_MAX_HEALTH = 360;
const ATTACK_DAMAGE = {
  punch: 5,
  kick: 7,
  specialOne: 11,
  specialTwo: 16,
} as const;

const freshGame = (): GameState => ({
  phase: "select",
  playerHealth: 100,
  cpuHealth: 100,
  // A round starts as a proper close-quarters fight. Specials are earned by
  // landing normal punches and kicks instead of taking over from the opening.
  playerEnergy: 100,
  cpuEnergy: 100,
  playerX: 22,
  cpuX: 76,
  playerAction: "idle",
  cpuAction: "idle",
  playerAirborne: false,
  cpuAirborne: false,
  playerMove: null,
  cpuMove: null,
  playerAttackDirection: "toward-right",
  cpuAttackDirection: "toward-left",
  playerAttackVariant: 0,
  cpuAttackVariant: 0,
  playerPosePhase: 0,
  cpuPosePhase: 0,
  timer: ROUND_SECONDS,
  winner: null,
  impact: 0,
  impactLevel: 0,
});

const isLobbyObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const lobbyDesignFrom = (value: unknown): LobbyDesign => {
  const source = isLobbyObject(value) ? value : {};
  const map = (key: keyof Pick<LobbyDesign, "fighterNames" | "fighterTitles" | "portraitUrls" | "modeNames" | "modeSubtitles" | "labels">) => isLobbyObject(source[key]) ? source[key] as Record<string, string> : {};
  return {
    ...DEFAULT_LOBBY_DESIGN,
    ...source,
    fighterNames: map("fighterNames"), fighterTitles: map("fighterTitles"), portraitUrls: map("portraitUrls"),
    modeNames: map("modeNames"), modeSubtitles: map("modeSubtitles"), labels: map("labels"),
    styleOverrides: isLobbyObject(source.styleOverrides) ? source.styleOverrides as Record<string, boolean> : {},
    placements: isLobbyObject(source.placements) ? source.placements as LobbyDesign["placements"] : {},
    textStyles: isLobbyObject(source.textStyles) ? source.textStyles as LobbyDesign["textStyles"] : {},
    fighterOrder: Array.isArray(source.fighterOrder) ? source.fighterOrder.filter((id): id is string => typeof id === "string") : [],
    modeOrder: Array.isArray(source.modeOrder) ? source.modeOrder.filter((id): id is string => typeof id === "string") : [],
  };
};

const specialFor = (fighter: FighterId, level: Exclude<AttackLevel, 0>): SpecialMove => {
  if (fighter === "papero") return level === 1 ? "sackStrike" : "saltCloud";
  if (fighter === "aitana") return level === 1 ? "ropeCrack" : "ropeSweep";
  if (fighter === "domi") return level === 1 ? "katanaCut" : "katanaSpin";
  if (fighter === "angerfist") return level === 1 ? "scytheCut" : "scytheSweep";
  if (fighter === "mad-dog") return level === 1 ? "bulldogCharge" : "bulldogBite";
  if (fighter === "dalmau") return level === 1 ? "bottleStrike" : "bottleThrow";
  if (fighter === "cesaret") return level === 1 ? "fish" : "fishstorm";
  if (fighter === "borja") return level === 1 ? "toad" : "venom";
  if (fighter === "bacora") return level === 1 ? "shield" : "staff";
  if (fighter === "bonviure") return level === 1 ? "anchor" : "chain";
  if (fighter === "elchica") return level === 1 ? "jager" : "amber";
  if (fighter === "ogalla") return level === 1 ? "scepter" : "artichokes";
  if (fighter === "xuso") return level === 1 ? "dog" : "howl";
  if (fighter === "bomba") return level === 1 ? "hoe" : "hoeSweep";
  if (fighter === "rafeta") return level === 1 ? "flag" : "flagSweep";
  if (fighter === "tonimassama") return level === 1 ? "goldPistol" : "fingerPeinetas";
  if (fighter === "nova") return level === 1 ? "prism" : "prismBurst";
  if (fighter === "estefy") return level === 1 ? "machete" : "leafStorm";
  if (fighter === "maletilla") return level === 1 ? "bottles" : "mushrooms";
  if (fighter === "josevictor") return level === 1 ? "bags" : "money";
  if (fighter === "cristian") return level === 1 ? "vinyl" : "speakers";
  return level === 1 ? "microphone" : "ears";
};

const MOVE_LABELS: Record<SpecialMove, string> = {
  sackStrike: "¡SACAZO!", saltCloud: "¡NUBE DE SAL!", ropeCrack: "¡LATIGAZO AZUL!", ropeSweep: "¡BARRIDO DE CUERDA!", katanaCut: "¡CORTE DE KATANA!", katanaSpin: "¡TAJO DESCENDENTE!",
  scytheCut: "¡TAJO DE GUADAÑA!", scytheSweep: "¡BARRIDO DE GUADAÑA!",
  bulldogCharge: "¡EMBESTIDA DEL BULLDOG!", bulldogBite: "¡MORDISCO DEL BULLDOG!",
  bottleStrike: "¡GOLPE DE BOTELLA!", bottleThrow: "¡BOTELLA AL VUELO!",
  bottles: "¡RÁFAGA DE CLORETILO!",
  mushrooms: "¡TORMENTA DE SETAS!",
  microphone: "¡MICRÓFONO GIGANTE!",
  ears: "¡OREJAS AL VUELO!",
  bags: "¡BOLSAS AL VUELO!",
  money: "¡RÁFAGA DE BILLETES!",
  vinyl: "¡LLUVIA DE VINILOS!",
  speakers: "¡IMPACTO KRK 8!",
  fish: "¡GOLPE DE PESCADO!",
  fishstorm: "¡LLUVIA DE PECES!",
  toad: "¡ATAQUE DEL SAPO!",
  venom: "¡VENENO DEL SAPO!",
  shield: "¡LANZAMIENTO DE LA W!", staff: "¡GOLPE DE VARA!", anchor: "¡BARRIDO DE ANCLA!", chain: "¡LATIGAZO DE CADENA!",
  jager: "¡BOTELLA DEL CHICA!", amber: "¡SALPICADURA ÁMBAR!", scepter: "¡BASTÓN DE ALCACHOFA!", artichokes: "¡LLUVIA DE ALCACHOFAS!",
  dog: "¡MORDISCO DE SPOOKY!", howl: "¡SPOOKY TE MEA!", hoe: "¡AZADAZO!", hoeSweep: "¡BARRIDO DE AZADA!", flag: "¡EMBESTIDA DE BANDERA!", flagSweep: "¡GIRO DEL ESTANDARTE!", goldPistol: "¡DISPARO DORADO!", fingerPeinetas: "¡PEINETAS VOLADORAS!", machete: "¡MACHETAZO!", leafStorm: "¡TORMENTA DE HOJAS!", prism: "¡RÁFAGA PRISMÁTICA!", prismBurst: "¡LÁSER ARCOÍRIS!",
};

const MOVE_ASSETS: Record<SpecialMove, string> = {
  sackStrike: "/assets/new-fighters/papero-draft/special-1.png", saltCloud: "/assets/new-fighters/papero-draft/special-2.png",
  ropeCrack: "/assets/new-fighters/aitana-special-1-clean-v23545.png", ropeSweep: "/assets/new-fighters/aitana-draft/special-2.png",
  katanaCut: "/assets/new-fighters/domi-draft/special-1.png", katanaSpin: "/assets/new-fighters/domi-draft/special-2.png",
  scytheCut: "/assets/new-fighters/angerfist-guadana.webp", scytheSweep: "/assets/new-fighters/angerfist-guadana.webp",
  bulldogCharge: "/assets/new-fighters/mad-dog-bulldog.webp", bulldogBite: "/assets/new-fighters/mad-dog-bulldog.webp",
  bottleStrike: "/assets/new-fighters/dalmau-jack-daniels.webp", bottleThrow: "/assets/new-fighters/dalmau-jack-daniels.webp",
  machete: "/assets/new-fighters/estefy/machete-arco.webp",
  leafStorm: "/assets/new-fighters/estefy/machete-hojas.webp",
  bottles: "/assets/mobile/cloretilo-projectile-v1.webp",
  mushrooms: "/assets/mushroom-attack-mobile.webp",
  microphone: "/assets/microphone-attack-mobile.webp",
  ears: "/assets/ear-attack-mobile.webp",
  bags: "/assets/josevictor/white-bag.webp",
  money: "/assets/josevictor/money-tube.webp",
  vinyl: "/assets/cristian/vinyl.webp",
  speakers: "/assets/cristian/speaker-krk8.webp",
  fish: "/assets/new-fighters/fish.svg",
  fishstorm: "/assets/new-fighters/fish.svg",
  toad: "/assets/new-fighters/venom.svg",
  venom: "/assets/new-fighters/venom.svg",
  shield: "/assets/new-fighters/bacora-w-v23539.webp", staff: "/assets/new-fighters/bacora-staff-extension.svg",
  anchor: "/assets/new-fighters/anchor.svg", chain: "/assets/new-fighters/chain.svg",
  jager: "/assets/new-fighters/jager.svg", amber: "/assets/new-fighters/amber.svg",
  scepter: "/assets/new-fighters/scepter.svg", artichokes: "/assets/new-fighters/artichokes.svg",
  dog: "/assets/new-fighters/xuso-v3/perro-mordisco-05.webp", howl: "/assets/new-fighters/xuso-v3/perro-pata-arriba.webp", hoe: "/assets/new-fighters/hoe.svg", hoeSweep: "/assets/new-fighters/hoe.svg", flag: "/assets/new-fighters/rafeta-flag.svg", flagSweep: "/assets/new-fighters/rafeta-flag.svg", goldPistol: "/assets/new-fighters/tonimassama-bullet.svg", fingerPeinetas: "/assets/new-fighters/tonimassama-peineta-logo.webp", prism: "/assets/supers/nova/c3.webp", prismBurst: "/assets/supers/nova/c3.webp",
};

const ARCADE_PICKUPS = [
  { image: "/assets/mobile/arcade-pickup-wrap-v1.webp", label: "ESCUDO BLANCO", duration: 5500 },
  { image: "/assets/mobile/arcade-pickup-powder-v1.webp", label: "POLVO PROTECTOR", duration: 7000 },
  { image: "/assets/mobile/arcade-pickup-rush-v1.webp", label: "RUSH FIRE", duration: 8500 },
] as const;

// Collect every image the stylesheets use for a fighter (poses, strips, rigs,
// pseudo-element layers). The hand-written frame list went out of date, so a
// fighter could turn invisible the first time a pose appeared while its PNG
// was still downloading.
type FrameRule = { selector: string; urls: string[] };
const stylesheetFrames = new WeakMap<CSSStyleSheet, FrameRule[]>();

function frameRulesForSheet(sheet: CSSStyleSheet): FrameRule[] {
  // Game CSS is static. Vite replaces its stylesheet when edited. Leave
  // arbitrary inline sheets uncached so later CSSOM edits remain visible.
  const cacheable = Boolean(sheet.href || (sheet.ownerNode instanceof Element && sheet.ownerNode.hasAttribute("data-vite-dev-id")));
  const cached = cacheable && stylesheetFrames.get(sheet);
  if (cached) return cached;
  const entries: FrameRule[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule || (typeof CSSKeyframesRule !== "undefined" && rule instanceof CSSKeyframesRule)) {
        const urls = [...rule.cssText.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
          .map(match => match[1])
          .filter(url => (url.startsWith("/") || url.startsWith(location.origin)) && !/portrait|result|orb-|platform-|coop-|lobby|card/i.test(url));
        if (!urls.length) continue;
        let selector = rule instanceof CSSStyleRule ? rule.selectorText : "";
        if (/\.(portrait|result-dancer-art|orb-|platform-|coop-)/.test(selector) && !/\.fighter/.test(selector)) selector = "";
        entries.push({ selector, urls });
      } else if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) {
        visit((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  try { visit(sheet.cssRules); } catch { return entries; }
  if (cacheable && entries.length) stylesheetFrames.set(sheet, entries);
  return entries;
}

const cssFramesFor = (fighter: string): string[] => {
  // These manifests cover their active fight poses without the old full-size atlases.
  if (fighter === "elchica" || fighter === "bomba" || typeof document === "undefined") return [];
  const found = new Set<string>();
  const selectorMatch = new RegExp(`\\.${fighter}(?![\\w-])`);
  const urlMatch = new RegExp(`[/-]${fighter}(?![a-z])|/${fighter}-`, "i");
  for (const sheet of Array.from(document.styleSheets)) {
    for (const { selector, urls } of frameRulesForSheet(sheet)) {
      const matches = selectorMatch.test(selector);
      for (const url of urls) if (matches || urlMatch.test(url)) found.add(url);
    }
  }
  return [...found];
};

function SuperEffect({ fx, minimal = false }: { fx: NonNullable<SuperFx>; minimal?: boolean }) {
  const move = SUPER_MOVES[fx.fighter];
  const color = FIGHTERS[fx.fighter].color;
  const dir = fx.target >= fx.origin ? 1 : -1;
  const asset = (index: number) => move.assets[index % move.assets.length];
  const clamp = (value: number) => Math.max(3, Math.min(97, value));
  type Unit = { left: number; top: number; delay: number; size: number; to?: number; spin?: number };
  let units: Unit[] = [];
  if (minimal) {
    // The companion animation carries the attack; keep only the flash, shockwave, crack and name.
  } else if (move.pattern === "rain") {
    units = Array.from({ length: 16 }, (_, i) => ({ left: clamp(fx.target + ((i * 37) % 11 - 5) * 3.2), top: 54 + (i % 3) * 5, delay: 0.42 + i * 0.045, size: 1 + (i % 3) * 0.25, spin: i % 2 ? 1 : -1 }));
  } else if (move.pattern === "barrage") {
    units = Array.from({ length: 14 }, (_, i) => ({ left: fx.origin, to: clamp(fx.target + dir * (4 + (i % 4) * 3)), top: 34 + ((i * 29) % 7) * 4.5, delay: 0.42 + i * 0.05, size: 0.9 + (i % 3) * 0.2, spin: dir }));
  } else if (move.pattern === "wave") {
    units = Array.from({ length: 8 }, (_, i) => ({ left: fx.origin, to: clamp(fx.target + dir * 14), top: 58 - (i % 2) * 7, delay: 0.42 + i * 0.07, size: 1.1 + (i % 2) * 0.3, spin: 0 }));
  } else if (move.pattern === "quake") {
    units = Array.from({ length: 9 }, (_, i) => ({ left: clamp(fx.target + (i - 4) * 4.5), top: 66, delay: 0.62 + Math.abs(i - 4) * 0.05, size: 1 + (4 - Math.abs(i - 4)) * 0.18, spin: i % 2 ? 1 : -1 }));
  } else if (move.pattern === "beam") {
    units = Array.from({ length: 6 }, (_, i) => ({ left: clamp(fx.target + ((i % 3) - 1) * 4), top: 36 + (i % 3) * 8, delay: 0.62 + i * 0.06, size: 0.9 + (i % 2) * 0.3, spin: i % 2 ? 1 : -1 }));
  }
  return (
    <div className={`super-fx super-pattern-${move.pattern} super-fx-${fx.side} ${dir > 0 ? "toward-right" : "toward-left"}`} style={{ "--super-color": color, "--target-x": `${fx.target}%` } as CSSProperties} aria-hidden="true">
      <span className="super-fx-flash" />
      {!minimal && move.pattern === "beam" && (
        <span className="super-beam" style={{ left: `${Math.min(fx.origin, fx.target)}%`, width: `${Math.max(6, Math.abs(fx.target - fx.origin))}%`, transformOrigin: dir > 0 ? "left center" : "right center" }} />
      )}
      {!minimal && move.pattern === "summon" && (
        <span className="super-summon" style={{ left: `${fx.target}%` }}>
          <Image src={asset(0)} alt="" width={360} height={360} unoptimized />
        </span>
      )}
      {!minimal && move.pattern === "summon" && move.assets[1] && (
        <span className="super-summon-chain" style={{ left: `${fx.target}%` }}><Image src={move.assets[1]} alt="" width={200} height={200} unoptimized /></span>
      )}
      {(move.pattern === "quake" || move.pattern === "summon") && <span className="super-crack" style={{ left: `${fx.target}%` }} />}
      <span className="super-shock" style={{ left: `${fx.target}%` }} />
      {units.map((unit, index) => (
        <span key={index} className="super-unit"
          style={{ left: `${unit.left}%`, top: `${unit.top}%`, animationDelay: `${unit.delay}s`, "--to": `${unit.to ?? unit.left}%`, "--from": `${unit.left}%`, "--size": unit.size, "--spin": unit.spin ?? 1 } as CSSProperties}>
          <Image src={asset(index)} alt="" width={140} height={140} unoptimized />
        </span>
      ))}
      <b className="super-fx-name" style={{ left: `${Math.max(24, Math.min(76, fx.target))}%` }}>{SUPER_ANIM[fx.fighter]?.name ?? move.name}</b>
    </div>
  );
}

// Xuso's specials use his real dog: it sprints to the rival and bites (K) or
// turns round, lifts a leg and pees on them (L).
function DogSpecial({ move, side, origin, target, direction }: { move: "dog" | "howl"; side: Side; origin: number; target: number; direction: AttackDirection }) {
  // Freeze the run when the order is given, so the dog never jumps if a fighter moves.
  const [{ start, stop, peeLength }] = useState(() => spookyPath(origin, target, direction, move));
  return (
    <div className={`dog-special dog-${move} ${side} ${direction}`} style={{ "--dog-from": `${start}%`, "--dog-to": `${stop}%`, "--pee-len": `${peeLength}%` } as CSSProperties} aria-hidden="true">
      <b className="move-callout">{MOVE_LABELS[move]}</b>
      <span className="dog-runner">
        <span className="dog-body"><i className="dog-sprite" /></span>
      </span>
      {move === "howl" && <i className="dog-pee" />}
    </div>
  );
}

function SpecialEffect({ move, side, origin, target, arenaWidth, direction, airborne = false, color = "#ff8b2b", heavy = false, phase = 0, superAttack = false }: { move: SpecialMove; side: Side; origin: number; target: number; arenaWidth: number; direction: AttackDirection; airborne?: boolean; color?: string; heavy?: boolean; phase?: FighterPosePhase; superAttack?: boolean }) {
  if (move === "dog" || move === "howl") return <DogSpecial move={move} side={side} origin={origin} target={target} direction={direction} />;
  const equipment = equipmentStrike(move);
  if (equipment) {
    const sign = direction === "toward-right" ? 1 : -1;
    const dog = move === "bulldogCharge" || move === "bulldogBite";
    const asset = move === "bulldogBite" && phase === 2 ? "/assets/new-fighters/mad-dog-mordisco.webp" : MOVE_ASSETS[move];
    const start = Math.max(4, Math.min(96, origin + sign * (dog ? -8 : 4)));
    const reach = equipment.reach + (superAttack ? 18 : 0);
    const end = equipment.travel ? target : origin + sign * Math.min(reach, Math.abs(target - origin));
    const duration = superAttack ? 1400 : heavy ? 980 : LIGHT_SPECIAL_DURATION_MS;
    const contactMs = Math.round(duration * (superAttack ? .62 : .38));
    const style = { "--equipment-start": `${start}%`, "--equipment-end": `${end}%`, "--equipment-flight": `${contactMs}ms`, "--fx-color": color } as CSSProperties;
    return <div className={`special-fx equipment-fx equipment-${move} ${direction} ${phase >= 3 ? "returning" : ""}`} style={style} aria-hidden="true">
      <b className="move-callout">{MOVE_LABELS[move]}</b>
      {equipment.travel
        ? <span className={`equipment-flight ${dog ? "equipment-dog" : "equipment-bottle"}`}><img src={asset} alt="" /></span>
        : <span className="equipment-sweep" style={{ left: `${Math.min(origin, end)}%`, width: `${Math.abs(end - origin)}%`, top: airborne ? "38%" : (move === "scytheSweep" || move === "ropeSweep") ? "67%" : "49%" }} />}
    </div>;
  }
  const endpoint = weaponEndpoint(move, origin, target, airborne);
  if (endpoint !== null) {
    const sign = direction === "toward-right" ? 1 : -1;
    const hand = origin + sign * Math.min(3, Math.abs(endpoint - origin));
    const span = Math.abs(endpoint - hand);
    return (
      <div className={`special-fx weapon-effect weapon-${move} ${direction}`} aria-hidden="true"
        style={{ "--weapon-time": move === "hoeSweep" ? "980ms" : `${LIGHT_SPECIAL_DURATION_MS}ms` } as CSSProperties}>
        <b className="move-callout">{MOVE_LABELS[move]}</b>
        <span className="weapon-lane" style={{ left: `${Math.min(hand, endpoint)}%`, width: `${span}%`, top: airborne ? "36%" : move === "hoeSweep" ? "66%" : "55%" }}>
          {move === "anchor" ? <><i className="weapon-tether" /><img className="weapon-head" src={MOVE_ASSETS.anchor} alt="" /></> : <i className="weapon-arc" />}
        </span>
      </div>
    );
  }
  const count = ["shield", "staff", "anchor", "chain", "dog", "howl", "hoe", "hoeSweep", "flag", "flagSweep", "goldPistol", "machete"].includes(move) ? 1 : move === "fingerPeinetas" ? 4 : move === "microphone" || move === "bottles" || move === "speakers" ? 3 : 4;
  const shieldPath = move === "shield" ? shieldThrowPath(origin, target, airborne) : null;
  const launchPoint = shieldPath?.hand ?? Math.max(8, Math.min(92, origin + (direction === "toward-right" ? 2 : -2)));
  const distancePercent = Math.max(8, Math.abs(target - origin));
  const distancePx = Math.max(32, arenaWidth * distancePercent / 100);
  // These projectiles used to travel a fixed fraction of the viewport, even
  // when the opponent was close or outside the attack's actual range.
  const aimedProjectile = ["bottles", "mushrooms", "microphone", "ears", "bags", "money", "vinyl", "speakers", "fish", "fishstorm", "toad", "venom", "jager", "amber", "artichokes", "prism", "prismBurst", "machete", "leafStorm"].includes(move);
  const sign = direction === "toward-right" ? 1 : -1;
  const aimedDistance = projectileTravelPx(origin, launchPoint, target, direction, fighterAttackRange(move, "punch", airborne) + (superAttack ? 18 : 0), arenaWidth);
  const travel = `${aimedProjectile ? aimedDistance : sign * distancePx}px`;
  const impactFraction = superAttack ? .62 : .38;
  const actionDuration = superAttack ? 1400 : heavy ? 980 : LIGHT_SPECIAL_DURATION_MS;
  // The keyframes reach the opponent at 55% of their animation.
  const aimedDuration = Math.round(actionDuration * impactFraction / .55);
  const effectLeft = move === "staff" && direction === "toward-left" ? Math.max(2, launchPoint - distancePercent) : launchPoint;
  return (
    <div className={`special-fx fx-${move} ${side} ${direction} ${airborne ? "airborne" : ""} ${heavy ? "special-heavy" : "special-light"} ${aimedProjectile ? "aimed-projectile" : ""}`} style={{ "--fx-color": color, "--aim-duration": `${aimedDuration}ms`, ...(shieldPath ? {
      "--shield-hand": `${launchPoint}%`, "--shield-target": `${shieldPath.end}%`, "--shield-duration": `${LIGHT_SPECIAL_DURATION_MS}ms`,
    } : {}) } as CSSProperties} aria-hidden="true">
      <span className="special-cast-ring" style={{ left: `${launchPoint}%`, top: airborne ? "30%" : "44%" }} />
      <span className="special-cast-flare" style={{ left: `${launchPoint}%`, top: airborne ? "30%" : "44%" }} />
      <span className="special-target-ring" style={{ left: `${Math.max(4, Math.min(96, target))}%`, top: airborne ? "34%" : "46%" }} />
      <b className="move-callout">{MOVE_LABELS[move]}</b>
      {Array.from({ length: count }, (_, index) => (
        <span
          className="fx-unit"
          key={`${move}-${index}`}
          style={{ visibility: shieldPath && (phase === 0 || phase === 4) ? "hidden" : undefined, animationDelay: `${index * 0.085}s`, left: `${effectLeft}%`, top: `${(airborne ? 24 : 38) + (index % 3) * 8}%`, "--fx-travel": travel, "--fx-half": `${direction === "toward-right" ? "" : "-"}${distancePx / 2}px`, "--fx-distance": `${distancePx}px` } as CSSProperties}
        >
          <Image src={MOVE_ASSETS[move]} alt="" width={120} height={120} unoptimized />
        </span>
      ))}
    </div>
  );
}


type PassiveDog = { side: Side; id: number; origin: number; target: number; direction: AttackDirection };

type FightView = {
  geometry?: Record<Side, { width: number; height: number; bottom: number }>;
  stage: typeof STAGES[number]; game: GameState; trainingMode: boolean;
  playerData: typeof FIGHTERS[FighterId]; cpuData: typeof FIGHTERS[FighterId];
  superMeter: Record<Side, number>; roundWins: Record<Side, number>; roundNumber: number; battleMode: BattleMode; stageIndex: number;
  fightPickup: FightPickup | null; selected: FighterId; opponent: FighterId; playerVictory: boolean; cpuVictory: boolean;
  playerWalkIntent: WalkIntent; cpuWalkIntent: WalkIntent; movementGear: Record<Side, MovementGear>; facing: Record<Side, string>;
  immuneClock: number; immuneUntil: Record<Side, number>; stunned: Record<Side, boolean>; superAnim: Record<Side, SuperAnim | null>;
  lowAttack: Record<Side, boolean>; passiveBadge: Record<Side, { text: string; id: number } | null>; combo: Record<Side, number>;
  damagePops: DamagePop[]; passiveDog: PassiveDog | null; superFx: SuperFx; superFlash: SuperFlash; fightCall: FightCall; arenaWidth: number;
};
function FightScene({ view, playerFighterRef, cpuFighterRef }: { view: FightView; playerFighterRef?: React.RefObject<HTMLDivElement | null>; cpuFighterRef?: React.RefObject<HTMLDivElement | null> }) {
  const { stage, game, trainingMode, playerData, cpuData, superMeter, roundWins, roundNumber, battleMode, stageIndex, fightPickup, selected, opponent, playerVictory, cpuVictory, playerWalkIntent, cpuWalkIntent, movementGear, facing, immuneClock, immuneUntil, stunned, superAnim, lowAttack, passiveBadge, combo, damagePops, passiveDog, superFx, superFlash, fightCall, arenaWidth } = view;
  useEffect(() => {
    if (playerFighterRef || cpuFighterRef) return;
    let frame = 0;
    const timer = window.setInterval(() => {
      frame = (frame + 1) % 4;
      document.querySelectorAll<HTMLDivElement>(".online-arena .fighter.motion-rig").forEach((fighter) => {
        const walking = fighter.classList.contains("walk") || fighter.classList.contains("dash");
        for (let index = 0; index < 4; index += 1) fighter.classList.toggle(`walk-frame-${index}`, walking && frame === index);
        fighter.classList.toggle("stride-alt", walking && frame % 2 === 1);
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [playerFighterRef, cpuFighterRef]);
  return <>        <div className="stage-slideshow" aria-hidden="true">
          <div
            className="stage-backdrop active"
            key={stage.id}
            style={{ backgroundImage: `linear-gradient(180deg, rgba(5, 7, 12, 0.01), rgba(12, 5, 3, 0.2)), url("${stage.image}")` }}
          />
        </div>
        <div className="stage-glow" aria-hidden="true" />
        <div className="stage-sign" key={stage.id} aria-hidden="true">
          <small>{stage.eyebrow}</small>
          <strong>{stage.name}</strong>
          <span>{stage.detail}</span>
        </div>

        <div className="hud" aria-label="Marcador del combate">
          <div className={`fighter-hud player-hud ${game.playerAction === "hit" || game.playerAction === "launched" ? "damaged" : ""}`}>
            <div className="hud-name"><span>1P · {Math.ceil(game.playerHealth)}%</span>{playerData.name}</div>
            <div className={`health-track ${game.playerHealth <= 25 ? "critical" : ""}`}><i className="health-trail" style={{ width: `${game.playerHealth}%` }} /><span style={{ width: `${game.playerHealth}%` }} /></div>
            <div className={`super-meter ${superMeter.player >= SUPER_MAX ? "full" : ""}`} aria-label={`Barra de super ${Math.round(superMeter.player)}%`}><span style={{ width: `${superMeter.player}%` }} /><b>{superMeter.player >= SUPER_MAX ? "¡SUPER LISTO! · L" : `SUPER ${Math.round(superMeter.player)}%`}</b></div>
            <div className="round-pips" aria-label={`${roundWins.player} rondas ganadas`}><i className={roundWins.player >= 1 ? "won" : ""} /><i className={roundWins.player >= 2 ? "won" : ""} /></div>
          </div>
          <div className="timer" aria-label={trainingMode ? "Entrenamiento sin límite" : `${game.timer} segundos`}><small>{trainingMode ? "TRAIN" : `R${roundNumber}`}</small><span>{trainingMode ? "∞" : String(game.timer).padStart(2, "0")}</span></div>
          <div className={`fighter-hud cpu-hud ${game.cpuAction === "hit" || game.cpuAction === "launched" ? "damaged" : ""}`}>
            <div className="hud-name">{cpuData.name}<span>{battleMode === "local" ? "2P" : "CPU"} · {Math.ceil(game.cpuHealth)}%</span></div>
            <div className={`health-track ${game.cpuHealth <= 25 ? "critical" : ""}`}><i className="health-trail" style={{ width: `${game.cpuHealth}%` }} /><span style={{ width: `${game.cpuHealth}%` }} /></div>
            <div className={`super-meter ${superMeter.cpu >= SUPER_MAX ? "full" : ""}`} aria-label={`Barra de super rival ${Math.round(superMeter.cpu)}%`}><span style={{ width: `${superMeter.cpu}%` }} /><b>{superMeter.cpu >= SUPER_MAX ? "¡SUPER LISTO!" : `SUPER ${Math.round(superMeter.cpu)}%`}</b></div>
            <div className="round-pips" aria-label={`${roundWins.cpu} rondas ganadas`}><i className={roundWins.cpu >= 1 ? "won" : ""} /><i className={roundWins.cpu >= 2 ? "won" : ""} /></div>
          </div>
        </div>

        <div className="ground-mark ground-mark-one" aria-hidden="true" />
        <div className="ground-mark ground-mark-two" aria-hidden="true" />

        {(game.phase === "intro" || game.phase === "fight" || game.phase === "ko") && (
          <ArcadeCrowd
            mode="fight"
            seed={stageIndex}
            phase={game.phase}
            react={game.phase === "fight" && Boolean(game.impact)}
            cue={fightPickup && game.phase === "fight" ? {
              direction: fightPickup.x < 46 ? "left" : fightPickup.x > 54 ? "right" : "center",
              label: ARCADE_PICKUPS[fightPickup.kind].label,
            } : null}
          />
        )}

        {(game.phase === "intro" || game.phase === "fight" || game.phase === "ko") && (
          <div className={`fight-referee ${game.phase === "intro" ? "start" : game.phase === "fight" ? "watch" : "ko"} ${game.phase === "fight" && game.impact ? (game.impact % 2 ? "react-a" : "react-b") : ""}`} aria-label="Árbitro del combate" role="img">
            <span className="fight-referee-art" />
            <b>{game.phase === "intro" ? "¡PREPARADOS!" : game.phase === "ko" ? "¡COMBATE TERMINADO!" : "ÁRBITRO"}</b>
          </div>
        )}

        {fightPickup && game.phase === "fight" && (
          <div className={`fight-pickup pickup-${fightPickup.kind}`} style={{ left: `${fightPickup.x}%` }} aria-label={`${ARCADE_PICKUPS[fightPickup.kind].label}, objeto de inmunidad`} role="img">
            <Image src={ARCADE_PICKUPS[fightPickup.kind].image} alt="" width={120} height={120} unoptimized />
            <b>¡INMUNIDAD!</b>
          </div>
        )}

        {game.phase !== "select" && <>
          <div ref={playerFighterRef} className={`fighter motion-rig ${selected} ${game.playerAction} ${game.playerMove ?? ""} combo-step-${game.playerAttackVariant} pose-phase-${game.playerPosePhase} ${playerVictory ? "winner-dance" : cpuVictory ? "defeated" : ""} ${game.playerAirborne ? "airborne" : ""} ${game.playerAction === "walk" ? `${playerWalkIntent} gear-${movementGear.player}` : ""} ${facing.player} ${immuneClock < immuneUntil.player ? "immune" : ""} ${stunned.player ? "stunned" : ""} ${superAnim.player ? "super-anim" : ""} ${lowAttack.player && (game.playerAction === "punch" || game.playerAction === "kick") ? "low-attack" : ""}`} style={{ left: `${game.playerX}%`, "--remote-width": `${view.geometry?.player.width ?? 20}%`, "--remote-height": `${view.geometry?.player.height ?? 50}%`, "--remote-bottom": `${view.geometry?.player.bottom ?? 12}%` } as CSSProperties} aria-label={`${playerData.name}, jugador`} role="img">
            <div className="fighter-motion">{superAnim.player && (
              <span className="super-body" aria-hidden="true" style={{ height: `${SUPER_ANIM[superAnim.player.fighter].size * 100}%`, bottom: `${SUPER_ANIM[superAnim.player.fighter].bottom * 100}%`, backgroundImage: `url("${superFrame(superAnim.player.fighter, superAnim.player.frame)}")` }} />
            )}<div className="fighter-pose">
              <div className={`fighter-art ${selected} ${facing.player}`}>{!(["cesaret", "borja", "bacora", "bonviure", "elchica", "ogalla", "xuso", "bomba", "rafeta", "tonimassama", "papero", "aitana", "domi"] as FighterId[]).includes(selected) && <FighterWalkLayers />}</div>
              {stunned.player && <b className="stun-word">★ ¡MAREADO! ★</b>}
              {passiveBadge.player && <b key={passiveBadge.player.id} className="passive-word">{passiveBadge.player.text}</b>}
              {immuneClock < immuneUntil.player && <b className="immune-word">INMUNE · {Math.max(1, Math.ceil((immuneUntil.player - immuneClock) / 1000))}s</b>}
              {game.playerAirborne && (game.playerAction === "punch" || game.playerAction === "kick" || game.playerAction === "special") && <b className="air-attack-word">¡AÉREO!</b>}
              {(game.playerAction === "hit" || game.playerAction === "launched" || game.playerAction === "knockdown") && <b className="hit-word">{game.playerAction === "launched" ? "¡VUELA!" : game.playerAction === "knockdown" ? "¡AL SUELO!" : "CRASH!"}</b>}
            </div></div>
            <span className="fighter-shadow" />
          </div>
          <div ref={cpuFighterRef} className={`fighter motion-rig ${opponent} cpu ${battleMode === "cpu" ? "cpu-ai" : ""} ${game.cpuAction} ${game.cpuMove ?? ""} combo-step-${game.cpuAttackVariant} pose-phase-${game.cpuPosePhase} ${cpuVictory ? "winner-dance" : playerVictory ? "defeated" : ""} ${game.cpuAirborne ? "airborne" : ""} ${game.cpuAction === "walk" ? `${cpuWalkIntent} gear-${movementGear.cpu}` : ""} ${facing.cpu} ${immuneClock < immuneUntil.cpu ? "immune" : ""} ${stunned.cpu ? "stunned" : ""} ${superAnim.cpu ? "super-anim" : ""} ${lowAttack.cpu && (game.cpuAction === "punch" || game.cpuAction === "kick") ? "low-attack" : ""}`} style={{ left: `${game.cpuX}%`, "--remote-width": `${view.geometry?.cpu.width ?? 20}%`, "--remote-height": `${view.geometry?.cpu.height ?? 50}%`, "--remote-bottom": `${view.geometry?.cpu.bottom ?? 12}%` } as CSSProperties} aria-label={`${cpuData.name}, rival`} role="img">
            <div className="fighter-motion">{superAnim.cpu && (
              <span className="super-body" aria-hidden="true" style={{ height: `${SUPER_ANIM[superAnim.cpu.fighter].size * 100}%`, bottom: `${SUPER_ANIM[superAnim.cpu.fighter].bottom * 100}%`, backgroundImage: `url("${superFrame(superAnim.cpu.fighter, superAnim.cpu.frame)}")` }} />
            )}<div className="fighter-pose">
              <div className={`fighter-art ${opponent} ${facing.cpu}`}>{!(["cesaret", "borja", "bacora", "bonviure", "elchica", "ogalla", "xuso", "bomba", "rafeta", "tonimassama", "papero", "aitana", "domi"] as FighterId[]).includes(opponent) && <FighterWalkLayers />}</div>
              {stunned.cpu && <b className="stun-word">★ ¡MAREADO! ★</b>}
              {passiveBadge.cpu && <b key={passiveBadge.cpu.id} className="passive-word">{passiveBadge.cpu.text}</b>}
              {immuneClock < immuneUntil.cpu && <b className="immune-word">INMUNE · {Math.max(1, Math.ceil((immuneUntil.cpu - immuneClock) / 1000))}s</b>}
              {game.cpuAirborne && (game.cpuAction === "punch" || game.cpuAction === "kick" || game.cpuAction === "special") && <b className="air-attack-word">¡AÉREO!</b>}
              {(game.cpuAction === "hit" || game.cpuAction === "launched" || game.cpuAction === "knockdown") && <b className="hit-word">{game.cpuAction === "launched" ? "¡VUELA!" : game.cpuAction === "knockdown" ? "¡AL SUELO!" : "BAM!"}</b>}
            </div></div>
            <span className="fighter-shadow" />
          </div>
        </>}

        {game.playerAction === "special" && game.playerMove && (
          <SpecialEffect
            move={game.playerMove}
            side="player"
            origin={game.playerCast?.origin ?? game.playerX}
            target={game.playerCast?.target ?? game.cpuX}
            arenaWidth={arenaWidth}
            direction={game.playerAttackDirection}
            airborne={game.playerCast?.airborne ?? game.playerAirborne}
            color={playerData.color}
            heavy={game.playerMove === specialFor(selected, 2)}
            phase={game.playerPosePhase}
            superAttack={Boolean(game.playerCast?.superAttack)}
          />
        )}
        {game.cpuAction === "special" && game.cpuMove && (
          <SpecialEffect
            move={game.cpuMove}
            side="cpu"
            origin={game.cpuCast?.origin ?? game.cpuX}
            target={game.cpuCast?.target ?? game.playerX}
            arenaWidth={arenaWidth}
            direction={game.cpuAttackDirection}
            airborne={game.cpuCast?.airborne ?? game.cpuAirborne}
            color={cpuData.color}
            heavy={game.cpuMove === specialFor(opponent, 2)}
            phase={game.cpuPosePhase}
            superAttack={Boolean(game.cpuCast?.superAttack)}
          />
        )}

        {combo.player >= 2 && <div className="combo-callout combo-player"><strong>{combo.player} GOLPES</strong><span>COMBO</span></div>}
        {combo.cpu >= 2 && <div className="combo-callout combo-cpu"><strong>{combo.cpu} GOLPES</strong><span>{battleMode === "local" ? "COMBO P2" : "COMBO RIVAL"}</span></div>}
        {(game.phase === "fight" || game.phase === "ko") && damagePops.map((pop) => (
          <b key={`pop-${pop.id}`} className={`damage-pop pop-${pop.kind} pop-${pop.side}`} style={{ left: `${pop.x}%` }} aria-hidden="true">{pop.kind === "guard" ? `-${pop.amount} ◆` : `-${pop.amount}`}</b>
        ))}
        {passiveDog && game.phase === "fight" && (
          <DogSpecial key={`passive-dog-${passiveDog.id}`} move="dog" side={passiveDog.side}
            origin={passiveDog.origin} target={passiveDog.target} direction={passiveDog.direction} />
        )}
        {superFx && <SuperEffect key={`superfx-${superFx.id}`} fx={superFx} minimal={Boolean(SUPER_ANIM[superFx.fighter] || equipmentStrike(specialFor(superFx.fighter, 2)))} />}
        {(["player", "cpu"] as Side[]).map((side) => {
          const anim = superAnim[side];
          if (!anim || !anim.companion) return null;
          const data = SUPER_ANIM[anim.fighter];
          const right = anim.target >= anim.origin;
          const mirror = right ? data.mirror[anim.companion - 1] : !data.mirror[anim.companion - 1];
          return (
            <span key={`${side}-${anim.id}`} className="super-companion" aria-hidden="true" style={{ left: `${anim.companionX}%`, top: `${anim.laneTop}px`, height: `${anim.laneHeight}px` }}>
              <i style={{ height: `${(data.companionSize ?? data.size) * 100}%`, bottom: `${(data.companionBottom ?? data.bottom) * 100}%`, backgroundImage: `url("${companionFrame(anim.fighter, anim.companion)}")`, transform: `translateX(-50%) scaleX(${mirror ? -1 : 1})` }} />
            </span>
          );
        })}
        {superFlash && (
          <div key={`superflash-${superFlash.id}`} className={`super-cinematic super-${superFlash.side}`} aria-live="assertive">
            <span className={`super-cinematic-portrait portrait ${superFlash.fighter}`} />
            <div className="super-cinematic-copy"><small>{FIGHTERS[superFlash.fighter].name}</small><strong>SUPER<br />HARDCORE</strong><em>{SUPER_ANIM[superFlash.fighter]?.name ?? SUPER_MOVES[superFlash.fighter].name}</em></div>
          </div>
        )}
        {fightCall && <div key={`call-${fightCall.id}`} className={`fight-technique-call technique-${fightCall.side}`} aria-live="polite">{fightCall.text}</div>}
        {(game.phase === "fight" || game.phase === "ko") && game.lastContact && (
          <div
            key={game.impact}
            className={`impact-burst target-${game.lastContact.target} ${game.lastContact.guarded ? "guard-burst" : "hit-burst"}`}
            style={{ left: `${game.lastContact.x}%`, top: `${game.lastContact.y}%` }}
            aria-hidden="true"
          >
            <span />
            <b>{game.lastContact.guarded ? "CLANG" : "POW"}</b>
          </div>
        )}

</>;
}

export default function Page() {
  return <GameErrorBoundary>{(resetKey) => <Home key={resetKey} />}</GameErrorBoundary>;
}

function Home() {
  const balanceRef = useRef<Record<string, { speed: number; power: number; defense: number }>>({});
  useEffect(() => {
    const controller = new AbortController();
    let latestRequest = 0;
    const refresh = () => {
      const request = ++latestRequest;
      fetch("/api/fighter-balance", { cache: "no-store", signal: controller.signal })
        .then(response => response.ok ? response.json() : null)
        .then(data => { if (request === latestRequest && data?.balance && typeof data.balance === "object") balanceRef.current = data.balance; })
        .catch(() => {});
    };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(onVisible, 15000);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);
  const balanceFactor = (fighter: string, stat: "speed" | "power" | "defense") => {
    return fighterBalanceFactor(balanceRef.current, fighter, stat);
  };
  const [onlineOpen, setOnlineOpen] = useState(false);
  useEffect(() => {
    if (/^#sala=\d{4}$/.test(window.location.hash)) {
      const timer = window.setTimeout(() => setOnlineOpen(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);
  const [onlineRole, setOnlineRole] = useState<RoomRole | null>(null);
  const onlineRoleRef = useRef<RoomRole | null>(null);
  const [onlineStartPending, setOnlineStartPending] = useState(false);
  const [onlineLaunchMode, setOnlineLaunchMode] = useState<OnlineMode | null>(null);

  const [selected, setSelected] = useState<FighterId>("maletilla");
  const [localOpponent, setLocalOpponent] = useState<FighterId>("vanessa");
  const [coopPlayerOne, setCoopPlayerOne] = useState<FighterId>("maletilla");
  const [coopPlayerTwo, setCoopPlayerTwo] = useState<FighterId>("vanessa");
  const [coopHumanPlayers, setCoopHumanPlayers] = useState<1 | 2>(1);
  const [lobbyLocked, setLobbyLocked] = useState<[boolean, boolean]>([false, false]);
  const [lobbyModesOpen, setLobbyModesOpen] = useState(false);
  const [touchSlot, setTouchSlot] = useState<0 | 1>(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [game, setGame] = useState<GameState>(freshGame);
  const [soundOn, setSoundOn] = useState(false);
  const [streak, setStreak] = useState(0);
  const [roundCall, setRoundCall] = useState("");
  const [roundNumber, setRoundNumber] = useState(1);
  const [roundWins, setRoundWins] = useState<Record<Side, number>>({ player: 0, cpu: 0 });
  const [combo, setCombo] = useState<Record<Side, number>>({ player: 0, cpu: 0 });
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [battleMode, setBattleMode] = useState<BattleMode>("cpu");
  const [aiStyle, setAiStyle] = useState<AiStyle>("balanced");
  const [trainingMode, setTrainingMode] = useState(false);
  const [arcadeTool, setArcadeTool] = useState<ArcadeTool>(null);
  const [controlSize, setControlSize] = useState<ControlSize>("xl");
  const [fighterStyle, setFighterStyle] = useState<FighterStyle>("classic");
  const [lobbyEditorOpen, setLobbyEditorOpen] = useState(false);
  const [advancedEditorOpen, setAdvancedEditorOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<LobbyEditTarget | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [editorPinOpen, setEditorPinOpen] = useState(false);
  const [editorPin, setEditorPin] = useState("");
  const [editorPinError, setEditorPinError] = useState(false);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const [lobbyDesign, setLobbyDesign] = useState<LobbyDesign>(DEFAULT_LOBBY_DESIGN);
  const [lobbyDesignLoaded, setLobbyDesignLoaded] = useState(false);
  const hasLocalDesignRef = useRef(false);
  const [analyticsConsent, setAnalyticsConsent] = useState<AnalyticsConsent>("unknown");
  const [analyticsReady, setAnalyticsReady] = useState(false);
  const [analyticsNoticeOpen, setAnalyticsNoticeOpen] = useState(true);
  const orderedFighters = useMemo(() => arrangedOrder(FIGHTER_ORDER, lobbyDesign.fighterOrder), [lobbyDesign.fighterOrder]);
  const orderedModes = useMemo(() => arrangedOrder(MODE_ORDER, lobbyDesign.modeOrder), [lobbyDesign.modeOrder]);
  const [musicOn, setMusicOn] = useState(false);
  const [progress, setProgress] = useState<ArcadeProgress>({ fights: 0, adventures: 0, orbs: 0, bestCombo: 0 });
  const [campaignStep, setCampaignStep] = useState<CampaignStep>(0);
  const [campaignScore, setCampaignScore] = useState(0);
  const [bossHealth, setBossHealth] = useState(CAMPAIGN_BOSS_MAX_HEALTH);
  const [bossAttack, setBossAttack] = useState(0);
  const [bossWarning, setBossWarning] = useState(false);
  const [bossDodging, setBossDodging] = useState(false);
  const [bossDodgeReady, setBossDodgeReady] = useState(true);
  const [bossPlayerHit, setBossPlayerHit] = useState(false);
  const [ultimateCharge, setUltimateCharge] = useState(50);
  const [finalFlash, setFinalFlash] = useState(0);
  const [bossPhase, setBossPhase] = useState(1);
  const [practiceStance, setPracticeStance] = useState<"idle" | "block" | "crouch">("idle");
  const [paused, setPaused] = useState(false);
  const [resumeCountdown, setResumeCountdown] = useState(0);
  const [gamepadCount, setGamepadCount] = useState(0);
  const [playerWalkIntent, setPlayerWalkIntent] = useState<WalkIntent>("neutral");
  const [cpuWalkIntent, setCpuWalkIntent] = useState<WalkIntent>("neutral");
  const arenaRef = useRef<HTMLElement | null>(null);
  const playerFighterRef = useRef<HTMLDivElement | null>(null);
  const cpuFighterRef = useRef<HTMLDivElement | null>(null);
  const [arenaWidth, setArenaWidth] = useState(0);
  const fighterBoundsRef = useRef({ min: 7, max: 93 });
  const [fighterBounds, setFighterBounds] = useState({ min: 7, max: 93 });
  const [measuredApproachGap, setMeasuredApproachGap] = useState(20);
  const lastMovementRenderRef = useRef(0);
  const [movementGear, setMovementGear] = useState<Record<Side, MovementGear>>({ player: "still", cpu: "still" });
  const [fightCall, setFightCall] = useState<FightCall>(null);
  const [fightersReady, setFightersReady] = useState(false);
  const [readyFramePair, setReadyFramePair] = useState("");
  const [rankingOpen, setRankingOpen] = useState(false);
  const [pendingRanking, setPendingRanking] = useState<{ mode: LeaderboardMode; score: number } | null>(null);
  const [fightPickup, setFightPickup] = useState<FightPickup | null>(null);
  const [immuneUntil, setImmuneUntil] = useState<Record<Side, number>>({ player: 0, cpu: 0 });
  const [immuneClock, setImmuneClock] = useState(0);
  const [superMeter, setSuperMeter] = useState<Record<Side, number>>({ player: 0, cpu: 0 });
  const superMeterRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const [damagePops, setDamagePops] = useState<DamagePop[]>([]);
  const [superFlash, setSuperFlash] = useState<SuperFlash>(null);
  const [superFx, setSuperFx] = useState<SuperFx>(null);
  const [superAnim, setSuperAnim] = useState<Record<Side, SuperAnim | null>>({ player: null, cpu: null });
  const [stunned, setStunned] = useState<Record<Side, boolean>>({ player: false, cpu: false });
  const [lowAttack, setLowAttack] = useState<Record<Side, boolean>>({ player: false, cpu: false });
  const [vsScreen, setVsScreen] = useState<{ id: number } | null>(null);
  const [arcadeRun, setArcadeRun] = useState<ArcadeRun | null>(null);
  const arcadeRunRef = useRef<ArcadeRun | null>(null);
  const [passiveDog, setPassiveDog] = useState<PassiveDog | null>(null);
  const [passiveBadge, setPassiveBadge] = useState<Record<Side, { text: string; id: number } | null>>({ player: null, cpu: null });
  const [matchStats, setMatchStats] = useState<MatchStats>(freshMatchStats);
  const [roundEndKind, setRoundEndKind] = useState<"ko" | "perfect" | "time">("ko");
  const cpuSpecialReadyAtRef = useRef(0);
  // A SUPER can't be interrupted during its startup, and the CPU waits while the cinematic plays.
  const superArmorUntilRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const audioRef = useRef<ArcadeAudio | null>(null);
  const preloadedFramesRef = useRef<HTMLImageElement[]>([]);
  // Passive-ability counters (reset every round).
  const passiveHitsRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const passiveSpecialsRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const gameRef = useRef(game);
  const immuneUntilRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const keysRef = useRef(new Set<string>());
  const playerJoystickRef = useRef<HTMLDivElement | null>(null);
  const cpuJoystickRef = useRef<HTMLDivElement | null>(null);
  const stickTrackingRef = useRef<Partial<Record<Side, () => void>>>({});
  const guardTrackingRef = useRef<Partial<Record<Side, () => void>>>({});
  const joystickDirectionRef = useRef<Record<Side, -1 | 0 | 1>>({ player: 0, cpu: 0 });
  const joystickJumpLatchedRef = useRef<Record<Side, boolean>>({ player: false, cpu: false });
  const joystickCrouchRef = useRef<Record<Side, boolean>>({ player: false, cpu: false });
  const [joystickVector, setJoystickVector] = useState<Record<Side, { x: number; y: number }>>({ player: { x: 0, y: 0 }, cpu: { x: 0, y: 0 } });
  const cooldownRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const jumpLockRef = useRef<Record<Side, boolean>>({ player: false, cpu: false });
  const jumpTravelRef = useRef<Partial<Record<Side, { velocity: number; remaining: number }>>>({});
  const guardHeldRef = useRef<Record<Side, boolean>>({ player: false, cpu: false });
  const crouchHeldRef = useRef<Record<Side, boolean>>({ player: false, cpu: false });
  const movementVelocityRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const movementHeldRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const cpuAiMovementDirectionRef = useRef<-1 | 0 | 1>(0);
  const cpuFirstAttackAfterRef = useRef(0);
  const directionTapRef = useRef<Record<Side, { direction: number; at: number }>>({ player: { direction: 0, at: 0 }, cpu: { direction: 0, at: 0 } });
  const dashCooldownRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const evadeUntilRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const queuedAttackRef = useRef<Record<Side, QueuedAttack>>({ player: null, cpu: null });
  const hitRecoveryRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const takeoffInputRef = useRef<Record<Side, AttackInput | null>>({ player: null, cpu: null });
  // Every attack owns a token. A delayed hit is ignored when its fighter was
  // interrupted, knocked down or has already started another move.
  const attackTokenRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const guardStartedRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const performAttackRef = useRef<(side: Side, level?: AttackLevel, normalMove?: NormalMove) => void>(() => undefined);
  const throwRef = useRef<(side: Side) => void>(() => undefined);
  const comboCountRef = useRef<Record<Side, number>>({ player: 0, cpu: 0 });
  const comboTimerRef = useRef<Record<Side, number | null>>({ player: null, cpu: null });
  const fightCallTimerRef = useRef<number | null>(null);
  const handledEndRef = useRef(false);
  const introTimerRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const resumeSequenceRef = useRef<symbol | null>(null);
  const transientTimersRef = useRef<Set<number>>(new Set());
  const hitCampaignBossRef = useRef<(ultimate?: boolean) => void>(() => undefined);
  const dodgeCampaignBossRef = useRef<() => void>(() => undefined);
  const resetToSelectRef = useRef<() => void>(() => undefined);
  const bossAttackCooldownRef = useRef(0);
  const bossDodgeUntilRef = useRef(0);
  const bossRewardedRef = useRef(false);
  const rankingCapturedRef = useRef(false);
  const visitRecordedRef = useRef(false);
  const matchActivityRef = useRef<{ mode: ActivityMode; fighter: FighterId; reported: boolean } | null>(null);

  useEffect(() => {
    // The server and the initial client render must match. Restore the saved
    // design after hydration, before allowing the save effect to write it.
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        const saved = window.localStorage.getItem("hardcore-lobby-design-v1");
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<LobbyDesign>;
          hasLocalDesignRef.current = true;
          setLobbyDesign(lobbyDesignFrom(parsed));
        }
      } catch { /* A damaged or unavailable saved design must not block play. */ }
      setLobbyDesignLoaded(true);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void fetch("/api/menu-design", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!active || hasLocalDesignRef.current || !data?.design) return;
        setLobbyDesign(lobbyDesignFrom(data.design));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!lobbyDesignLoaded) return;
    try { window.localStorage.setItem("hardcore-lobby-design-v1", JSON.stringify(lobbyDesign)); }
    catch { /* The editor remains usable if storage is unavailable. */ }
  }, [lobbyDesign, lobbyDesignLoaded]);
  useEffect(() => {
    // The lightweight editor can be open in a second tab of the same browser.
    const syncDesign = (event: StorageEvent) => {
      if (event.key !== "hardcore-lobby-design-v1" || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as Partial<LobbyDesign>;
        hasLocalDesignRef.current = true;
        setLobbyDesign(lobbyDesignFrom(parsed));
      } catch { /* Ignore an invalid update and keep the current menu. */ }
    };
    window.addEventListener("storage", syncDesign);
    return () => window.removeEventListener("storage", syncDesign);
  }, []);
  useEffect(() => {
    const restore = window.setTimeout(() => {
      try {
        const choice = window.localStorage.getItem("hardcore-analytics-choice-v1");
        if (choice === "accepted" || choice === "limited") {
          setAnalyticsConsent(choice);
          setAnalyticsNoticeOpen(false);
        }
      } catch { /* The choice only affects optional detailed statistics. */ }
      setAnalyticsReady(true);
    }, 0);
    return () => window.clearTimeout(restore);
  }, []);
  const recordActivity = useCallback((eventType: "visit" | "mode_start" | "match_start" | "match_end", values: { mode?: ActivityMode; fighter?: FighterId; outcome?: "victory" | "defeat" | "draw" } = {}, force = false) => {
    if (!force && analyticsConsent !== "accepted") return;
    // Recording can never delay controls or a match.
    void fetch("/api/activity", {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ eventType, ...values }),
    }).catch(() => undefined);
  }, [analyticsConsent]);
  useEffect(() => {
    if (!analyticsReady || visitRecordedRef.current) return;
    visitRecordedRef.current = true;
    // This is an aggregate counter only. It has no identifier or player data.
    recordActivity("visit", {}, true);
  }, [analyticsReady, recordActivity]);
  const chooseAnalytics = useCallback((choice: Exclude<AnalyticsConsent, "unknown">) => {
    try { window.localStorage.setItem("hardcore-analytics-choice-v1", choice); } catch { /* Optional preference. */ }
    setAnalyticsConsent(choice); setAnalyticsNoticeOpen(false);
  }, []);
  useEffect(() => { if (editTarget) editInputRef.current?.focus(); }, [editTarget]);
  const lobbyFighter = (fighter: FighterId) => ({
    name: lobbyDesign.fighterNames[fighter]?.trim() || FIGHTERS[fighter].name,
    title: lobbyDesign.fighterTitles[fighter]?.trim() || FIGHTERS[fighter].title,
  });
  const lobbyMode = (id: string, label: string) => lobbyDesign.modeNames[id]?.trim() || label;
  const lobbyModeSubtitle = (id: string, label: string) => lobbyDesign.modeSubtitles[id]?.trim() || label;
  const lobbyLabel = (id: string, label: string) => lobbyDesign.labels[id]?.trim() || label;
  const customLobbyStyle = (key: keyof LobbyDesign) => lobbyDesign.styleOverrides?.[key] === true || lobbyDesign[key] !== DEFAULT_LOBBY_DESIGN[key];
  const textStyleAttrs = (group: string, key: string) => {
    const raw = lobbyDesign.textStyles?.[`${group}:${key}`];
    if (!raw || typeof raw !== "object") return {};
    const number = (value: unknown, fallback: number, min: number, max: number) => {
      const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };
    const color = typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "inherit";
    const background = typeof raw.background === "string" && /^#[0-9a-f]{6}$/i.test(raw.background) ? raw.background : "transparent";
    const align = raw.align === "center" || raw.align === "right" ? raw.align : "left";
    return {
      "data-lobby-text-style": "true",
      hidden: raw.hidden === true || undefined,
      style: {
        "--menu-text-color": color, "--menu-text-background": background,
        "--menu-text-opacity": String(number(raw.opacity, 100, 25, 100) / 100),
        "--menu-text-size": String(number(raw.fontSize, 100, 60, 180) / 100),
        "--menu-text-spacing": String(number(raw.letterSpacing, 0, -4, 16)),
        "--menu-text-align": align,
      } as CSSProperties,
    };
  };
  const placementAttrs = (group: string, key: string) => {
    const placement = lobbyDesign.placements?.[`${group}:${key}`];
    const textStyle = textStyleAttrs(group, key);
    if (!placement || typeof placement !== "object") return textStyle;
    const number = (value: unknown, fallback: number, min: number, max: number) => {
      const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };
    const x = number(placement.x, 0, -300, 300), y = number(placement.y, 0, -2500, 2500);
    let size = number(placement.size, 100, 60, 160) / 100;
    const width = number(placement.width, 100, 60, 160) / 100;
    if (group === "field" && (key === "heading" || key === "modesHeading")) size *= lobbyDesign.scale / 100;
    if (group === "logo") size *= lobbyDesign.logoScale / 100;
    return { ...textStyle, "data-lobby-placement": "true", style: { ...(textStyle.style as CSSProperties), "--place-x": `${x}%`, "--place-y": `${y}%`, "--place-scale-x": String(size * width), "--place-scale-y": String(size) } as CSSProperties };
  };
  const editAttrs = (group: LobbyEditGroup, key: string, label: string, value: string) => ({ "data-edit-group": group, "data-edit-key": key, "data-edit-label": label, "data-edit-value": value, ...placementAttrs(group, key) });
  const handleLobbyEditClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (!lobbyEditorOpen || advancedEditorOpen) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest(".direct-editor-toolbar")) return;
    if (editTarget) {
      if (target.closest("button, a")) { event.preventDefault(); event.stopPropagation(); }
      return;
    }
    const item = target.closest<HTMLElement>("[data-edit-group]");
    if (item && event.currentTarget.contains(item)) {
      const { editGroup, editKey, editLabel, editValue } = item.dataset;
      if (!editGroup || !editKey) return;
      event.preventDefault();
      event.stopPropagation();
      setEditTarget({ group: editGroup as LobbyEditGroup, key: editKey, label: editLabel || "Texto" });
      setEditDraft(editValue ?? "");
      return;
    }
    // While editing, pressing other game buttons must not start a match.
    if (target.closest("button, a")) { event.preventDefault(); event.stopPropagation(); }
  };
  const saveDirectEdit = () => {
    if (!editTarget) return;
    const { group, key } = editTarget;
    setLobbyDesign(current => group === "field"
      ? { ...current, [key]: editDraft }
      : { ...current, [group]: { ...current[group], [key]: editDraft } });
    setEditTarget(null);
  };
  const lobbyStyle = {
    "--lobby-accent": lobbyDesign.accent,
    "--lobby-panel": lobbyDesign.panel,
    "--lobby-ink": lobbyDesign.ink,
    "--lobby-scale": `${lobbyDesign.scale / 100}`,
    "--lobby-card-height": `${lobbyDesign.cardHeight}px`,
    "--lobby-columns": String(lobbyDesign.columns),
    "--lobby-name-scale": `${lobbyDesign.nameSize / 100}`,
    "--lobby-logo-scale": `${lobbyDesign.logoScale / 100}`,
    "--lobby-card-gap": `${lobbyDesign.cardGap}px`,
    "--lobby-card-radius": `${lobbyDesign.cardRadius}px`,
    "--lobby-mode-gap": `${lobbyDesign.modeGap}px`,
    "--lobby-background": lobbyDesign.backgroundImage ? `url("${lobbyDesign.backgroundImage.replace(/"/g, "")}")` : "none",
    "--lobby-dim": `${lobbyDesign.backgroundDim / 100}`,
  } as CSSProperties;

  // In 1P mode the rival can be chosen too; a mirror match falls back to the next fighter.
  const opponent: FighterId = battleMode === "local" || localOpponent !== selected ? localOpponent : orderedFighters[(orderedFighters.indexOf(selected) + 1) % orderedFighters.length];
  const framePair = `${selected}:${opponent}`;
  const fightReady = fightersReady && readyFramePair === framePair;
  // Scale the new fighters' approach spacing to their actual rendered width.
  const newFighterMatch = ["cesaret", "borja", "bacora", "bonviure", "elchica", "ogalla", "xuso", "bomba", "rafeta", "tonimassama"].includes(selected) || ["cesaret", "borja", "bacora", "bonviure", "elchica", "ogalla", "xuso", "bomba", "rafeta", "tonimassama"].includes(opponent);
  const minimumCombatGap = newFighterMatch ? measuredApproachGap : 7.6;
  const fighterMinX = newFighterMatch ? fighterBounds.min : 7;
  const fighterMaxX = newFighterMatch ? fighterBounds.max : 93;

  useEffect(() => {
    if (!newFighterMatch) {
      fighterBoundsRef.current = { min: 7, max: 93 };
    }
    const arena = arenaRef.current;
    if (!arena) return;
    const measure = () => {
      const arenaWidth = arena.clientWidth;
      setArenaWidth((current) => current === arenaWidth ? current : arenaWidth);
      // Classic fighters still need the arena width to aim their effects.
      if (!newFighterMatch) return;
      const probe = document.createElement("div");
      probe.className = `fighter motion-rig fighter-size-probe ${selected}`;
      Object.assign(probe.style, { position: "absolute", left: "-2000px", visibility: "hidden", pointerEvents: "none" });
      arena.appendChild(probe);
      const playerWidth = probe.getBoundingClientRect().width;
      probe.className = `fighter motion-rig fighter-size-probe ${opponent}`;
      const opponentWidth = probe.getBoundingClientRect().width;
      probe.remove();
      const fighterWidth = Math.max(playerWidth, opponentWidth);
      const launchDrift = Math.max(20, Math.min(55, window.innerWidth * 0.038));
      // Attack art extends beyond the body box; reserve space for weapons at the edges.
      const next = visibleFighterBounds(arenaWidth, fighterWidth * 1.2, 7, 93, 12, launchDrift);
      const nextApproachGap = combatApproachGap(arenaWidth, fighterWidth);
      fighterBoundsRef.current = next;
      setFighterBounds((current) => Math.abs(current.min - next.min) < 0.05 && Math.abs(current.max - next.max) < 0.05 ? current : next);
      setMeasuredApproachGap((current) => Math.abs(current - nextApproachGap) < 0.05 ? current : nextApproachGap);
      setGame((current) => {
        // The portrait arena can be measured once while it is still narrow.
        // Keep the countdown spawns anchored to the latest settled width;
        // otherwise both fighters start almost on top of each other.
        if (current.phase === "intro") {
          return Math.abs(current.playerX - next.min) < 0.05 && Math.abs(current.cpuX - next.max) < 0.05
            ? current
            : { ...current, playerX: next.min, cpuX: next.max };
        }
        const playerOnLeft = current.playerX <= current.cpuX;
        let playerX = Math.max(next.min, Math.min(next.max, current.playerX));
        let cpuX = Math.max(next.min, Math.min(next.max, current.cpuX));
        const gap = Math.min(nextApproachGap, next.max - next.min);
        if (Math.abs(cpuX - playerX) < gap) {
          let low = (playerX + cpuX) / 2 - gap / 2;
          let high = low + gap;
          if (low < next.min) { high += next.min - low; low = next.min; }
          if (high > next.max) { low -= high - next.max; high = next.max; }
          playerX = playerOnLeft ? low : high;
          cpuX = playerOnLeft ? high : low;
        }
        if (Math.abs(current.playerX - playerX) < 0.05 && Math.abs(current.cpuX - cpuX) < 0.05) return current;
        return { ...current, playerX, cpuX };
      });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(arena);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [game.phase, newFighterMatch, opponent, selected]);
  const playerData = FIGHTERS[selected];
  const cpuData = FIGHTERS[opponent];
  const stage = STAGES[stageIndex];
  useEffect(() => {
    const phaseLabel = game.phase === "select"
      ? "Lobby"
      : game.phase === "fight"
        ? `${playerData.name} vs ${cpuData.name}`
        : game.phase === "orbs"
          ? "Rompeobjetos"
          : game.phase === "platform"
            ? "Aventura Central"
            : game.phase === "coop"
              ? "Aventura Cooperativa"
              : game.phase === "prison-slug"
                ? "Prison Slug"
              : game.phase === "campaign-final"
                ? "Jefe Final"
                : "Arcade";
    document.title = `${GAME_TITLE} · ${GAME_VERSION} · ${phaseLabel}`;
  }, [cpuData.name, game.phase, playerData.name]);

  // Input can arrive as soon as the recovery pose is visible. Read the same
  // state the player sees, including between commit and passive effects.
  useLayoutEffect(() => {
    gameRef.current = game;
  }, [game]);

  useLayoutEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => { immuneUntilRef.current = immuneUntil; }, [immuneUntil]);

  useEffect(() => {
    const markReady = () => setFightersReady(true);
    if (document.documentElement.classList.contains("arcade-assets-ready")) markReady();
    window.addEventListener("arcade:assets-ready", markReady);
    // Mobile Safari can leave an image request pending indefinitely, which used
    // to keep every game-mode button disabled even though the menu was usable.
    const isIpad = /iPad/i.test(navigator.userAgent)
      || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    const readyFallback = window.setTimeout(markReady, isIpad ? 6500 : 8000);
    return () => {
      window.clearTimeout(readyFallback);
      window.removeEventListener("arcade:assets-ready", markReady);
    };
  }, []);

  useEffect(() => {
    if (lobbyEditorOpen) {
      // The menu editor does not need decoded fight animations. Releasing the
      // retained images reduces pressure while the iPhone keyboard is open.
      preloadedFramesRef.current = [];
      return;
    }
    // CSS swaps whole images during an action. Prepare only the active pair so
    // the first punch or jump doesn't show an empty image while it downloads.
    const spookyFrames = ["perro-correr-01", "perro-correr-02", "perro-correr-03", "perro-correr-04", "perro-mordisco-03", "perro-mordisco-04", "perro-mordisco-05", "perro-mordisco-06", "perro-mordisco-07", "perro-mordisco-08", "perro-alerta", "perro-pata-arriba", "meada-1", "meada-2", "meada-3"].map(name => `/assets/new-fighters/xuso-v3/${name}.webp`);
    // Effects use <img> elements rather than CSS, so the stylesheet scan does
    // not find them. Warm just the two fighters' special assets as well.
    const specialFrames = [selected, opponent].flatMap(fighter => [MOVE_ASSETS[specialFor(fighter, 1)], MOVE_ASSETS[specialFor(fighter, 2)]]);
    const sources = [...new Set([...specialFrames, ...(selected === "xuso" || opponent === "xuso" ? spookyFrames : []), ...FIGHTER_FRAMES[selected], ...FIGHTER_FRAMES[opponent], ...cssFramesFor(selected), ...cssFramesFor(opponent), ...superFramesFor(selected), ...superFramesFor(opponent)])];
    // iOS WebKit can terminate the page when many decoded images are retained.
    // Keep a small working set there and let the browser manage the rest.
    const appleMobile = isAppleMobile(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
    const android = /Android/i.test(navigator.userAgent);
    const retainedFrameLimit = appleMobile ? 8 : android ? 12 : Infinity;
    const keep: HTMLImageElement[] = [];
    preloadedFramesRef.current = keep;
    let cancelled = false;
    let index = 0;
    const active = new Set<{ image: HTMLImageElement; finish: () => void }>();
    const load = (source: string) => new Promise<void>((resolve) => {
      const image = new window.Image();
      let finished = false;
      const item = { image, finish: () => {
        if (finished) return;
        finished = true;
        markFrameLoaded(image);
        image.onload = null;
        image.onerror = null;
        active.delete(item);
        resolve();
      } };
      active.add(item);
      image.decoding = "async";
      retainPreloadImage(keep, image, retainedFrameLimit);
      const onLoaded = () => {
        if (!appleMobile && typeof image.decode === "function") void image.decode().catch(() => undefined).finally(item.finish);
        else item.finish();
      };
      image.onload = onLoaded;
      image.onerror = item.finish;
      image.src = source;
      if (image.complete && image.naturalWidth) onLoaded();
    });
    const worker = async () => {
      while (!cancelled && index < sources.length) {
        const source = sources[index++];
        await load(source);
      }
    };
    // A failed network request must not prevent anyone from entering a match.
    const fallback = window.setTimeout(() => { if (!cancelled) setReadyFramePair(framePair); }, 10000);
    void Promise.all(Array.from({ length: appleMobile ? 2 : 4 }, worker)).then(() => {
      if (!cancelled) { window.clearTimeout(fallback); setReadyFramePair(framePair); }
    });
    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
      active.forEach(({ image, finish }) => { image.removeAttribute("src"); finish(); });
    };
  }, [selected, opponent, framePair, lobbyEditorOpen]);

  useEffect(() => {
    const syncGamepads = (event?: Event) => {
      const reported = (event as CustomEvent<{ count?: number }> | undefined)?.detail?.count;
      setGamepadCount(Math.max(0, Math.min(2, reported ?? Number(document.documentElement.dataset.gamepads || 0))));
      if ((reported ?? Number(document.documentElement.dataset.gamepads || 0)) >= 2) {
        setBattleMode("local");
        setCoopHumanPlayers(2);
      }
    };
    const firstSync = window.requestAnimationFrame(() => syncGamepads());
    window.addEventListener("arcade:gamepads", syncGamepads);
    return () => {
      window.cancelAnimationFrame(firstSync);
      window.removeEventListener("arcade:gamepads", syncGamepads);
    };
  }, []);

  useEffect(() => {
    const handle = (event: Event) => {
      if (gameRef.current.phase !== "select" || arcadeTool || rankingOpen) return;
      const { slot, action, direction } = (event as CustomEvent<{ slot: 0 | 1; action: string; direction: number }>).detail;
      if (slot !== 0 && slot !== 1) return;
      if (action === "confirm" || action === "back") {
        setLobbyLocked(current => current.map((value, index) => index === slot ? action === "confirm" : value) as [boolean, boolean]);
        setLobbyModesOpen(action === "confirm");
      } else if (action === "move" && !lobbyLocked[slot]) {
        if (slot === 1) setBattleMode("local");
        const cycle = (current: FighterId) => orderedFighters[(orderedFighters.indexOf(current) + direction + orderedFighters.length) % orderedFighters.length];
        (slot === 0 ? setSelected : setLocalOpponent)(cycle);
      }
    };
    window.addEventListener("arcade:lobby", handle);
    return () => window.removeEventListener("arcade:lobby", handle);
  }, [arcadeTool, rankingOpen, lobbyLocked, orderedFighters]);

  // As soon as a pad picks its fighter, jump to the game modes so ✕ again plays.
  const anyLobbyLocked = lobbyLocked[0] || lobbyLocked[1];
  useEffect(() => {
    if (game.phase !== "select" || !anyLobbyLocked) return;
    const target = document.querySelector<HTMLButtonElement>(".mode-start-actions [data-gamepad-default]:not(:disabled)")
      ?? document.querySelector<HTMLButtonElement>(".lobby-games button:not(:disabled)");
    if (!target || target.contains(document.activeElement) || document.activeElement?.closest(".lobby-games")) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [game.phase, anyLobbyLocked]);

  const later = useCallback((callback: () => void, delay: number, runWhilePaused = false) => {
    let timer = 0;
    const run = () => {
      transientTimersRef.current.delete(timer);
      if (pausedRef.current && !runWhilePaused) {
        timer = window.setTimeout(run, 100);
        transientTimersRef.current.add(timer);
        return;
      }
      callback();
    };
    timer = window.setTimeout(run, delay);
    transientTimersRef.current.add(timer);
    return timer;
  }, []);

  const clearTransientTimers = useCallback(() => {
    transientTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    transientTimersRef.current.clear();
  }, []);

  const resumeGame = useCallback(() => {
    if (!pausedRef.current || resumeSequenceRef.current) return;
    const sequence = Symbol();
    resumeSequenceRef.current = sequence;
    setResumeCountdown(3);
    later(() => { if (resumeSequenceRef.current === sequence) setResumeCountdown(2); }, 650, true);
    later(() => { if (resumeSequenceRef.current === sequence) setResumeCountdown(1); }, 1300, true);
    later(() => {
      if (resumeSequenceRef.current !== sequence) return;
      resumeSequenceRef.current = null;
      setResumeCountdown(0);
      if (!document.hidden) setPaused(false);
    }, 1950, true);
  }, [later]);

  useEffect(() => {
    const latestExpiry = Math.max(immuneUntil.player, immuneUntil.cpu);
    if (!latestExpiry || latestExpiry <= Date.now()) return;
    const firstTick = window.setTimeout(() => setImmuneClock(Date.now()), 0);
    const timer = window.setInterval(() => {
      const now = Date.now();
      setImmuneClock(now);
      if (now >= latestExpiry) window.clearInterval(timer);
    }, 250);
    return () => { window.clearTimeout(firstTick); window.clearInterval(timer); };
  }, [immuneUntil]);

  useEffect(() => {
    const cores = navigator.hardwareConcurrency || 8;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    const isRaspberryPi = /linux arm|aarch64/i.test(navigator.userAgent);
    const lightweight = memory < 4 || (cores <= 2 && memory < 6);
    document.documentElement.classList.toggle("arcade-performance-lite", lightweight);
    document.documentElement.classList.toggle("arcade-raspberry", isRaspberryPi && !lightweight);
    return () => {
      document.documentElement.classList.remove("arcade-performance-lite");
      document.documentElement.classList.remove("arcade-raspberry");
    };
  }, []);

  useEffect(() => {
    if (game.phase !== "select") return;
    const rotation = window.setTimeout(() => {
      setStageIndex((current) => (current + 1) % STAGES.length);
    }, 7000);
    return () => window.clearTimeout(rotation);
  }, [game.phase, stageIndex]);

  useEffect(() => {
    const hydration = window.setTimeout(() => {
      try {
        const saved = Number(window.localStorage.getItem("benifaio-streak") || 0);
        if (Number.isFinite(saved)) setStreak(saved);
        const savedDifficulty = window.localStorage.getItem("benifaio-difficulty");
        if (savedDifficulty === "normal" || savedDifficulty === "easy" || savedDifficulty === "hard") setDifficulty(savedDifficulty);
        const savedProgress = JSON.parse(window.localStorage.getItem("benifaio-progress") || "null") as ArcadeProgress | null;
        if (savedProgress) setProgress(savedProgress);
        const savedAiStyle = window.localStorage.getItem("hardcore-ai-style");
        if (savedAiStyle === "balanced" || savedAiStyle === "aggressive" || savedAiStyle === "defensive") setAiStyle(savedAiStyle);
        const savedControlSize = window.localStorage.getItem("hardcore-control-size");
        if (savedControlSize === "large" || savedControlSize === "xl") setControlSize(savedControlSize);
        const savedFighterStyle = window.localStorage.getItem("hardcore-fighter-style");
        if (savedFighterStyle === "classic" || savedFighterStyle === "neon" || savedFighterStyle === "gold") setFighterStyle(savedFighterStyle);
      } catch { /* A fresh profile is used when storage is blocked or invalid. */ }
    }, 0);
    return () => window.clearTimeout(hydration);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("arcade-controls-xl", controlSize === "xl");
    return () => document.documentElement.classList.remove("arcade-controls-xl");
  }, [controlSize]);

  const awardProgress = useCallback((category: "fights" | "adventures" | "orbs", score = 0) => {
    setProgress((current) => {
      const next: ArcadeProgress = { ...current, [category]: current[category] + 1 };
      if (category === "orbs") next.bestOrb = Math.max(current.bestOrb ?? 0, score);
      if (category === "adventures") next.bestAdventure = Math.max(current.bestAdventure ?? 0, score);
      if (category !== "fights") next.medals = (current.medals ?? 0) + (score >= 15000 ? 3 : score >= 7000 ? 2 : 1);
      window.localStorage.setItem("benifaio-progress", JSON.stringify(next));
      return next;
    });
  }, []);

  const getAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = new ArcadeAudio();
    return audioRef.current;
  }, []);

  useEffect(() => {
    const themeByPhase: Partial<Record<Phase, MusicTheme>> = {
      intro: "fight", fight: "fight", ko: "fight", over: "victory", orbs: "orbs",
      platform: "adventure", coop: "coop", "campaign-final": "boss",
    };
    const theme = themeByPhase[game.phase];
    const audio = audioRef.current;
    if (!soundOn || !musicOn || !theme) {
      audio?.stopMusic();
      return;
    }
    getAudio().startMusic(theme);
  }, [game.phase, getAudio, musicOn, soundOn]);

  const haptic = useCallback((pattern: number | number[]) => {
    try { navigator.vibrate?.(pattern); } catch { /* Optional on supported phones. */ }
  }, []);

  const beep = useCallback(
    (frequency: number, duration = 0.07, type: OscillatorType = "square") => {
      if (!soundOn) return;
      // Audio is an enhancement; gameplay remains available if the browser blocks it.
      getAudio().blip(frequency, duration, type);
    },
    [getAudio, soundOn],
  );

  const sfx = useCallback((kind: HitKind) => { if (soundOn) getAudio().hit(kind); }, [getAudio, soundOn]);
  const swing = useCallback((strength: "light" | "heavy" | "special") => { if (soundOn) getAudio().swing(strength); }, [getAudio, soundOn]);
  const jingle = useCallback((kind: Parameters<ArcadeAudio["jingle"]>[0]) => { if (soundOn) getAudio().jingle(kind); }, [getAudio, soundOn]);

  const addMeter = useCallback((side: Side, amount: number) => {
    const fighter = side === "player" ? selected : opponent;
    const previous = superMeterRef.current[side];
    const fighterPassive = FIGHTER_PROFILES[fighter].passive.id;
    const next = Math.min(SUPER_MAX, previous + amount * (trainingMode ? 3 : 1) * (fighterPassive === "prismCharge" ? 1.5 : 1));
    if (next === previous) return;
    superMeterRef.current = { ...superMeterRef.current, [side]: next };
    setSuperMeter(superMeterRef.current);
    if (previous < SUPER_MAX && next >= SUPER_MAX && side === "player") jingle("meter");
  }, [jingle, opponent, selected, trainingMode]);

  const popDamage = useCallback((pop: Omit<DamagePop, "id">) => {
    const id = Date.now() + Math.random();
    setDamagePops((current) => [...current.slice(-5), { ...pop, id }]);
    window.setTimeout(() => setDamagePops((current) => current.filter((item) => item.id !== id)), 900);
  }, []);

  const endRound = useCallback((winner: Side | "draw") => {
    if (handledEndRef.current) return;
    handledEndRef.current = true;
    if (winner === "player") {
      setStreak((current) => {
        const next = current + 1;
        window.localStorage.setItem("benifaio-streak", String(next));
        return next;
      });
      jingle("win");
      awardProgress("fights");
      setProgress((current) => {
        const winsByFighter = { ...(current.winsByFighter ?? {}), [selected]: (current.winsByFighter?.[selected] ?? 0) + 1 };
        const next = { ...current, winsByFighter };
        window.localStorage.setItem("benifaio-progress", JSON.stringify(next));
        return next;
      });
    } else {
      setStreak(0);
      window.localStorage.setItem("benifaio-streak", "0");
      jingle("lose");
      if (winner === "cpu") {
        setProgress((current) => {
          const next = { ...current, losses: (current.losses ?? 0) + 1 };
          window.localStorage.setItem("benifaio-progress", JSON.stringify(next));
          return next;
        });
      }
    }
  }, [awardProgress, jingle, selected]);

  const showFightCall = useCallback((text: string, side: Side) => {
    setFightCall({ text, side, id: Date.now() });
    if (fightCallTimerRef.current) clearTimeout(fightCallTimerRef.current);
    fightCallTimerRef.current = window.setTimeout(() => {
      setFightCall(null);
      fightCallTimerRef.current = null;
    }, 880);
  }, []);

  const registerCombo = useCallback((side: Side) => {
    const nextValue = comboCountRef.current[side] + 1;
    comboCountRef.current[side] = nextValue;
    setCombo((current) => ({ ...current, [side]: nextValue }));
    if (nextValue === 2) showFightCall("¡DOS GOLPES!", side);
    if (nextValue === 3) showFightCall("¡COMBO LIMPIO!", side);
    if (nextValue >= 4) showFightCall(`¡RÁFAGA ×${nextValue}!`, side);
    if (side === "player") setMatchStats((stats) => nextValue > stats.maxCombo ? { ...stats, maxCombo: nextValue } : stats);
    if (side === "player" && nextValue > progress.bestCombo) {
        setProgress((profile) => {
          const next = { ...profile, bestCombo: nextValue };
          window.localStorage.setItem("benifaio-progress", JSON.stringify(next));
          return next;
        });
    }
    if (comboTimerRef.current[side]) clearTimeout(comboTimerRef.current[side]);
    comboTimerRef.current[side] = window.setTimeout(() => {
      comboCountRef.current[side] = 0;
      setCombo((current) => ({ ...current, [side]: 0 }));
      comboTimerRef.current[side] = null;
    }, 1250);
  }, [progress.bestCombo, showFightCall]);

  // Lands an extra hit (multi-hit supers, poison ticks) with the same KO rules as a normal hit.
  const applyExtraHit = useCallback((attacker: Side, target: Side, amount: number, kind: DamagePop["kind"]) => {
    const live = gameRef.current;
    if (live.phase !== "fight") return;
    setGame((current) => {
      if (current.phase !== "fight") return current;
      const next = { ...current, impact: current.impact + 1, impactLevel: 2 as const, lastContact: impactOnTarget(current, target) };
      if (target === "cpu") next.cpuHealth = trainingMode ? 100 : Math.max(0, current.cpuHealth - amount);
      else next.playerHealth = Math.max(0, current.playerHealth - amount);
      if (next.playerHealth <= 0) { next.phase = "ko"; next.winner = "cpu"; next.playerAction = "launched"; }
      else if (next.cpuHealth <= 0) { next.phase = "ko"; next.winner = "player"; next.cpuAction = "launched"; }
      return next;
    });
    popDamage({ side: target, x: target === "cpu" ? live.cpuX : live.playerX, amount, kind });
    if (attacker === "player") setMatchStats((stats) => ({ ...stats, damage: stats.damage + amount }));
    sfx(kind === "super" ? "special" : "punch");
  }, [popDamage, sfx, trainingMode]);

  const applySuperBonus = useCallback((attacker: Side, target: Side, fighter: FighterId, dealt: number) => {
    const move = SUPER_MOVES[fighter];
    const now = Date.now();
    if (move.bonus === "multi") {
      for (let hit = 1; hit < (move.hits ?? 3); hit += 1) later(() => applyExtraHit(attacker, target, Math.max(2, Math.round(dealt * 0.22)), "super"), 170 * hit);
    } else if (move.bonus === "poison") {
      for (let tick = 1; tick <= 5; tick += 1) later(() => applyExtraHit(attacker, target, 2, "counter"), 650 * tick);
    } else if (move.bonus === "drain") {
      superMeterRef.current = { ...superMeterRef.current, [target]: 0 };
      setSuperMeter(superMeterRef.current);
      addMeter(attacker, 25);
    } else if (move.bonus === "heal") {
      setGame((current) => attacker === "player"
        ? { ...current, playerHealth: Math.min(100, current.playerHealth + 15) }
        : { ...current, cpuHealth: Math.min(100, current.cpuHealth + 15) });
    } else if (move.bonus === "armor") {
      immuneUntilRef.current = { ...immuneUntilRef.current, [attacker]: now + 4500 };
      setImmuneUntil(immuneUntilRef.current);
      setImmuneClock(now);
    } else if (move.bonus === "stun") {
      cooldownRef.current[target] = now + 2600;
      dashCooldownRef.current[target] = now + 2600;
      setStunned((current) => ({ ...current, [target]: true }));
      later(() => setStunned((current) => ({ ...current, [target]: false })), 2600);
    } else if (move.bonus === "push") {
      setGame((current) => {
        if (current.phase !== "fight") return current;
        const bounds = fighterBoundsRef.current;
        if (target === "cpu") return { ...current, cpuX: current.cpuX >= current.playerX ? bounds.max : bounds.min };
        return { ...current, playerX: current.playerX >= current.cpuX ? bounds.max : bounds.min };
      });
    } else if (move.bonus === "crush") {
      document.documentElement.classList.add("arcade-super-quake");
      window.setTimeout(() => document.documentElement.classList.remove("arcade-super-quake"), 700);
    }
  }, [addMeter, applyExtraHit, later]);

  // Small label above a fighter for passive abilities, so it never fights the combo callouts.
  const showPassive = useCallback((side: Side, text: string) => {
    const id = Date.now() + Math.random();
    setPassiveBadge((current) => ({ ...current, [side]: { text, id } }));
    window.setTimeout(() => setPassiveBadge((current) => current[side]?.id === id ? { ...current, [side]: null } : current), 1100);
  }, []);

  type PassiveHit = { attacker: Side; target: Side; passive: string; targetPassive: string; level: AttackLevel; isSuper: boolean; guarded: boolean; perfectGuard: boolean; immune: boolean; armored: boolean; onBeat: boolean; dealt: number };
  const applyPassiveOnHit = useCallback((hit: PassiveHit) => {
    const landed = hit.dealt > 0 && !hit.guarded && !hit.immune;
    if (hit.armored) showPassive(hit.target, "¡ARMADURA!");
    if (hit.onBeat && landed) showPassive(hit.attacker, "♪ ¡A RITMO! ×1.4");
    if (hit.passive === "investment" && landed) {
      passiveHitsRef.current[hit.attacker] += 1;
      if (passiveHitsRef.current[hit.attacker] % 4 === 0) {
        setGame((current) => hit.attacker === "player"
          ? { ...current, playerHealth: Math.min(100, current.playerHealth + 4) }
          : { ...current, cpuHealth: Math.min(100, current.cpuHealth + 4) });
        showPassive(hit.attacker, "¡INVERSIÓN! +4 ❤");
      }
    }
    if (hit.passive === "venom" && landed && hit.level > 0 && !hit.isSuper) {
      for (let tick = 1; tick <= 3; tick += 1) later(() => applyExtraHit(hit.attacker, hit.target, 2, "counter"), 600 * tick);
      showPassive(hit.target, "☠ ¡ENVENENADO!");
    }
    if (hit.passive === "angler" && landed && hit.level > 0) {
      setGame((current) => {
        if (current.phase !== "fight") return current;
        const ownX = hit.attacker === "player" ? current.playerX : current.cpuX;
        const rivalX = hit.attacker === "player" ? current.cpuX : current.playerX;
        const pulled = rivalX + Math.sign(ownX - rivalX) * 6;
        const nextX = clampFighterStep(rivalX, ownX, pulled, minimumCombatGap);
        return hit.attacker === "player" ? { ...current, cpuX: nextX } : { ...current, playerX: nextX };
      });
    }
    if (hit.passive === "jungleCut" && landed) {
      passiveHitsRef.current[hit.attacker] += 1;
      if (passiveHitsRef.current[hit.attacker] % 3 === 0) {
        later(() => applyExtraHit(hit.attacker, hit.target, 3, "counter"), 160);
        showPassive(hit.attacker, "🔪 ¡MACHETE AFILADO! +3");
      }
    }
    if (hit.targetPassive === "shieldCounter" && hit.perfectGuard) {
      later(() => applyExtraHit(hit.target, hit.attacker, 6, "counter"), 140);
      later(() => showPassive(hit.target, "🛡 ¡CONTRA DE ESCUDO!"), 140);
    }
  }, [applyExtraHit, later, minimumCombatGap, showPassive]);

  const recoveredStance = useCallback((side: Side, airborne: boolean): Action => {
    if (airborne) return "jump";
    if (guardHeldRef.current[side]) {
      guardStartedRef.current[side] = Date.now();
      return "block";
    }
    return crouchHeldRef.current[side] ? "crouch" : "idle";
  }, []);

  const performAttack = useCallback(
    (side: Side, requestedLevel: AttackLevel = 0, normalMove: NormalMove = "punch") => {
      const snapshot = gameRef.current;
      if (snapshot.phase !== "fight" || pausedRef.current) return;
      const inputLevel = requestedLevel;
      // A full meter turns special 2 into the SUPER. The CPU also has to wait
      // between specials so it can't spam them every half second.
      const superReady = requestedLevel === 2 && superMeterRef.current[side] >= SUPER_MAX;
      const cpuSpecialLocked = side === "cpu" && battleMode === "cpu" && requestedLevel > 0 && !superReady && Date.now() < cpuSpecialReadyAtRef.current;
      const level: AttackLevel = cpuSpecialLocked ? 0 : requestedLevel;
      const ownAction = side === "player" ? snapshot.playerAction : snapshot.cpuAction;
      const airborne = side === "player" ? snapshot.playerAirborne : snapshot.cpuAirborne;
      const now = Date.now();
      if (jumpLockRef.current[side] && !airborne && (ownAction === "idle" || ownAction === "walk" || ownAction === "crouch")) {
        takeoffInputRef.current[side] = { level: inputLevel, normalMove };
        return;
      }
      // Guard + punch = throw. It beats a rival who only blocks.
      if (level === 0 && normalMove === "punch" && ownAction === "block" && !airborne) {
        throwRef.current(side);
        return;
      }
      if (ownAction !== "idle" && ownAction !== "walk" && ownAction !== "dash" && ownAction !== "crouch" && ownAction !== "jump") {
        const alternatingNormal = inputLevel === 0 && !airborne && (ownAction === "punch" || ownAction === "kick") && ownAction !== normalMove;
        const inputWindow = alternatingNormal ? NORMAL_LINK_BUFFER_MS : ATTACK_BUFFER_MS;
        if ((ownAction === "punch" || ownAction === "kick" || ownAction === "special") && cooldownRef.current[side] - now <= inputWindow && !guardHeldRef.current[side]) {
          queuedAttackRef.current[side] = { level, normalMove, ready: false };
        }
        return;
      }
      if (cooldownRef.current[side] > now) return;

      queuedAttackRef.current[side] = null;
      const attackToken = attackTokenRef.current[side] + 1;
      attackTokenRef.current[side] = attackToken;

      // Lucha specials are always available; only the move recovery remains.
      const fighter = side === "player" ? selected : opponent;
      const targetFighter = side === "player" ? opponent : selected;
      const passive = FIGHTER_PROFILES[fighter].passive.id;
      const targetPassive = FIGHTER_PROFILES[targetFighter].passive.id;
      const specialMove = level > 0 ? specialFor(fighter, level as Exclude<AttackLevel, 0>) : null;
      const isSuper = superReady && !cpuSpecialLocked;
      const attackVariant = level === 0 ? ((comboCountRef.current[side] % 3) + 1) as Exclude<AttackVariant, 0> : 0;
      const comboFinisher = level === 0 && attackVariant === 3;
      // Keep close-combat frames on screen long enough for the punch/kick to be
      // unmistakable, including on touch screens that render a little slower.

      const distance = Math.abs(snapshot.playerX - snapshot.cpuX);
      const equipment = equipmentStrike(specialMove);
      const specialRange = fighterAttackRange(specialMove, normalMove, airborne) + (isSuper ? 18 : 0);
      const castOrigin = side === "player" ? snapshot.playerX : snapshot.cpuX;
      const castTarget = side === "player" ? snapshot.cpuX : snapshot.playerX;
      const weaponEnd = isSuper ? null : weaponEndpoint(specialMove, castOrigin, castTarget, airborne);
      const baseDamage = level === 2
        ? ATTACK_DAMAGE.specialTwo
        : level === 1
          ? ATTACK_DAMAGE.specialOne
          : normalMove === "kick"
            ? ATTACK_DAMAGE.kick
            : ATTACK_DAMAGE.punch;
      const comboBonus = level === 0 ? Math.min(3, Math.floor(comboCountRef.current[side] / 2)) : 0;
      const crownPower = (progress.crowns ?? 0) >= 3 ? 1 : 0;
      const rawDamage = baseDamage + crownPower + comboBonus + (comboFinisher ? 2 : 0) + (airborne ? (level > 0 ? 2 : 1) : 0);
      const cpuScale = side === "cpu" && battleMode === "cpu" ? CPU_DAMAGE_SCALE[difficulty] : 1;
      const fighterScale = powerMultiplier(fighter) * defenseMultiplier(targetFighter) * balanceFactor(fighter, "power") / balanceFactor(targetFighter, "defense");
      const superMove = SUPER_MOVES[fighter];
      const superScale = isSuper ? (superMove.bonus === "crush" ? 2.3 : superMove.bonus === "multi" ? 1.45 : 1.75) : 1;
      const ownHealth = side === "player" ? snapshot.playerHealth : snapshot.cpuHealth;
      const targetHealth = side === "player" ? snapshot.cpuHealth : snapshot.playerHealth;
      let passiveScale = 1;
      if (passive === "royalFury" && ownHealth < 30) passiveScale *= 1.2;
      if (targetPassive === "royalFury" && targetHealth < 30) passiveScale *= .8;
      if (passive === "liquidCourage") passiveScale *= 1 + Math.min(.3, passiveSpecialsRef.current[side] * .06);
      const onBeatHit = passive === "onBeat" && getAudio().isOnBeat();
      if (onBeatHit) passiveScale *= 1.4;
      const noiseBonus = passive === "noise" && level === 0 && comboCountRef.current[side] >= 2 ? 2 : 0;
      const damage = Math.max(1, Math.round((rawDamage + noiseBonus) * fighterScale * cpuScale * superScale * passiveScale));
      if (level > 0 && !isSuper) passiveSpecialsRef.current[side] += 1;
      const attackDirection = side === "player"
        ? directionToOpponent(snapshot.playerX, snapshot.cpuX)
        : directionToOpponent(snapshot.cpuX, snapshot.playerX);
      const extendedNewKick = normalMove === "kick" && ["borja", "bacora", "bonviure", "elchica", "ogalla"].includes(fighter);
      const baseActionDuration = isSuper ? 1400 : level > 0 ? (level === 2 ? 980 : LIGHT_SPECIAL_DURATION_MS) : normalMove === "kick" ? (extendedNewKick ? 760 : 620) : 480;
      const passiveSpeed = (passive === "rhythmRush" && level === 0) ? .8 : (passive === "quickTrigger" && level > 0 && !isSuper) ? .75 : 1;
      const originalDuration = Math.round((!isSuper && fighter === "xuso" && level > 0 ? (level === 2 ? 1400 : 1200) : baseActionDuration) * passiveSpeed);
      const actionDuration = level === 0 ? normalAttackDuration(originalDuration, balanceFactor(fighter, "speed")) : originalDuration;
      cooldownRef.current[side] = now + actionDuration;
      // Normals connect sooner than before so the controls feel snappy.
      const impactDelay = Math.round(actionDuration * (isSuper ? .62 : fighter === "xuso" && level > 0 ? (level === 2 ? .51 : .44) : fighter === "tonimassama" && level > 0 ? (level === 2 ? .56 : .68) : level > 0 ? .38 : extendedNewKick ? .4 : normalMove === "punch" ? .34 : .42));
      const shieldPath = specialMove === "shield" ? shieldThrowPath(castOrigin, castTarget, airborne) : null;
      const equipmentTarget = equipment?.travel
        ? equipmentStrikePath(castOrigin, castTarget, attackDirection, specialRange) : null;
      // Attacking from a crouch: a low jab that reaches crouching rivals, or a sweep that trips them.
      const isLowAttack = level === 0 && !airborne && (ownAction === "crouch" || crouchHeldRef.current[side]);
      const isKnockdownAttack = level === 2 || comboFinisher || (isLowAttack && normalMove === "kick");
      setLowAttack((current) => current[side] === isLowAttack ? current : { ...current, [side]: isLowAttack });
      const knockback = (isSuper ? 24 : level === 2 ? 18 : comboFinisher ? 8.5 : level === 1 ? 4.5 : normalMove === "kick" ? 3.4 : 2.1) + (airborne ? 2.4 : 0);
      swing(level > 0 ? "special" : normalMove === "kick" ? "heavy" : "light");
      if (side === "cpu" && battleMode === "cpu" && level > 0) cpuSpecialReadyAtRef.current = now + CPU_SPECIAL_COOLDOWN[difficulty];
      if (side === "player" && level > 0) setMatchStats((stats) => ({ ...stats, specials: stats.specials + 1, supers: stats.supers + (isSuper ? 1 : 0) }));
      if (isSuper) {
        superMeterRef.current = { ...superMeterRef.current, [side]: 0 };
        setSuperMeter(superMeterRef.current);
        setSuperFlash({ id: now, side, fighter });
        setSuperFx({ id: now, side, fighter, origin: side === "player" ? snapshot.playerX : snapshot.cpuX, target: side === "player" ? snapshot.cpuX : snapshot.playerX });
        later(() => setSuperFx((current) => current?.id === now ? null : current), 2000, true);
        superArmorUntilRef.current = { ...superArmorUntilRef.current, [side]: now + impactDelay + 120 };
        later(() => setSuperFlash((current) => current?.id === now ? null : current), 600, true);
        // Play the 8-frame super of the fighter and send its companion across the arena.
        if (SUPER_ANIM[fighter]) {
          const element = side === "player" ? playerFighterRef.current : cpuFighterRef.current;
          const originX = side === "player" ? snapshot.playerX : snapshot.cpuX;
          const targetX = side === "player" ? snapshot.cpuX : snapshot.playerX;
          const step = actionDuration / 8;
          const base: SuperAnim = { id: now, fighter, frame: 1, companion: 0, companionX: originX, origin: originX, target: targetX, laneTop: element?.offsetTop ?? 0, laneHeight: element?.offsetHeight ?? 0 };
          setSuperAnim((current) => ({ ...current, [side]: base }));
          const update = (patch: Partial<SuperAnim>) => setSuperAnim((current) => current[side]?.id === now ? { ...current, [side]: { ...current[side]!, ...patch } } : current);
          for (let index = 1; index < 8; index += 1) later(() => update({ frame: index + 1 }), Math.round(index * step));
          // Companion: appears on the launch frame, travels for 3 frames, then plays its impact at the rival.
          for (let index = 0; index < 8; index += 1) {
            later(() => {
              const current = gameRef.current;
              const liveTarget = side === "player" ? current.cpuX : current.playerX;
              const progress = Math.min(1, index / 3);
              update({ companion: index + 1, companionX: originX + (liveTarget - originX) * progress });
            }, Math.round((2 + index * 0.9) * step));
          }
          later(() => setSuperAnim((current) => current[side]?.id === now ? { ...current, [side]: null } : current), Math.round((2 + 8 * 0.9) * step) + 60);
        }
        if (soundOn) getAudio().superRiser();
        haptic([20, 30, 20, 30, 60]);
      }

      setGame((current) => {
        if (current.phase !== "fight") return current;
        const next = { ...current };
        const attackerAction: Action = level > 0 ? "special" : normalMove;

        if (side === "player") {
          next.playerAction = attackerAction;
          next.playerMove = specialMove;
          next.playerCast = specialMove ? { origin: snapshot.playerX, target: shieldPath?.end ?? equipmentTarget ?? snapshot.cpuX, airborne, superAttack: isSuper } : undefined;
          next.playerAttackDirection = attackDirection;
          next.playerAttackVariant = attackVariant;
          next.playerPosePhase = 0;
          next.playerEnergy = 100;
          if (!airborne && level === 0 && distance <= specialRange + 5) {
            const lunge = normalMove === "kick" ? 2.2 : 1.35;
            const proposedX = current.playerX + Math.sign(current.cpuX - current.playerX) * lunge;
            next.playerX = Math.max(fighterMinX, Math.min(fighterMaxX, clampFighterStep(current.playerX, current.cpuX, proposedX, minimumCombatGap)));
          }
        } else {
          next.cpuAction = attackerAction;
          next.cpuMove = specialMove;
          next.cpuCast = specialMove ? { origin: snapshot.cpuX, target: shieldPath?.end ?? equipmentTarget ?? snapshot.playerX, airborne, superAttack: isSuper } : undefined;
          next.cpuAttackDirection = attackDirection;
          next.cpuAttackVariant = attackVariant;
          next.cpuPosePhase = 0;
          next.cpuEnergy = 100;
          if (!airborne && level === 0 && distance <= specialRange + 5) {
            const lunge = normalMove === "kick" ? 2.2 : 1.35;
            const proposedX = current.cpuX + Math.sign(current.playerX - current.cpuX) * lunge;
            next.cpuX = Math.max(fighterMinX, Math.min(fighterMaxX, clampFighterStep(current.cpuX, current.playerX, proposedX, minimumCombatGap)));
          }
        }
        return next;
      });

      // Render the preparation, the active strike and the recovery as actual
      // game state rather than hoping a CSS atlas changes at the right time.
      // This keeps the late-roster poses in sync on Safari/Android too.
      const expectedAction: Action = level > 0 ? "special" : normalMove;
      let canLink = false;
      const setPosePhase = (posePhase: FighterPosePhase) => {
        setGame((current) => {
          if (current.phase !== "fight") return current;
          const liveAction = side === "player" ? current.playerAction : current.cpuAction;
          if (attackTokenRef.current[side] !== attackToken || liveAction !== expectedAction) return current;
          return side === "player"
            ? { ...current, playerPosePhase: posePhase }
            : { ...current, cpuPosePhase: posePhase };
        });
      };
      later(() => setPosePhase(1), Math.max(65, Math.round(actionDuration * 0.14)));
      later(() => setPosePhase(2), level === 0 || equipment || shieldPath ? impactDelay : Math.max(145, Math.round(actionDuration * 0.34)));
      const followThrough = Math.max(245, Math.round(actionDuration * .58), equipment ? impactDelay + 90 : 0);
      later(() => setPosePhase(3), followThrough);
      later(() => setPosePhase(4), Math.max(330, Math.round(actionDuration * 0.82)));

      let lastShieldGap: number | undefined;
      let shieldResolved = false;
      const resolveImpact = (flightProgress = 1) => {
          if (shieldResolved) return;
          const impactSnapshot = gameRef.current;
          if (impactSnapshot.phase !== "fight") return;
          const liveAttackerAction = side === "player" ? impactSnapshot.playerAction : impactSnapshot.cpuAction;
          // Do not allow a move interrupted by a hit, landing or another move
          // to land afterwards as a ghost hit.
          if (attackTokenRef.current[side] !== attackToken || liveAttackerAction !== expectedAction) return;
          const liveDistance = Math.abs(impactSnapshot.playerX - impactSnapshot.cpuX);
          const liveTargetAction = side === "player" ? impactSnapshot.cpuAction : impactSnapshot.playerAction;
          const targetSide: Side = side === "player" ? "cpu" : "player";
          const attackerX = side === "player" ? impactSnapshot.playerX : impactSnapshot.cpuX;
          const targetX = side === "player" ? impactSnapshot.cpuX : impactSnapshot.playerX;
          const targetIsInFront = attackFacesTarget(attackDirection, attackerX, targetX);
          let shieldContact = false;
          if (shieldPath) {
            const shieldX = shieldPath.hand + (shieldPath.end - shieldPath.hand) * flightProgress;
            const gap = targetX - shieldX;
            shieldContact = shieldCrossedTarget(lastShieldGap ?? gap, gap);
            lastShieldGap = gap;
            if (!shieldContact && flightProgress < 1) return;
            shieldResolved = true;
          }
          const spookyMove = !isSuper && (specialMove === "dog" || specialMove === "howl") ? specialMove : null;
          const spookyHit = spookyMove && spookyContact(
            side === "player" ? snapshot.playerX : snapshot.cpuX,
            side === "player" ? snapshot.cpuX : snapshot.playerX,
            targetX, attackDirection, spookyMove,
          );
          const targetAirborne = targetSide === "cpu" ? impactSnapshot.cpuAirborne : impactSnapshot.playerAirborne;
          const jumpedOver = equipmentJumpedOver(specialMove, airborne, targetAirborne);
          const contact = combatContact({
            inFront: !jumpedOver && !DOWNED_ACTIONS.has(liveTargetAction) && (shieldPath ? shieldContact : spookyMove ? Boolean(spookyHit) : targetIsInFront),
            distance: spookyMove || shieldPath ? 0 : equipmentTarget !== null ? Math.abs(targetX - equipmentTarget) : weaponEnd === null ? liveDistance : Math.abs(targetX - castOrigin),
            range: equipmentTarget !== null ? (specialMove === "bottleThrow" ? 3.5 : 6) : weaponEnd === null ? specialRange : Math.abs(weaponEnd - castOrigin),
            evading: Date.now() < evadeUntilRef.current[targetSide],
            crouching: liveTargetAction === "crouch",
            normalPunch: level === 0 && normalMove === "punch" && !isLowAttack,
          });
          if (Date.now() < superArmorUntilRef.current[targetSide]) {
            comboCountRef.current[side] = 0;
            setCombo((current) => ({ ...current, [side]: 0 }));
            showFightCall("¡SUPER ARMADURA!", targetSide);
            sfx("block");
            return;
          }
          if (contact === "evaded") {
            comboCountRef.current[side] = 0;
            setCombo((current) => ({ ...current, [side]: 0 }));
            showFightCall("¡ESQUIVA!", targetSide);
            haptic([10, 16, 10]);
            beep(540, 0.08, "triangle");
            return;
          }
          if (contact === "miss") {
            comboCountRef.current[side] = 0;
            setCombo((current) => ({ ...current, [side]: 0 }));
            return;
          }
          const targetGuarded = side === "player" ? gameRef.current.cpuAction === "block" : gameRef.current.playerAction === "block";
          const targetImmune = Date.now() < immuneUntilRef.current[targetSide];
          const perfectGuard = targetGuarded && Date.now() - guardStartedRef.current[targetSide] <= 240;
          const counterHit = liveTargetAction === "punch" || liveTargetAction === "kick" || liveTargetAction === "special" || liveTargetAction === "dash";
          const appliedDamage = damage + (counterHit && !targetGuarded ? 2 : 0);
          // Heavy fighters keep attacking through normal hits (supers still break the armor).
          const armored = !isSuper && !targetGuarded && !targetImmune && (
            (targetPassive === "heavyArmor" && (liveTargetAction === "kick" || liveTargetAction === "special"))
            || (targetPassive === "berserkArmor" && liveTargetAction === "kick"));
          setGame((current) => {
            if (current.phase !== "fight") return current;
            const next = { ...current };

            if (side === "player") {
              const guarded = current.cpuAction === "block";
              const away = current.cpuX >= current.playerX ? 1 : -1;
              next.cpuHealth = trainingMode ? 100 : targetImmune || perfectGuard ? current.cpuHealth : Math.max(0, current.cpuHealth - (guarded ? Math.ceil(appliedDamage / (isSuper ? 2 : 3)) : appliedDamage));
              next.cpuEnergy = Math.min(100, current.cpuEnergy + 17);
              next.cpuAction = armored ? current.cpuAction : targetImmune || guarded ? "block" : isKnockdownAttack ? "launched" : "hit";
              next.cpuX = targetImmune || armored ? current.cpuX : Math.max(fighterMinX, Math.min(fighterMaxX, current.cpuX + away * (guarded ? 0.8 : knockback)));
            } else {
              const guarded = current.playerAction === "block";
              const away = current.playerX >= current.cpuX ? 1 : -1;
              next.playerHealth = targetImmune || perfectGuard ? current.playerHealth : Math.max(0, current.playerHealth - (guarded ? Math.ceil(appliedDamage / (isSuper ? 2 : 3)) : appliedDamage));
              next.playerEnergy = Math.min(100, current.playerEnergy + 18);
              next.playerAction = armored ? current.playerAction : targetImmune || guarded ? "block" : isKnockdownAttack ? "launched" : "hit";
              next.playerX = targetImmune || armored ? current.playerX : Math.max(fighterMinX, Math.min(fighterMaxX, current.playerX + away * (guarded ? 0.8 : knockback)));
            }

            next.lastContact = impactOnTarget(current, targetSide, targetGuarded || targetImmune, isLowAttack);
            next.impact += 1;
            next.impactLevel = targetGuarded || targetImmune ? 1 : level === 2 || comboFinisher ? 3 : level === 1 || normalMove === "kick" ? 2 : 1;
            if (next.playerHealth <= 0) {
              next.phase = "ko";
              next.winner = "cpu";
              next.playerAction = "launched";
            } else if (next.cpuHealth <= 0) {
              next.phase = "ko";
              next.winner = "player";
              next.cpuAction = "launched";
            }
            return next;
          });
          const dealtDamage = targetImmune || perfectGuard ? 0 : targetGuarded ? Math.ceil(appliedDamage / (isSuper ? 2 : 3)) : appliedDamage;
          applyPassiveOnHit({ attacker: side, target: targetSide, passive, targetPassive, level, isSuper, guarded: targetGuarded, perfectGuard, immune: targetImmune, armored, onBeat: onBeatHit, dealt: dealtDamage });
          if (!targetImmune) {
            if (perfectGuard) addMeter(targetSide, SUPER_GAIN.perfect);
            else if (targetGuarded) { addMeter(targetSide, SUPER_GAIN.guarded); addMeter(side, SUPER_GAIN.guarded); }
            else {
              if (!isSuper) addMeter(side, level > 0 ? SUPER_GAIN.dealtSpecial : SUPER_GAIN.dealt);
              addMeter(targetSide, SUPER_GAIN.taken);
            }
          }
          if (dealtDamage > 0) {
            popDamage({ side: targetSide, x: targetX, amount: dealtDamage, kind: targetGuarded ? "guard" : isSuper ? "super" : counterHit ? "counter" : level > 0 ? "special" : "normal" });
            if (side === "player") setMatchStats((stats) => ({ ...stats, hits: stats.hits + (targetGuarded ? 0 : 1), damage: stats.damage + dealtDamage }));
          }
          if (perfectGuard && targetSide === "player") setMatchStats((stats) => ({ ...stats, perfectGuards: stats.perfectGuards + 1 }));
          if (perfectGuard) {
            comboCountRef.current[side] = 0;
            setCombo((current) => ({ ...current, [side]: 0 }));
            showFightCall("¡BLOQUEO PERFECTO!", targetSide);
            haptic([16, 22, 16]);
            sfx("perfect");
            return;
          }
          if (targetImmune) {
            haptic([12, 18, 12]);
            beep(480, 0.13, "sine");
            later(() => setGame((current) => {
              if (current.phase !== "fight") return current;
              if (targetSide === "player" && current.playerAction === "block") return { ...current, playerAction: current.playerAirborne ? "jump" : "idle" };
              if (targetSide === "cpu" && current.cpuAction === "block") return { ...current, cpuAction: current.cpuAirborne ? "jump" : "idle" };
              return current;
            }), 280);
            return;
          }
          if (!targetGuarded) {
            registerCombo(side);
            canLink = level === 0 && !airborne && !armored && !isKnockdownAttack;
          }
          else {
            comboCountRef.current[side] = 0;
            setCombo((current) => ({ ...current, [side]: 0 }));
          }
          if (isSuper && !targetGuarded) {
            showFightCall(superMove.bonusCall, side);
            applySuperBonus(side, targetSide, fighter, dealtDamage);
          }
          else if (isLowAttack && normalMove === "kick" && !targetGuarded) showFightCall("¡BARRIDA!", side);
          else if (comboFinisher && !targetGuarded) showFightCall("¡REMATE DE COMBO!", side);
          else if (counterHit && !targetGuarded) showFightCall("¡CONTRAATAQUE!", side);
          haptic(level > 0 ? [24, 35, 38] : normalMove === "kick" ? 28 : 16);
          sfx(targetGuarded ? "block" : isSuper ? "super" : level > 0 ? "special" : normalMove);
          if (!targetGuarded && !targetImmune) {
            document.documentElement.classList.add("arcade-hit-stop");
            window.setTimeout(() => document.documentElement.classList.remove("arcade-hit-stop"), isSuper ? 190 : level > 0 || comboFinisher ? 82 : normalMove === "kick" ? 66 : 48);
          }
          if (isKnockdownAttack && !targetGuarded && !targetImmune) {
            later(() => setGame((current) => {
              if (current.phase !== "fight") return current;
              return targetSide === "player" && current.playerAction === "launched"
                ? { ...current, playerAction: "knockdown", playerAirborne: false }
                : targetSide === "cpu" && current.cpuAction === "launched"
                  ? { ...current, cpuAction: "knockdown", cpuAirborne: false }
                  : current;
            }), 520);
            later(() => setGame((current) => {
              if (current.phase !== "fight") return current;
              return targetSide === "player" && current.playerAction === "knockdown"
                ? { ...current, playerAction: "getup" }
                : targetSide === "cpu" && current.cpuAction === "knockdown"
                  ? { ...current, cpuAction: "getup" }
                  : current;
            }), 1120);
            later(() => setGame((current) => {
              if (current.phase !== "fight") return current;
              return targetSide === "player" && current.playerAction === "getup"
                ? { ...current, playerAction: "idle" }
                : targetSide === "cpu" && current.cpuAction === "getup"
                  ? { ...current, cpuAction: "idle" }
                  : current;
            }), 1570);
          } else if (!targetGuarded && !armored) {
            const recovery = ++hitRecoveryRef.current[targetSide];
            const stunMs = level > 0 ? 450 : normalMove === "kick" ? 410 : 350;
            later(() => {
              if (hitRecoveryRef.current[targetSide] !== recovery) return;
              const actionKey = targetSide === "player" ? "playerAction" : "cpuAction";
              const airborneKey = targetSide === "player" ? "playerAirborne" : "cpuAirborne";
              setGame((current) => current.phase === "fight" && current[actionKey] === "hit"
                ? { ...current, [actionKey]: current[airborneKey] ? "jump" : "idle" } : current);
            }, stunMs);
          }
      };
      if (shieldPath) {
        // Only the outward flight deals damage. Each sample shares the linear
        // trip from release (14%) to full extension (38%) with the artwork.
        const release = Math.round(actionDuration * .14);
        const travel = impactDelay - release;
        const samples = Math.ceil(travel / 24);
        for (let step = 0; step < samples; step++) {
          const progress = step / samples;
          later(() => resolveImpact(progress), release + Math.round(travel * progress));
        }
      }
      later(() => resolveImpact(), impactDelay);

      let finished = false;
      const finishAttack = () => {
        if (finished || attackTokenRef.current[side] !== attackToken) return;
        finished = true;
        setLowAttack((current) => current[side] ? { ...current, [side]: false } : current);
        const live = gameRef.current;
        const currentAction = side === "player" ? live.playerAction : live.cpuAction;
        if (currentAction !== expectedAction) {
          queuedAttackRef.current[side] = null;
          setGame((current) => side === "player"
            ? { ...current, playerMove: null, playerAttackVariant: 0, playerPosePhase: 0 }
            : { ...current, cpuMove: null, cpuAttackVariant: 0, cpuPosePhase: 0 });
          return;
        }
        const stance = recoveredStance(side, side === "player" ? live.playerAirborne : live.cpuAirborne);
        setGame((current) => {
          if (side === "player") {
            const playerAction = current.playerAction === "punch" || current.playerAction === "kick" || current.playerAction === "special"
              ? stance
              : current.playerAction;
            return { ...current, playerAction, playerMove: null, playerAttackVariant: 0, playerPosePhase: 0 };
          }
          const cpuAction = current.cpuAction === "punch" || current.cpuAction === "kick" || current.cpuAction === "special"
            ? stance
            : current.cpuAction;
          return { ...current, cpuAction, cpuMove: null, cpuAttackVariant: 0, cpuPosePhase: 0 };
        });
        const queued = queuedAttackRef.current[side];
        if (queued) queued.ready = true;
      };
      later(finishAttack, actionDuration);
      if (level === 0 && !airborne && !isKnockdownAttack) {
        // Only a clean, grounded hit can link into the other normal attack.
        // Keep the startup, contact and recoil poses before accepting the link.
        later(() => {
          const queued = queuedAttackRef.current[side];
          const live = gameRef.current;
          const action = side === "player" ? live.playerAction : live.cpuAction;
          if (!canLink || attackTokenRef.current[side] !== attackToken || action !== expectedAction
            || live.phase !== "fight" || guardHeldRef.current[side] || queued?.level !== 0 || queued.normalMove === normalMove) return;
          cooldownRef.current[side] = Date.now();
          finishAttack();
        }, Math.round(actionDuration * .79));
      }
    },
    [addMeter, applyPassiveOnHit, applySuperBonus, battleMode, beep, difficulty, fighterMaxX, fighterMinX, getAudio, haptic, later, minimumCombatGap, opponent, popDamage, progress.crowns, recoveredStance, registerCombo, selected, sfx, showFightCall, soundOn, swing, trainingMode],
  );

  const throwRival = useCallback((side: Side) => {
    const snap = gameRef.current;
    if (snap.phase !== "fight" || pausedRef.current) return;
    const now = Date.now();
    if (cooldownRef.current[side] > now) return;
    const target: Side = side === "player" ? "cpu" : "player";
    const ownX = side === "player" ? snap.playerX : snap.cpuX;
    const rivalX = side === "player" ? snap.cpuX : snap.playerX;
    const targetAction = side === "player" ? snap.cpuAction : snap.playerAction;
    const targetAirborne = side === "player" ? snap.cpuAirborne : snap.playerAirborne;
    if (DOWNED_ACTIONS.has(targetAction)) return;
    const close = Math.abs(rivalX - ownX) <= minimumCombatGap + 7;
    const escaped = targetAirborne || now < Math.max(evadeUntilRef.current[target], immuneUntilRef.current[target], superArmorUntilRef.current[target]);
    const recovery = close && !escaped ? 520 : 420;
    cooldownRef.current[side] = now + recovery;
    queuedAttackRef.current[side] = null;
    const attackToken = ++attackTokenRef.current[side];
    const direction = directionToOpponent(ownX, rivalX);
    setGame((current) => side === "player"
      ? { ...current, playerAction: "punch", playerAttackVariant: 2, playerPosePhase: 2, playerAttackDirection: direction, playerMove: null }
      : { ...current, cpuAction: "punch", cpuAttackVariant: 2, cpuPosePhase: 2, cpuAttackDirection: direction, cpuMove: null });
    swing("heavy");
    later(() => {
      if (attackTokenRef.current[side] !== attackToken) return;
      const live = gameRef.current;
      if (live.phase !== "fight" || (side === "player" ? live.playerAction : live.cpuAction) !== "punch") {
        queuedAttackRef.current[side] = null;
        return;
      }
      const queued = queuedAttackRef.current[side];
      if (queued) queued.ready = true;
      const stance = recoveredStance(side, false);
      setGame((current) => {
        if (current.phase !== "fight" || (side === "player" ? current.playerAction : current.cpuAction) !== "punch") return current;
        return side === "player"
          ? { ...current, playerAction: stance, playerAttackVariant: 0, playerPosePhase: 0 }
          : { ...current, cpuAction: stance, cpuAttackVariant: 0, cpuPosePhase: 0 };
      });
    }, recovery);
    if (!close || escaped) return;
    const fighter = side === "player" ? selected : opponent;
    const targetFighter = side === "player" ? opponent : selected;
    const cpuScale = side === "cpu" && battleMode === "cpu" ? CPU_DAMAGE_SCALE[difficulty] : 1;
    const damage = Math.max(1, Math.round(12 * powerMultiplier(fighter) * defenseMultiplier(targetFighter) * balanceFactor(fighter, "power") / balanceFactor(targetFighter, "defense") * cpuScale));
    later(() => {
      const live = gameRef.current;
      const ownAction = side === "player" ? live.playerAction : live.cpuAction;
      const liveTargetAction = side === "player" ? live.cpuAction : live.playerAction;
      const inAir = side === "player" ? live.cpuAirborne : live.playerAirborne;
      const attackerX = side === "player" ? live.playerX : live.cpuX;
      const targetX = side === "player" ? live.cpuX : live.playerX;
      const now = Date.now();
      if (live.phase !== "fight" || attackTokenRef.current[side] !== attackToken || ownAction !== "punch"
        || inAir || DOWNED_ACTIONS.has(liveTargetAction) || !attackFacesTarget(direction, attackerX, targetX)
        || Math.abs(attackerX - targetX) > minimumCombatGap + 7
        || now < Math.max(evadeUntilRef.current[target], immuneUntilRef.current[target], superArmorUntilRef.current[target])) return;
      setGame((current) => {
        if (current.phase !== "fight") return current;
        const next = { ...current, impact: current.impact + 1, impactLevel: 3 as const, lastContact: impactOnTarget(current, target) };
        const bounds = fighterBoundsRef.current;
        if (target === "cpu") {
          next.cpuHealth = trainingMode ? 100 : Math.max(0, current.cpuHealth - damage);
          next.cpuAction = "launched";
          next.cpuX = Math.max(bounds.min, Math.min(bounds.max, current.cpuX + Math.sign(current.cpuX - current.playerX || 1) * 10));
        } else {
          next.playerHealth = Math.max(0, current.playerHealth - damage);
          next.playerAction = "launched";
          next.playerX = Math.max(bounds.min, Math.min(bounds.max, current.playerX + Math.sign(current.playerX - current.cpuX || 1) * 10));
        }
        if (next.playerHealth <= 0) { next.phase = "ko"; next.winner = "cpu"; }
        else if (next.cpuHealth <= 0) { next.phase = "ko"; next.winner = "player"; }
        return next;
      });
      popDamage({ side: target, x: rivalX, amount: damage, kind: "counter" });
      showFightCall("¡AGARRE!", side);
      sfx("kick");
      haptic([30, 30, 50]);
      addMeter(side, 10);
      addMeter(target, 8);
      if (side === "player") setMatchStats((stats) => ({ ...stats, hits: stats.hits + 1, damage: stats.damage + damage }));
      const actionKey = target === "player" ? "playerAction" : "cpuAction";
      later(() => setGame((current) => current.phase === "fight" && current[actionKey] === "launched" ? { ...current, [actionKey]: "knockdown" } : current), 520);
      later(() => setGame((current) => current.phase === "fight" && current[actionKey] === "knockdown" ? { ...current, [actionKey]: "getup" } : current), 1120);
      later(() => setGame((current) => current.phase === "fight" && current[actionKey] === "getup" ? { ...current, [actionKey]: "idle" } : current), 1570);
    }, 180);
  }, [addMeter, battleMode, difficulty, haptic, later, minimumCombatGap, opponent, popDamage, recoveredStance, selected, sfx, showFightCall, swing, trainingMode]);

  useEffect(() => { throwRef.current = throwRival; }, [throwRival]);

  useEffect(() => {
    performAttackRef.current = performAttack;
  }, [performAttack]);

  useEffect(() => {
    for (const side of ["player", "cpu"] as const) {
      const inAir = side === "player" ? game.playerAirborne : game.cpuAirborne;
      const input = takeoffInputRef.current[side];
      if (inAir && input) {
        takeoffInputRef.current[side] = null;
        performAttackRef.current(side, input.level, input.normalMove);
      }
    }
  }, [game.playerAirborne, game.cpuAirborne]);

  // Consume only after the recovery pose has committed. A later guard press
  // clears the queued strike before either player can start it.
  useEffect(() => {
    for (const side of ["player", "cpu"] as const) {
      const queued = queuedAttackRef.current[side];
      if (!queued?.ready) continue;
      queuedAttackRef.current[side] = null;
      const action = side === "player" ? game.playerAction : game.cpuAction;
      if (game.phase === "fight" && !guardHeldRef.current[side] && ["idle", "walk", "jump", "crouch"].includes(action)) {
        performAttackRef.current(side, queued.level, queued.normalMove);
      }
    }
  }, [game.phase, game.playerAction, game.cpuAction]);

  const jump = useCallback((side: Side) => {
    const snapshot = gameRef.current;
    if (snapshot.phase !== "fight" || pausedRef.current || jumpLockRef.current[side]) return;
    const ownAction = side === "player" ? snapshot.playerAction : snapshot.cpuAction;
    if (ownAction !== "idle" && ownAction !== "walk" && ownAction !== "crouch") return;
    takeoffInputRef.current[side] = null;
    jumpLockRef.current[side] = true;
    const ownX = side === "player" ? snapshot.playerX : snapshot.cpuX;
    const rivalX = side === "player" ? snapshot.cpuX : snapshot.playerX;
    const forward = rivalX >= ownX ? 1 : -1;
    const automated = side === "cpu" && battleMode === "cpu";
    const direction = automated ? forward : heldDirection(keysRef.current, side, battleMode);
    const reach = automated ? 10.5 : 15.5;
    const freeSpace = Math.max(0, Math.abs(rivalX - ownX) - minimumCombatGap);
    const jumpTravel = direction * (direction === forward ? Math.min(reach, freeSpace) : reach);
    movementVelocityRef.current[side] = 0;
    movementHeldRef.current[side] = 0;

    setGame((current) => side === "player"
      ? { ...current, playerAction: "crouch", playerAirborne: false }
      : { ...current, cpuAction: "crouch", cpuAirborne: false });
    beep(112, 0.05, "triangle");

    later(() => {
      const live = gameRef.current;
      const actionKey = side === "player" ? "playerAction" : "cpuAction";
      const airborneKey = side === "player" ? "playerAirborne" : "cpuAirborne";
      const action = live[actionKey];
      if (live.phase !== "fight" || (action !== "crouch" && action !== "walk" && action !== "idle")) {
        takeoffInputRef.current[side] = null;
        jumpLockRef.current[side] = false;
        return;
      }
      setGame((current) => ({ ...current, [actionKey]: "jump", [airborneKey]: true }));
      beep(185, 0.07, "triangle");

      // Only a successful takeoff gets a flight and landing timer.
      later(() => {
        if (!gameRef.current[airborneKey]) return;
        const duration = 645;
        jumpTravelRef.current[side] = { velocity: jumpTravel / duration, remaining: duration };
        beep(285, 0.06, "triangle");
      }, 60);
      later(() => beep(98, 0.045, "square"), 695);
      later(() => {
        jumpLockRef.current[side] = false;
        delete jumpTravelRef.current[side];
        setGame((current) => ({
          ...current,
          [airborneKey]: false,
          [actionKey]: current[actionKey] === "jump" ? "crouch" : current[actionKey],
        }));
        later(() => {
          setGame((current) => current[actionKey] === "crouch" && !crouchHeldRef.current[side]
            ? { ...current, [actionKey]: "idle" }
            : current);
        }, 115);
      }, 820);
    }, 90);
  }, [battleMode, beep, later, minimumCombatGap]);

  const dash = useCallback((side: Side, direction: -1 | 1, evasive = false) => {
    const snapshot = gameRef.current;
    if (snapshot.phase !== "fight" || pausedRef.current) return;
    const ownAction = side === "player" ? snapshot.playerAction : snapshot.cpuAction;
    const airborne = side === "player" ? snapshot.playerAirborne : snapshot.cpuAirborne;
    const now = Date.now();
    if (airborne || dashCooldownRef.current[side] > now) return;
    if (!["idle", "walk", "crouch", "block"].includes(ownAction)) return;

    dashCooldownRef.current[side] = now + (evasive ? 840 : 520);
    evadeUntilRef.current[side] = evasive ? now + 310 : 0;
    movementVelocityRef.current[side] = 0;
    movementHeldRef.current[side] = 0;
    const ownX = side === "player" ? snapshot.playerX : snapshot.cpuX;
    const rivalX = side === "player" ? snapshot.cpuX : snapshot.playerX;
    const towardRival = Math.sign(rivalX - ownX) === direction;
    let targetX = Math.max(fighterMinX, Math.min(fighterMaxX, ownX + direction * (evasive ? 10.5 : towardRival ? 12.5 : 9.5)));
    if (towardRival) {
      const gap = Math.abs(rivalX - ownX);
      targetX = Math.max(fighterMinX, Math.min(fighterMaxX, ownX + direction * (evasive ? -10.5 : Math.min(12.5, Math.max(0, gap - minimumCombatGap)))));
    }

    setGame((current) => side === "player"
      ? { ...current, playerAction: evasive ? "dodge" : "dash", playerAttackDirection: directionToOpponent(current.playerX, current.cpuX) }
      : { ...current, cpuAction: evasive ? "dodge" : "dash", cpuAttackDirection: directionToOpponent(current.cpuX, current.playerX) });
    beep(evasive ? 470 : 155, evasive ? 0.055 : 0.045, "triangle");

    [55, 110, 165, 220].forEach((delay, index) => {
      later(() => setGame((current) => {
        if (current.phase !== "fight") return current;
        const action = side === "player" ? current.playerAction : current.cpuAction;
        if (action !== "dash" && action !== "dodge") return current;
        const currentX = side === "player" ? current.playerX : current.cpuX;
        const opponentX = side === "player" ? current.cpuX : current.playerX;
        const proposedX = currentX + (targetX - currentX) / (4 - index);
        const boundedX = Math.max(fighterMinX, Math.min(fighterMaxX, proposedX));
        const nextX = clampFighterStep(currentX, opponentX, boundedX, minimumCombatGap);
        if (evasive && Math.abs(nextX - opponentX) < 5.8) return current;
        return side === "player" ? { ...current, playerX: nextX } : { ...current, cpuX: nextX };
      }), delay);
    });

    later(() => setGame((current) => {
      if (side === "player" && (current.playerAction === "dash" || current.playerAction === "dodge")) return { ...current, playerAction: "idle" };
      if (side === "cpu" && (current.cpuAction === "dash" || current.cpuAction === "dodge")) return { ...current, cpuAction: "idle" };
      return current;
    }), evasive ? 430 : 330);
  }, [beep, fighterMaxX, fighterMinX, later, minimumCombatGap]);

  const directionalPress = useCallback((side: Side, direction: -1 | 1) => {
    if (gameRef.current.phase !== "fight" || pausedRef.current) return;
    const action = side === "player" ? gameRef.current.playerAction : gameRef.current.cpuAction;
    if (action === "block") {
      directionTapRef.current[side] = { direction: 0, at: 0 };
      dash(side, direction, true);
      return;
    }
    const now = Date.now();
    const previous = directionTapRef.current[side];
    if (previous.direction === direction && now - previous.at <= 280) {
      directionTapRef.current[side] = { direction: 0, at: 0 };
      dash(side, direction);
    } else {
      directionTapRef.current[side] = { direction, at: now };
    }
  }, [dash]);

  const setGuard = useCallback((guarding: boolean) => {
    if (gameRef.current.phase !== "fight") return;
    guardHeldRef.current.player = guarding;
    if (guarding) queuedAttackRef.current.player = null;
    if (guarding && cooldownRef.current.player > Date.now() + 200 && gameRef.current.playerAction === "idle") return;
    if (guarding) guardStartedRef.current.player = Date.now();
    setGame((current) => {
      if (!guarding) return current.playerAction === "block" ? { ...current, playerAction: current.playerAirborne ? "jump" : crouchHeldRef.current.player ? "crouch" : "idle" } : current;
      if (current.playerAction !== "idle" && current.playerAction !== "walk" && current.playerAction !== "crouch") return current;
      return { ...current, playerAction: "block" };
    });
  }, []);

  const setCrouch = useCallback((crouching: boolean) => {
    if (gameRef.current.phase !== "fight") return;
    crouchHeldRef.current.player = crouching;
    setGame((current) => {
      if (crouching) {
        if (current.playerAirborne || (current.playerAction !== "idle" && current.playerAction !== "walk")) return current;
        return { ...current, playerAction: "crouch" };
      }
      return current.playerAction === "crouch" ? { ...current, playerAction: "idle" } : current;
    });
  }, []);

  const setCpuGuard = useCallback((guarding: boolean) => {
    if (gameRef.current.phase !== "fight" || battleMode !== "local") return;
    guardHeldRef.current.cpu = guarding;
    if (guarding) queuedAttackRef.current.cpu = null;
    if (guarding && cooldownRef.current.cpu > Date.now() + 200 && gameRef.current.cpuAction === "idle") return;
    if (guarding) guardStartedRef.current.cpu = Date.now();
    setGame((current) => {
      if (!guarding) return current.cpuAction === "block" ? { ...current, cpuAction: current.cpuAirborne ? "jump" : crouchHeldRef.current.cpu ? "crouch" : "idle" } : current;
      if (current.cpuAction !== "idle" && current.cpuAction !== "walk" && current.cpuAction !== "crouch") return current;
      return { ...current, cpuAction: "block" };
    });
  }, [battleMode]);

  const setCpuCrouch = useCallback((crouching: boolean) => {
    if (gameRef.current.phase !== "fight" || battleMode !== "local") return;
    crouchHeldRef.current.cpu = crouching;
    setGame((current) => {
      if (crouching) {
        if (current.cpuAirborne || (current.cpuAction !== "idle" && current.cpuAction !== "walk")) return current;
        return { ...current, cpuAction: "crouch" };
      }
      return current.cpuAction === "crouch" ? { ...current, cpuAction: "idle" } : current;
    });
  }, [battleMode]);

  const releaseFightControls = useCallback(() => {
    keysRef.current.clear();
    queuedAttackRef.current = { player: null, cpu: null };
    takeoffInputRef.current = { player: null, cpu: null };
    Object.values(stickTrackingRef.current).forEach((stop) => stop());
    Object.values(guardTrackingRef.current).forEach((stop) => stop());
    stickTrackingRef.current = {};
    guardTrackingRef.current = {};
    joystickDirectionRef.current = { player: 0, cpu: 0 };
    joystickJumpLatchedRef.current = { player: false, cpu: false };
    joystickCrouchRef.current = { player: false, cpu: false };
    setJoystickVector({ player: { x: 0, y: 0 }, cpu: { x: 0, y: 0 } });
    movementVelocityRef.current = { player: 0, cpu: 0 };
    movementHeldRef.current = { player: 0, cpu: 0 };
    directionTapRef.current = { player: { direction: 0, at: 0 }, cpu: { direction: 0, at: 0 } };
    setGuard(false);
    setCrouch(false);
    setCpuGuard(false);
    setCpuCrouch(false);
  }, [setCpuCrouch, setCpuGuard, setCrouch, setGuard]);

  const pauseFight = useCallback(() => {
    resumeSequenceRef.current = null;
    setResumeCountdown(0);
    pausedRef.current = true;
    releaseFightControls();
    setPaused(true);
  }, [releaseFightControls]);

  useEffect(() => {
    const onHidden = () => {
      const phase = gameRef.current.phase;
      if (document.hidden && (phase === "fight" || phase === "intro")) pauseFight();
    };
    window.addEventListener("blur", releaseFightControls);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("blur", releaseFightControls);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [pauseFight, releaseFightControls]);

  const launchFightRound = useCallback((number: number) => {
    if (!fightReady) return;
    clearTransientTimers();
    crouchHeldRef.current = { player: false, cpu: false };
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    cooldownRef.current = { player: 0, cpu: 0 };
    jumpLockRef.current = { player: false, cpu: false };
    movementVelocityRef.current = { player: 0, cpu: 0 };
    movementHeldRef.current = { player: 0, cpu: 0 };
    cpuAiMovementDirectionRef.current = 0;
    cpuFirstAttackAfterRef.current = newFighterMatch ? Date.now() + 4000 : 0;
    directionTapRef.current = { player: { direction: 0, at: 0 }, cpu: { direction: 0, at: 0 } };
    dashCooldownRef.current = { player: 0, cpu: 0 };
    evadeUntilRef.current = { player: 0, cpu: 0 };
    jumpTravelRef.current = {};
    guardHeldRef.current = { player: false, cpu: false };
    queuedAttackRef.current = { player: null, cpu: null };
    takeoffInputRef.current = { player: null, cpu: null };
    attackTokenRef.current = { player: 0, cpu: 0 };
    comboCountRef.current = { player: 0, cpu: 0 };
    setCombo({ player: 0, cpu: 0 });
    passiveHitsRef.current = { player: 0, cpu: 0 };
    passiveSpecialsRef.current = { player: 0, cpu: 0 };
    (["player", "cpu"] as Side[]).forEach((side) => {
      if (FIGHTER_PROFILES[side === "player" ? selected : opponent].passive.id === "banner") {
        superMeterRef.current = { ...superMeterRef.current, [side]: Math.max(superMeterRef.current[side], 30) };
      }
    });
    setSuperMeter(superMeterRef.current);
    guardStartedRef.current = { player: 0, cpu: 0 };
    handledEndRef.current = false;
    setMovementGear({ player: "still", cpu: "still" });
    setFightCall(null);
    resumeSequenceRef.current = null;
    setResumeCountdown(0);
    setPaused(false);
    setPlayerWalkIntent("neutral");
    setCpuWalkIntent("neutral");
    setFightPickup(null);
    immuneUntilRef.current = { player: 0, cpu: 0 };
    setImmuneUntil({ player: 0, cpu: 0 });
    setImmuneClock(0);
    keysRef.current.clear();
    const startingGame = freshGame();
    const startingBounds = fighterBoundsRef.current;
    setGame({
      ...startingGame,
      phase: "intro",
      ...(newFighterMatch ? { playerX: startingBounds.min, cpuX: startingBounds.max } : {}),
    });
    // First round of a match opens with a VS screen.
    const vsDelay = number === 1 ? 2200 : 0;
    if (vsDelay) {
      setVsScreen({ id: Date.now() });
      setRoundCall("");
      jingle("perfect");
      later(() => setVsScreen(null), vsDelay - 120);
    }
    later(() => {
      setRoundCall(number === 3 ? "ROUND 3 · DESEMPATE" : `ROUND ${number}`);
      jingle("round");
    }, vsDelay);
    later(() => {
      setRoundCall("FIGHT!");
      jingle("fight");
    }, vsDelay + 650);
    introTimerRef.current = later(() => {
      setRoundCall("");
      setGame((current) => ({ ...current, phase: "fight" }));
    }, vsDelay + 1250);
  }, [clearTransientTimers, fightReady, jingle, later, newFighterMatch, opponent, selected]);

  const resetMatchMeters = useCallback(() => {
    superMeterRef.current = { player: 0, cpu: 0 };
    setSuperMeter(superMeterRef.current);
    superArmorUntilRef.current = { player: 0, cpu: 0 };
    cpuSpecialReadyAtRef.current = 0;
    setMatchStats(freshMatchStats());
    setDamagePops([]);
    setSuperFlash(null);
    setSuperFx(null);
    setSuperAnim({ player: null, cpu: null });
    setStunned({ player: false, cpu: false });
    setPassiveBadge({ player: null, cpu: null });
    setPassiveDog(null);
  }, []);

  useEffect(() => {
    if (game.phase !== "fight") return;
    const dogSides = (["player", "cpu"] as Side[]).filter((side) => FIGHTER_PROFILES[side === "player" ? selected : opponent].passive.id === "dogBite");
    if (!dogSides.length) return;
    const timer = window.setInterval(() => {
      const current = gameRef.current;
      if (current.phase !== "fight" || pausedRef.current) return;
      if (Math.abs(current.playerX - current.cpuX) > 26) return;
      dogSides.forEach((side) => {
        const target: Side = side === "player" ? "cpu" : "player";
        if (Date.now() < immuneUntilRef.current[target] || Date.now() < evadeUntilRef.current[target]) return;
        // Spooky runs in on his own and bites; the bite lands with his jaws.
        const id = Date.now() + Math.random();
        const origin = side === "player" ? current.playerX : current.cpuX;
        const rival = side === "player" ? current.cpuX : current.playerX;
        const direction = directionToOpponent(origin, rival);
        setPassiveDog({ side, id, origin, target: rival, direction });
        later(() => setPassiveDog((current) => current?.id === id ? null : current), 1200);
        const stop = spookyPath(origin, rival, direction, "dog").stop;
        later(() => {
          const live = gameRef.current;
          const rivalX = side === "player" ? live.cpuX : live.playerX;
          const rivalAction = side === "player" ? live.cpuAction : live.playerAction;
          if (live.phase !== "fight" || Math.abs(rivalX - stop) > 9 || rivalAction === "block" || Date.now() < immuneUntilRef.current[target] || Date.now() < evadeUntilRef.current[target]) return;
          const attacker = side === "player" ? selected : opponent;
          const defender = side === "player" ? opponent : selected;
          const dogDamage = Math.max(1, Math.round(4 * balanceFactor(attacker, "power") / balanceFactor(defender, "defense")));
          applyExtraHit(side, target, dogDamage, "normal");
        }, 528);
        showPassive(side, "🐕 ¡SPOOKY MUERDE!");
      });
    }, 6500);
    return () => window.clearInterval(timer);
  }, [applyExtraHit, game.phase, later, opponent, selected, showPassive]);

  const startRound = useCallback((modeOverride?: ActivityMode) => {
    // React passes its click event to an onClick callback. Only accept known
    // mode strings here so an event can never leak into telemetry or gameplay.
    const mode = modeOverride === "arcade" || modeOverride === "fight" || modeOverride === "tournament"
      ? modeOverride
      : arcadeRun ? "arcade" : campaignStep > 0 ? "tournament" : "fight";
    matchActivityRef.current = { mode, fighter: selected, reported: false };
    recordActivity("match_start", { mode, fighter: selected });
    setTrainingMode(false);
    resetMatchMeters();
    rankingCapturedRef.current = false;
    setPendingRanking(null);
    setRoundNumber(1);
    setRoundWins({ player: 0, cpu: 0 });
    launchFightRound(1);
  }, [arcadeRun, campaignStep, launchFightRound, recordActivity, resetMatchMeters, selected]);

  useEffect(() => {
    if (!onlineStartPending || !fightReady || battleMode !== "local") return;
    const frame = requestAnimationFrame(() => { setOnlineStartPending(false); startRound("fight"); });
    return () => cancelAnimationFrame(frame);
  }, [onlineStartPending, fightReady, battleMode, startRound]);

  const receiveOnlineInput = useCallback((action: OnlineInput, down: boolean) => {
    if (onlineRoleRef.current !== "host" || (down && pausedRef.current)) return;
    const phase = gameRef.current.phase;
    if (phase !== "fight") {
      const key = phase === "coop"
        ? ({ left: "ArrowLeft", right: "ArrowRight", jump: "ArrowUp", crouch: "ArrowDown", punch: "1", kick: "2", special1: "3", special2: "4" } as Record<string, string>)[action]
        : ({ left: "ArrowLeft", right: "ArrowRight", jump: "ArrowUp", crouch: "ArrowDown", punch: "j", kick: "h", special1: "k", special2: "l" } as Record<string, string>)[action];
      if (key) window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { key, bubbles: true }));
      return;
    }
    if (action === "left" || action === "right") {
      const key = action === "left" ? "touch-cpu-left" : "touch-cpu-right";
      if (down) { keysRef.current.add(key); directionalPress("cpu", action === "left" ? -1 : 1); }
      else keysRef.current.delete(key);
    } else if (action === "block") setCpuGuard(down);
    else if (action === "crouch") setCpuCrouch(down);
    else if (down && action === "jump") jump("cpu");
    else if (down && action === "punch") performAttack("cpu", 0, "punch");
    else if (down && action === "kick") performAttack("cpu", 0, "kick");
    else if (down && action === "special1") performAttack("cpu", 1);
    else if (down && action === "special2") performAttack("cpu", 2);
  }, [directionalPress, jump, performAttack, setCpuCrouch, setCpuGuard]);

  const disconnectOnline = useCallback(() => {
    keysRef.current.delete("touch-cpu-left"); keysRef.current.delete("touch-cpu-right");
    setCpuGuard(false); setCpuCrouch(false);
    if (onlineRoleRef.current === "host" && gameRef.current.phase === "fight") pauseFight();
  }, [pauseFight, setCpuGuard, setCpuCrouch]);

  const startTraining = useCallback(() => {
    recordActivity("mode_start", { mode: "training", fighter: selected });
    setTrainingMode(true);
    resetMatchMeters();
    setBattleMode("cpu");
    rankingCapturedRef.current = false;
    setPendingRanking(null);
    setRoundNumber(1);
    setRoundWins({ player: 0, cpu: 0 });
    setProgress((current) => {
      const next = { ...current, trainingSessions: (current.trainingSessions ?? 0) + 1 };
      window.localStorage.setItem("benifaio-progress", JSON.stringify(next));
      return next;
    });
    launchFightRound(1);
  }, [launchFightRound, recordActivity, resetMatchMeters, selected]);

  useEffect(() => {
    if (game.phase !== "fight" || fightPickup) return;
    const spawnTimer = window.setTimeout(() => {
      if (gameRef.current.phase !== "fight") return;
      const kind = Math.floor(Math.random() * ARCADE_PICKUPS.length) as ArcadePickupKind;
      setFightPickup({ kind, x: 38 + Math.random() * 24, expiresAt: Date.now() + 9000 });
      beep(610, 0.11, "sine");
    }, 6500 + Math.random() * 8000);
    return () => window.clearTimeout(spawnTimer);
  }, [beep, fightPickup, game.phase]);

  useEffect(() => {
    if (game.phase !== "fight" || !fightPickup) return;
    const pickup = fightPickup;
    const collisionTimer = window.setInterval(() => {
      const current = gameRef.current;
      if (current.phase !== "fight" || Date.now() >= pickup.expiresAt) {
        setFightPickup(null);
        return;
      }
      const playerDistance = Math.abs(current.playerX - pickup.x);
      const cpuDistance = Math.abs(current.cpuX - pickup.x);
      if (Math.min(playerDistance, cpuDistance) > 5.8) return;
      const collector: Side = playerDistance <= cpuDistance ? "player" : "cpu";
      const until = Date.now() + ARCADE_PICKUPS[pickup.kind].duration;
      immuneUntilRef.current = { ...immuneUntilRef.current, [collector]: until };
      setImmuneUntil(immuneUntilRef.current);
      setImmuneClock(Date.now());
      setFightPickup(null);
      haptic([35, 25, 70]);
      beep(720, 0.18, "sine");
    }, 55);
    return () => window.clearInterval(collisionTimer);
  }, [beep, fightPickup, game.phase, haptic]);

  useEffect(() => { arcadeRunRef.current = arcadeRun; }, [arcadeRun]);

  // ARCADE: a ladder of rivals with rising difficulty, continues and the fighter's ending.
  const startArcade = useCallback(() => {
    recordActivity("mode_start", { mode: "arcade", fighter: selected });
    const pool = FIGHTER_ORDER.filter((fighter) => fighter !== selected);
    for (let index = pool.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [pool[index], pool[swap]] = [pool[swap], pool[index]];
    }
    const rivals = pool.slice(0, ARCADE_LENGTH);
    setPendingRanking(null);
    setCampaignStep(0);
    setBattleMode("cpu");
    setLocalOpponent(rivals[0]);
    setDifficulty(arcadeDifficultyFor(0));
    setArcadeRun({ rivals, index: 0, score: 0, continues: 3, savedDifficulty: difficulty, status: "fighting", pendingStart: true, lastScore: 0 });
  }, [difficulty, recordActivity, selected]);

  const nextArcadeFight = useCallback(() => {
    setArcadeRun((run) => {
      if (!run) return run;
      const index = run.index + 1;
      setLocalOpponent(run.rivals[index]);
      setStageIndex((current) => (current + 3) % STAGES.length);
      setDifficulty(arcadeDifficultyFor(index));
      return { ...run, index, status: "fighting", pendingStart: true };
    });
  }, []);

  const continueArcade = useCallback(() => {
    setArcadeRun((run) => run && run.continues > 0 ? { ...run, continues: run.continues - 1, status: "fighting", pendingStart: true } : run);
  }, []);

  const startCampaign = useCallback(() => {
    rankingCapturedRef.current = false;
    if (!fightReady) return;
    recordActivity("mode_start", { mode: "tournament", fighter: selected });
    setPendingRanking(null);
    setBattleMode("cpu");
    setCampaignScore(0);
    setCampaignStep(1);
    setBossHealth(CAMPAIGN_BOSS_MAX_HEALTH);
    bossRewardedRef.current = false;
    bossAttackCooldownRef.current = 0;
    bossDodgeUntilRef.current = 0;
    setBossPhase(1);
    setBossAttack(0);
    setBossWarning(false);
    setBossDodging(false);
    setBossDodgeReady(true);
    setBossPlayerHit(false);
    setUltimateCharge(50);
    setFinalFlash(0);
    startRound("tournament");
  }, [fightReady, recordActivity, selected, startRound]);

  const startOrbMode = useCallback(() => {
    if (!fightersReady) return;
    recordActivity("mode_start", { mode: "orbs", fighter: selected });
    setPendingRanking(null);
    clearTransientTimers();
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    cooldownRef.current = { player: 0, cpu: 0 };
    setPlayerWalkIntent("neutral");
    setRoundCall("");
    setGame({ ...freshGame(), phase: "orbs" });
  }, [clearTransientTimers, fightersReady, recordActivity, selected]);

  const startPlatformMode = useCallback(() => {
    if (!fightersReady) return;
    recordActivity("mode_start", { mode: "central", fighter: selected });
    setPendingRanking(null);
    clearTransientTimers();
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    cooldownRef.current = { player: 0, cpu: 0 };
    setPlayerWalkIntent("neutral");
    setRoundCall("");
    setGame({ ...freshGame(), phase: "platform" });
  }, [clearTransientTimers, fightersReady, recordActivity, selected]);

  const startCoopMode = useCallback(() => {
    if (!fightersReady) return;
    recordActivity("mode_start", { mode: "coop", fighter: selected });
    setPendingRanking(null);
    clearTransientTimers();
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    cooldownRef.current = { player: 0, cpu: 0 };
    setPlayerWalkIntent("neutral");
    setRoundCall("");
    setCampaignStep(0);
    setCoopPlayerOne(selected);
    setCoopPlayerTwo(localOpponent);
    setCoopHumanPlayers(battleMode === "local" ? 2 : 1);
    setGame({ ...freshGame(), phase: "coop" });
  }, [clearTransientTimers, fightersReady, selected, localOpponent, battleMode, recordActivity]);

  const startPrisonSlugMode = useCallback(() => {
    if (!fightersReady) return;
    recordActivity("mode_start", { mode: "slug", fighter: selected });
    setPendingRanking(null);
    clearTransientTimers();
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    cooldownRef.current = { player: 0, cpu: 0 };
    keysRef.current.clear();
    setPlayerWalkIntent("neutral");
    setRoundCall("");
    setCampaignStep(0);
    setGame({ ...freshGame(), phase: "prison-slug" });
  }, [clearTransientTimers, fightersReady, recordActivity, selected]);

  useEffect(() => {
    if (!onlineLaunchMode || onlineLaunchMode === "fight" || !fightersReady) return;
    const mode = onlineLaunchMode;
    const frame = requestAnimationFrame(() => {
      setOnlineLaunchMode(null);
      if (mode === "coop") startCoopMode();
      else if (mode === "orbs") startOrbMode();
      else if (mode === "platform") startPlatformMode();
      else startPrisonSlugMode();
    });
    return () => cancelAnimationFrame(frame);
  }, [fightersReady, onlineLaunchMode, startCoopMode, startOrbMode, startPlatformMode, startPrisonSlugMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Text fields must never double as arcade controls. In particular, the
      // lobby editor needs normal typing for letters such as A, S, D, H or L.
      if (onlineRoleRef.current === "guest") return;
      const active = document.activeElement;
      const writing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement || active instanceof HTMLElement && Boolean(active.closest("[contenteditable=true]"));
      if (lobbyEditorOpen && !advancedEditorOpen && !editTarget && event.target instanceof HTMLElement && event.target.matches("[data-edit-group]:not(button)") && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        event.target.click();
        return;
      }
      if (lobbyEditorOpen || editorPinOpen || diagnosticsOpen || writing || event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
      if (gameRef.current.phase === "orbs" || gameRef.current.phase === "platform" || gameRef.current.phase === "coop" || gameRef.current.phase === "prison-slug") return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      const phase = gameRef.current.phase;
      const nativeControl = event.target instanceof HTMLElement && event.target.closest("button, a");
      if ((key === "enter" || key === " ") && nativeControl) return;
      if (phase === "select") {
        if (!event.repeat && !event.defaultPrevented && (key === "enter" || key === " ")) {
          event.preventDefault();
          startRound();
        }
        return;
      }
      if (phase !== "fight" && phase !== "intro" && phase !== "campaign-final") return;
      if (["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "a", "c", "d", "w", "s", "h", "j", "k", "l", "i", "o", "1", "2", "3", "4", "enter", "escape", "p"].includes(key)) {
        event.preventDefault();
      }
      if (phase === "campaign-final") {
        if (event.repeat) return;
        if (key === "escape") resetToSelectRef.current();
        else if (key === "s" || key === "c" || key === "arrowdown" || key === "w" || key === "arrowup") dodgeCampaignBossRef.current();
        else if (key === "h" || key === "j" || key === "k" || key === "l" || key === " ") hitCampaignBossRef.current(key === "k" || key === "l" || key === " ");
        return;
      }
      if (!event.repeat && (key === "p" || key === "escape")) {
        if (pausedRef.current) resumeGame();
        else pauseFight();
        return;
      }
      if (pausedRef.current) {
        if (!event.repeat && key === "enter") resumeGame();
        return;
      }
      if (phase !== "fight" || event.repeat) return;
      keysRef.current.add(key);
      if (key === "a") directionalPress("player", -1);
      if (key === "d") directionalPress("player", 1);
      if (key === "arrowleft") directionalPress(battleMode === "local" ? "cpu" : "player", -1);
      if (key === "arrowright") directionalPress(battleMode === "local" ? "cpu" : "player", 1);
      if (key === "j") performAttack("player", 0, "punch");
      if (key === "h") performAttack("player", 0, "kick");
      if (key === "k") performAttack("player", 1);
      if (key === "l") performAttack("player", 2);
      if (battleMode === "local") {
        if (key === "1") performAttack("cpu", 0, "punch");
        if (key === "2") performAttack("cpu", 0, "kick");
        if (key === "3") performAttack("cpu", 1);
        if (key === "4") performAttack("cpu", 2);
        if (key === "i" || key === "arrowup") jump("cpu");
        if (key === "o") setCpuGuard(true);
        if (key === "arrowdown") setCpuCrouch(true);
      }
      if (key === "w" || (battleMode === "cpu" && key === "arrowup")) jump("player");
      if (key === "s") setGuard(true);
      if (key === "c" || (battleMode === "cpu" && key === "arrowdown")) setCrouch(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (onlineRoleRef.current === "guest") return;
      const active = document.activeElement;
      const writing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement || active instanceof HTMLElement && Boolean(active.closest("[contenteditable=true]"));
      if (lobbyEditorOpen || editorPinOpen || diagnosticsOpen || writing || event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      keysRef.current.delete(key);
      if (key === "s") setGuard(false);
      if (key === "c" || (battleMode === "cpu" && key === "arrowdown")) setCrouch(false);
      if (key === "o") setCpuGuard(false);
      if (key === "arrowdown") setCpuCrouch(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [advancedEditorOpen, battleMode, diagnosticsOpen, directionalPress, editorPinOpen, editTarget, jump, lobbyEditorOpen, pauseFight, performAttack, resumeGame, setCpuCrouch, setCpuGuard, setCrouch, setGuard, startRound]);

  useEffect(() => {
    let frame = 0;
    let previousFrame = performance.now();
    let lastPlayerIntent: WalkIntent = "neutral";
    let lastCpuIntent: WalkIntent = "neutral";
    let lastPlayerGear: MovementGear = "still";
    let lastCpuGear: MovementGear = "still";
    // Advance each walk cycle by ground covered, so accelerating, braking and
    // backing away keep the same foot rhythm at different rendering rates.
    const gait = {
      player: { previousX: 0, phase: 0, walking: false },
      cpu: { previousX: 0, phase: 0, walking: false },
    };
    const paintWalk = (side: Side, element: HTMLDivElement | null, action: Action, x: number, rivalX: number) => {
      const stride = gait[side];
      const walking = action === "walk" || action === "dash";
      if (!walking && !stride.walking) return;
      const signedTravel = (x - stride.previousX) * (rivalX >= x ? 1 : -1);
      stride.phase = walking && stride.walking ? advanceWalkPhase(stride.phase, signedTravel) : 0;
      stride.previousX = x;
      stride.walking = walking;
      const index = Math.round(stride.phase) % 4;
      for (let i = 0; i < 4; i++) element?.classList.toggle(`walk-frame-${i}`, walking && i === index);
      element?.classList.toggle("stride-alt", walking && index % 2 === 1);
    };
    const updateMovement = (now: number) => {
      frame = window.requestAnimationFrame(updateMovement);
      const elapsed = now - previousFrame;
      previousFrame = now;
      const keys = keysRef.current;
      if (gameRef.current.phase !== "fight") {
        gait.player.walking = gait.cpu.walking = false;
        lastPlayerIntent = lastCpuIntent = "neutral";
        lastPlayerGear = lastCpuGear = "still";
        return;
      }
      if (pausedRef.current || document.hidden) return;
      const direction = heldDirection(keys, "player", battleMode);
      const snapshot = gameRef.current;
      const movingTowardRival = snapshot.cpuX > snapshot.playerX ? direction > 0 : direction < 0;

      const cpuDirection = battleMode === "cpu" ? cpuAiMovementDirectionRef.current : heldDirection(keys, "cpu", battleMode);
      const cpuMovingTowardRival = snapshot.playerX > snapshot.cpuX ? cpuDirection > 0 : cpuDirection < 0;


      const advance = (side: Side, input: number, airborne: boolean, retreating: boolean) => {
        const fighter = side === "player" ? selected : opponent;
        const stride = advanceCombatStride({
          velocity: movementVelocityRef.current[side],
          held: movementHeldRef.current[side],
          input,
          airborne,
          retreating,
          speed: input ? speedMultiplier(fighter) * balanceFactor(fighter, "speed") : 1,
          elapsed,
        });
        movementVelocityRef.current[side] = stride.velocity;
        movementHeldRef.current[side] = stride.held;
        return stride;
      };
      const playerMoveAllowed = snapshot.playerAirborne || snapshot.playerAction === "idle" || snapshot.playerAction === "walk";
      const cpuMoveAllowed = snapshot.cpuAirborne || snapshot.cpuAction === "idle" || snapshot.cpuAction === "walk";
      const playerStride = advance("player", playerMoveAllowed && !jumpLockRef.current.player ? direction : 0, snapshot.playerAirborne, Boolean(direction && !movingTowardRival));
      const cpuStride = advance("cpu", cpuMoveAllowed && !jumpLockRef.current.cpu ? cpuDirection : 0, snapshot.cpuAirborne, Boolean(cpuDirection && !cpuMovingTowardRival));
      const playerGear: MovementGear = Math.abs(playerStride.velocity) < 0.045 ? "still" : movementHeldRef.current.player > 9 ? "stride" : "start";
      const cpuGear: MovementGear = Math.abs(cpuStride.velocity) < 0.045 ? "still" : movementHeldRef.current.cpu > 9 ? "stride" : "start";
      if (playerGear !== lastPlayerGear || cpuGear !== lastCpuGear) {
        lastPlayerGear = playerGear;
        lastCpuGear = cpuGear;
        setMovementGear({ player: playerGear, cpu: cpuGear });
      }
      const playerIntent = direction ? (movingTowardRival ? "advance" : "retreat") : "neutral";
      const cpuIntent = cpuDirection ? (cpuMovingTowardRival ? "advance" : "retreat") : "neutral";
      if (playerIntent !== lastPlayerIntent) {
        lastPlayerIntent = playerIntent;
        setPlayerWalkIntent(playerIntent);
      }
      if (cpuIntent !== lastCpuIntent) {
        lastCpuIntent = cpuIntent;
        setCpuWalkIntent(cpuIntent);
      }
      let next = snapshot;
      const inputTime = Date.now();
      const heldStance = (side: Side, action: Action, airborne: boolean): Action => {
        if (airborne || jumpLockRef.current[side] || (action !== "idle" && action !== "walk" && action !== "crouch")) return action;
        if (guardHeldRef.current[side] && cooldownRef.current[side] <= inputTime + 200) {
          guardStartedRef.current[side] = inputTime;
          return "block";
        }
        return crouchHeldRef.current[side] ? "crouch" : action;
      };
      const playerStance = heldStance("player", snapshot.playerAction, snapshot.playerAirborne);
      let cpuStance = snapshot.cpuAction;
      if (trainingMode && !snapshot.cpuAirborne && ["idle", "block", "crouch", "walk"].includes(cpuStance)) {
        // The dummy returns to the chosen stance after hitstun or a knockdown.
        cpuStance = practiceStance;
      } else if (battleMode === "local") {
        cpuStance = heldStance("cpu", cpuStance, snapshot.cpuAirborne);
      }
      if (playerStance !== snapshot.playerAction || cpuStance !== snapshot.cpuAction) {
        next = { ...next, playerAction: playerStance, cpuAction: cpuStance };
      }
      const jumpStep = (side: Side, airborne: boolean) => {
        const travel = jumpTravelRef.current[side];
        if (!airborne || !travel) return 0;
        const duration = Math.min(travel.remaining, Math.max(elapsed, 0), 50);
        travel.remaining -= duration;
        if (travel.remaining <= 0) delete jumpTravelRef.current[side];
        return travel.velocity * duration;
      };
      const playerStep = playerStride.distance + jumpStep("player", snapshot.playerAirborne);
      const cpuStep = cpuStride.distance + jumpStep("cpu", snapshot.cpuAirborne);
        if (playerStep && playerMoveAllowed && next.playerAction !== "block" && next.playerAction !== "crouch") {
          const limitLeft = fighterMinX;
          const limitRight = fighterMaxX;
          const proposedX = Math.max(limitLeft, Math.min(limitRight, next.playerX + playerStep));
          const nextX = clampFighterStep(next.playerX, next.cpuX, proposedX, minimumCombatGap);
          if (Math.abs(nextX - next.playerX) > 0.0001) {
            next = { ...next, playerX: nextX, playerAction: next.playerAirborne ? next.playerAction : "walk" };
          } else {
            movementVelocityRef.current.player = 0;
            movementHeldRef.current.player = 0;
            if (next.playerAction === "walk") next = { ...next, playerAction: "idle" };
          }
        } else if (!direction && next.playerAction === "walk") {
          next = { ...next, playerAction: "idle" };
        }
        if (cpuStep && cpuMoveAllowed && next.cpuAction !== "block" && next.cpuAction !== "crouch") {
          const proposedX = Math.max(fighterMinX, Math.min(fighterMaxX, next.cpuX + cpuStep));
          const cpuX = clampFighterStep(next.cpuX, next.playerX, proposedX, minimumCombatGap);
          if (Math.abs(cpuX - next.cpuX) > 0.0001) {
            next = { ...next, cpuX, cpuAction: next.cpuAirborne ? next.cpuAction : "walk" };
          } else {
            movementVelocityRef.current.cpu = 0;
            movementHeldRef.current.cpu = 0;
            if (next.cpuAction === "walk") next = { ...next, cpuAction: "idle" };
          }
        } else if (!cpuDirection && next.cpuAction === "walk") {
          next = { ...next, cpuAction: "idle" };
        }
      paintWalk("player", playerFighterRef.current, next.playerAction, next.playerX, next.cpuX);
      paintWalk("cpu", cpuFighterRef.current, next.cpuAction, next.cpuX, next.playerX);
      if (next !== snapshot) {
        gameRef.current = next;
        if (playerFighterRef.current) playerFighterRef.current.style.left = `${next.playerX}%`;
        if (cpuFighterRef.current) cpuFighterRef.current.style.left = `${next.cpuX}%`;
        const playerFacingLeft = next.playerAction === "punch" || next.playerAction === "kick" || next.playerAction === "special"
          ? next.playerAttackDirection === "toward-left"
          : next.playerX > next.cpuX;
        const cpuFacingLeft = next.cpuAction === "punch" || next.cpuAction === "kick" || next.cpuAction === "special"
          ? next.cpuAttackDirection === "toward-left"
          : next.cpuX > next.playerX;
        playerFighterRef.current?.classList.toggle("face-left", playerFacingLeft);
        playerFighterRef.current?.classList.toggle("face-right", !playerFacingLeft);
        cpuFighterRef.current?.classList.toggle("face-left", cpuFacingLeft);
        cpuFighterRef.current?.classList.toggle("face-right", !cpuFacingLeft);
        if (next.playerAction !== snapshot.playerAction || next.cpuAction !== snapshot.cpuAction
          || now - lastMovementRenderRef.current >= 40) {
          lastMovementRenderRef.current = now;
          // Movement paints between React renders, but an attack or hit may
          // have entered the state queue meanwhile. Preserve that newer action
          // instead of replacing it with an older walk snapshot.
          setGame((current) => {
            if (current.phase !== "fight") return current;
            const playerUnchanged = current.playerAction === snapshot.playerAction && current.playerAirborne === snapshot.playerAirborne;
            const cpuUnchanged = current.cpuAction === snapshot.cpuAction && current.cpuAirborne === snapshot.cpuAirborne;
            return {
              ...current,
              playerX: playerUnchanged ? next.playerX : current.playerX,
              cpuX: cpuUnchanged ? next.cpuX : current.cpuX,
              playerAction: playerUnchanged ? next.playerAction : current.playerAction,
              cpuAction: cpuUnchanged ? next.cpuAction : current.cpuAction,
            };
          });
        }
      }
    };
    frame = window.requestAnimationFrame(updateMovement);
    return () => window.cancelAnimationFrame(frame);
  }, [battleMode, fighterMaxX, fighterMinX, minimumCombatGap, opponent, practiceStance, selected, trainingMode]);

  useEffect(() => {
    const ai = window.setInterval(() => {
      const current = gameRef.current;
      if (current.phase !== "fight" || pausedRef.current || battleMode === "local" || trainingMode) {
        cpuAiMovementDirectionRef.current = 0;
        return;
      }
      cpuAiMovementDirectionRef.current = 0;
      if (Date.now() < superArmorUntilRef.current.player) return;
      // Stunned by a super: the CPU stays dizzy and can't act.
      if (cooldownRef.current.cpu > Date.now() + 200 && current.cpuAction === "idle") return;
      if (!current.cpuAirborne && current.cpuAction !== "idle" && current.cpuAction !== "walk") return;
      const distance = Math.abs(current.playerX - current.cpuX);
      // Give a new-fighter matchup a short, real-time opening so the player can
      // establish forward/back movement before the CPU starts its first combo.
      if (newFighterMatch && Date.now() < cpuFirstAttackAfterRef.current) {
        if (distance > 18) {
          cpuAiMovementDirectionRef.current = current.cpuX > current.playerX ? -1 : 1;
          setGame((value) => value.cpuAction === "idle" ? { ...value, cpuAction: "walk" } : value);
        }
        return;
      }
      const decision = Math.random();
      // On easy the CPU backs off after a short combo instead of juggling the player.
      if (difficulty === "easy" && comboCountRef.current.cpu >= 2 && distance < 30) {
        cpuAiMovementDirectionRef.current = current.cpuX > current.playerX ? 1 : -1;
        setGame((value) => value.cpuAction === "idle" ? { ...value, cpuAction: "walk" } : value);
        return;
      }
      if (superMeterRef.current.cpu >= SUPER_MAX && distance < 42 && decision > (difficulty === "hard" ? .35 : .6)) {
        performAttack("cpu", 2);
        return;
      }
      if (current.playerAction === "block" && distance < minimumCombatGap + 6 && decision > (difficulty === "easy" ? .78 : difficulty === "hard" ? .4 : .55)) {
        throwRef.current("cpu");
        return;
      }
      const playerAttacking = current.playerAction === "punch" || current.playerAction === "kick" || current.playerAction === "special";
      const playerCommitted = current.playerAction === "kick" || current.playerAction === "special";
      const playerFacingCpu = current.playerX <= current.cpuX ? current.playerAttackDirection === "toward-right" : current.playerAttackDirection === "toward-left";

      const hardBias = difficulty === "hard" ? -.12 : 0;
      const guardBias = (aiStyle === "defensive" ? -.16 : aiStyle === "aggressive" ? .12 : 0) + hardBias;
      const attackBias = (aiStyle === "aggressive" ? -.16 : aiStyle === "defensive" ? .14 : 0) + hardBias;

      if (playerAttacking && playerFacingCpu && distance < (current.playerAction === "special" ? 55 : 23) && decision > (difficulty === "easy" ? .72 : .47) + guardBias) {
        if (distance < 27 && decision > (difficulty === "easy" ? .91 : .76)) {
          const escapeDirection = current.cpuX >= current.playerX ? 1 : -1;
          dash("cpu", escapeDirection, true);
          return;
        }
        guardStartedRef.current.cpu = Date.now();
        setGame((value) => ({ ...value, cpuAction: "block" }));
        later(() => {
          setGame((value) => value.cpuAction === "block" ? { ...value, cpuAction: "idle" } : value);
          if (playerCommitted && gameRef.current.phase === "fight" && Math.abs(gameRef.current.playerX - gameRef.current.cpuX) < 21) {
            performAttackRef.current("cpu", 0, Math.random() > .5 ? "punch" : "kick");
          }
        }, difficulty === "easy" ? 390 : 285);
      } else if (distance < 10 && decision < .2) {
        setGame((value) => {
          const away = value.cpuX >= value.playerX ? 1 : -1;
          return { ...value, cpuX: Math.max(fighterMinX, Math.min(fighterMaxX, value.cpuX + away * 4.2)), cpuAction: "walk" };
        });
      } else if (current.playerAirborne && distance < 22 && decision > .5) {
        performAttack("cpu", 0, "punch");
      } else if (distance > 32 && decision > (difficulty === "easy" ? .88 : .76)) {
        dash("cpu", current.cpuX > current.playerX ? -1 : 1);
      } else if (distance > 27 && decision > 0.89) {
        jump("cpu");
        if (Math.random() > 0.42) later(() => performAttack("cpu", Math.random() > 0.58 ? 1 : 0, Math.random() > 0.5 ? "kick" : "punch"), 250);
      } else if (distance < 27 && decision > (difficulty === "easy" ? .72 : .61) + attackBias) {
        performAttack("cpu", Math.random() > 0.48 ? 2 : 1, Math.random() > 0.5 ? "punch" : "kick");
      } else if (distance > 18) {
        cpuAiMovementDirectionRef.current = current.cpuX > current.playerX ? -1 : 1;
        setGame((value) => value.cpuAction === "idle" ? { ...value, cpuAction: "walk" } : value);
      } else if (decision > 0.28 + attackBias) {
        performAttack("cpu", 0, Math.random() > 0.48 ? "kick" : "punch");
      } else if (decision > 0.12) {
        setGame((value) => ({ ...value, cpuAction: "crouch" }));
        // Sometimes follow the crouch with a sweep or a low jab.
        if (distance < 22 && Math.random() < (difficulty === "easy" ? .25 : .5)) later(() => performAttackRef.current("cpu", 0, Math.random() < .6 ? "kick" : "punch"), 170);
        later(() => setGame((value) => value.cpuAction === "crouch" ? { ...value, cpuAction: "idle" } : value), 430);
      } else {
        guardStartedRef.current.cpu = Date.now();
        setGame((value) => ({ ...value, cpuAction: "block" }));
        later(() => setGame((value) => value.cpuAction === "block" ? { ...value, cpuAction: "idle" } : value), 520);
      }
    }, AI_TICK[difficulty] + (aiStyle === "aggressive" ? -40 : aiStyle === "defensive" ? 40 : 0));
    return () => window.clearInterval(ai);
  }, [aiStyle, battleMode, dash, difficulty, fighterMaxX, fighterMinX, jump, later, minimumCombatGap, newFighterMatch, performAttack, trainingMode]);

  useEffect(() => {
    if (game.phase !== "fight") return;
    const clock = window.setInterval(() => {
      setGame((current) => {
        if (current.phase !== "fight" || pausedRef.current || trainingMode) return current;
        if (current.timer <= 1) {
          const winner = current.playerHealth === current.cpuHealth ? "draw" : current.playerHealth > current.cpuHealth ? "player" : "cpu";
          return { ...current, timer: 0, phase: "ko", winner };
        }
        return { ...current, timer: current.timer - 1 };
      });
    }, 1000);
    return () => window.clearInterval(clock);
  }, [game.phase, trainingMode]);

  useEffect(() => {
    if (game.phase !== "ko" || !game.winner) return;
    const ending = gameRef.current;
    const winnerHealth = ending.winner === "player" ? ending.playerHealth : ending.winner === "cpu" ? ending.cpuHealth : 0;
    const kind = ending.timer <= 0 ? "time" : winnerHealth >= 100 && !trainingMode ? "perfect" : "ko";
    const impactTimer = setTimeout(() => {
      setRoundEndKind(kind);
      setRoundCall(kind === "time" ? "TIME OVER" : kind === "perfect" ? "PERFECT!" : "K.O.");
      if (kind === "perfect" && ending.winner === "player") setMatchStats((stats) => ({ ...stats, perfectRounds: stats.perfectRounds + 1 }));
      haptic([70, 80, 120]);
      jingle(kind === "perfect" ? "perfect" : "ko");
    }, 0);
    const callTimer = setTimeout(() => setRoundCall("PREPARA EL SIGUIENTE ASALTO"), 1250);
    const resultTimer = setTimeout(() => {
      const roundWinner = gameRef.current.winner;
      if (!roundWinner || gameRef.current.phase !== "ko") return;
      const nextWins = { ...roundWins };
      if (roundWinner === "player" || roundWinner === "cpu") nextWins[roundWinner] += 1;
      setRoundWins(nextWins);

      const matchFinished = roundNumber >= 2 && nextWins.player !== nextWins.cpu;

      if (matchFinished) {
        const matchWinner: Side = nextWins.player > nextWins.cpu ? "player" : "cpu";
        setGame((current) => current.phase === "ko" ? { ...current, phase: "over", winner: matchWinner } : current);
        return;
      }

      const nextRound = roundNumber >= 3 ? 3 : roundNumber + 1;
      setRoundNumber(nextRound);
      launchFightRound(nextRound);
    }, 2300);
    return () => { clearTimeout(impactTimer); clearTimeout(callTimer); clearTimeout(resultTimer); };
  }, [game.phase, game.winner, haptic, jingle, launchFightRound, roundNumber, roundWins, trainingMode]);

  useEffect(() => {
    if (game.phase !== "over" || !game.winner) return;
    const winner = game.winner;
    const timeout = setTimeout(() => endRound(winner), 0);
    return () => clearTimeout(timeout);
  }, [endRound, game.phase, game.winner]);

  useEffect(() => {
    if (game.phase !== "over" || !game.winner) return;
    const match = matchActivityRef.current;
    if (!match || match.reported) return;
    match.reported = true;
    recordActivity("match_end", {
      mode: match.mode,
      fighter: match.fighter,
      outcome: game.winner === "player" ? "victory" : game.winner === "cpu" ? "defeat" : "draw",
    });
  }, [game.phase, game.winner, recordActivity]);

  useEffect(() => {
    if (trainingMode || campaignStep !== 0 || arcadeRun || game.phase !== "over" || !game.winner || rankingCapturedRef.current) return;
    rankingCapturedRef.current = true;
    const score = Math.round((game.winner === "player" ? game.playerHealth * 100 + game.timer * 25 : 0) + roundWins.player * 1000 + matchStats.hits * 100 + matchStats.maxCombo * 150);
    setPendingRanking({ mode: "fight", score });
  }, [trainingMode, arcadeRun, campaignStep, game.phase, game.playerHealth, game.timer, game.winner, progress.bestCombo, roundWins.player, matchStats.hits, matchStats.maxCombo]);

  useEffect(() => {
    if (campaignStep !== 1 || game.phase !== "over" || game.winner !== "player") return;
    const nextTimer = window.setTimeout(() => {
      clearTransientTimers();
      setCampaignScore((score) => score + 2500 + game.playerHealth * 20 + game.timer * 10);
      setCampaignStep(2);
      setGame({ ...freshGame(), phase: "orbs" });
    }, 3000);
    return () => window.clearTimeout(nextTimer);
  }, [campaignStep, clearTransientTimers, game.phase, game.playerHealth, game.timer, game.winner]);

  useEffect(() => {
    if (!arcadeRun?.pendingStart || !fightReady) return;
    if (opponent !== arcadeRun.rivals[arcadeRun.index]) return;
    if (game.phase !== "select" && game.phase !== "over") return;
    const timer = window.setTimeout(() => {
      setArcadeRun((run) => run ? { ...run, pendingStart: false } : run);
      startRound();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [arcadeRun, fightReady, game.phase, opponent, startRound]);

  useEffect(() => {
    if (!arcadeRun || arcadeRun.status !== "fighting" || arcadeRun.pendingStart || game.phase !== "over" || !game.winner) return;
    const won = game.winner === "player";
    const fightScore = won ? Math.round(1500 + game.playerHealth * 25 + game.timer * 15 + matchStats.perfectRounds * 1000 + matchStats.maxCombo * 120 + arcadeRun.index * 500) : 0;
    const last = arcadeRun.index >= arcadeRun.rivals.length - 1;
    const timer = window.setTimeout(() => {
      setArcadeRun((run) => {
        if (!run || run.status !== "fighting") return run;
        const score = run.score + fightScore;
        if (!won || last) setPendingRanking({ mode: "arcade", score });
        if (won && last) {
          setDifficulty(run.savedDifficulty);
          setPendingRanking({ mode: "arcade", score });
          setProgress((current) => {
            const next = { ...current, crowns: (current.crowns ?? 0) + 1 };
            window.localStorage.setItem("benifaio-progress", JSON.stringify(next));
            return next;
          });
          return { ...run, score, lastScore: fightScore, status: "cleared" };
        }
        return { ...run, score, lastScore: fightScore, status: won ? "between" : "lost" };
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [arcadeRun, game.phase, game.playerHealth, game.timer, game.winner, matchStats.maxCombo, matchStats.perfectRounds]);

  const finishCampaignOrbs = useCallback((modeScore = 0) => {
    clearTransientTimers();
    awardProgress("orbs", modeScore);
    setCampaignScore((score) => score + 5000 + modeScore);
    setCampaignStep(3);
    setGame({ ...freshGame(), phase: "platform" });
  }, [awardProgress, clearTransientTimers]);

  const finishCampaignAdventure = useCallback((modeScore = 0) => {
    clearTransientTimers();
    awardProgress("adventures", modeScore);
    setCampaignScore((score) => score + 10000 + modeScore);
    setCampaignStep(4);
    setBossHealth(CAMPAIGN_BOSS_MAX_HEALTH);
    bossRewardedRef.current = false;
    bossAttackCooldownRef.current = 0;
    bossDodgeUntilRef.current = 0;
    setBossPhase(1);
    setBossAttack(0);
    setBossWarning(false);
    setBossDodging(false);
    setBossDodgeReady(true);
    setBossPlayerHit(false);
    setUltimateCharge(50);
    setFinalFlash(0);
    setGame({ ...freshGame(), phase: "campaign-final" });
  }, [awardProgress, clearTransientTimers]);

  const retryCampaignBoss = useCallback(() => {
    rankingCapturedRef.current = false;
    clearTransientTimers();
    setBossHealth(CAMPAIGN_BOSS_MAX_HEALTH);
    bossRewardedRef.current = false;
    bossAttackCooldownRef.current = 0;
    bossDodgeUntilRef.current = 0;
    setBossPhase(1);
    setBossAttack(0);
    setBossWarning(false);
    setBossDodging(false);
    setBossDodgeReady(true);
    setBossPlayerHit(false);
    setUltimateCharge(50);
    setFinalFlash(0);
    setGame({ ...freshGame(), phase: "campaign-final" });
  }, [clearTransientTimers]);

  useEffect(() => {
    const lostOpening = campaignStep === 1 && game.phase === "over" && game.winner && game.winner !== "player";
    const lostFinal = campaignStep === 4 && game.phase === "campaign-final" && game.playerHealth <= 0;
    if ((!lostOpening && !lostFinal) || rankingCapturedRef.current) return;
    rankingCapturedRef.current = true;
    setPendingRanking({ mode: "tournament", score: campaignScore });
  }, [campaignStep, campaignScore, game.phase, game.winner, game.playerHealth]);

  const hitCampaignBoss = useCallback((ultimate = false) => {
    if (campaignStep !== 4 || gameRef.current.phase !== "campaign-final" || bossHealth <= 0 || gameRef.current.playerHealth <= 0) return;
    const now = Date.now();
    if (now < bossAttackCooldownRef.current) return;
    if (ultimate && ultimateCharge < 100) {
      beep(82, 0.08, "triangle");
      return;
    }
    bossAttackCooldownRef.current = now + (ultimate ? 720 : 260);
    const damage = ultimate ? 48 : 10;
    if (ultimate) setUltimateCharge(0);
    else setUltimateCharge((charge) => Math.min(100, charge + 19));
    setFinalFlash((value) => value + 1);
    setBossHealth((health) => {
      const next = Math.max(0, health - damage);
      const ratio = next / CAMPAIGN_BOSS_MAX_HEALTH;
      const nextPhase = ratio <= .3 ? 3 : ratio <= .65 ? 2 : 1;
      setBossPhase((current) => {
        if (nextPhase > current) {
          setRoundCall(nextPhase === 3 ? "¡FASE FINAL · FURIA!" : "¡FASE 2 · MÁS RÁPIDO!");
          later(() => setRoundCall(""), 1200);
          haptic([35, 25, 55]);
        }
        return nextPhase;
      });
      if (next === 0 && !bossRewardedRef.current) {
        bossRewardedRef.current = true;
        setCampaignScore((score) => {
          const finalScore = score + 20000;
          setPendingRanking({ mode: "tournament", score: finalScore });
          setProgress((current) => {
            const nextProgress: ArcadeProgress = {
              ...current,
              fights: current.fights + 1,
              crowns: (current.crowns ?? 0) + 1,
              medals: (current.medals ?? 0) + (gameRef.current.playerHealth >= 60 ? 3 : 2),
              bestTournament: Math.max(current.bestTournament ?? 0, finalScore),
            };
            window.localStorage.setItem("benifaio-progress", JSON.stringify(nextProgress));
            return nextProgress;
          });
          return finalScore;
        });
      }
      return next;
    });
    haptic(ultimate ? [35, 25, 55] : 24);
    beep(ultimate ? 260 : 145, ultimate ? 0.28 : 0.09, ultimate ? "sawtooth" : "square");
  }, [beep, bossHealth, campaignStep, haptic, later, ultimateCharge]);

  const dodgeCampaignBoss = useCallback(() => {
    if (campaignStep !== 4 || gameRef.current.phase !== "campaign-final" || bossHealth <= 0 || gameRef.current.playerHealth <= 0) return;
    if (!bossDodgeReady) {
      beep(92, .05, "triangle");
      return;
    }
    bossDodgeUntilRef.current = Date.now() + 760;
    setBossDodging(true);
    setBossDodgeReady(false);
    haptic(18);
    beep(310, .08, "triangle");
    later(() => setBossDodging(false), 760);
    later(() => setBossDodgeReady(true), 1650);
  }, [beep, bossDodgeReady, bossHealth, campaignStep, haptic, later]);

  useEffect(() => {
    hitCampaignBossRef.current = hitCampaignBoss;
    dodgeCampaignBossRef.current = dodgeCampaignBoss;
  }, [dodgeCampaignBoss, hitCampaignBoss]);

  useEffect(() => {
    if (campaignStep !== 4 || game.phase !== "campaign-final" || bossHealth <= 0) return;
    const timer = window.setInterval(() => {
      if (document.hidden || gameRef.current.playerHealth <= 0) return;
      setBossAttack((value) => value + 1);
      setBossWarning(true);
      beep(118, .1, "sawtooth");
      later(() => {
        setBossWarning(false);
        if (gameRef.current.phase !== "campaign-final" || gameRef.current.playerHealth <= 0 || bossRewardedRef.current) return;
        if (Date.now() < bossDodgeUntilRef.current) {
          setRoundCall("¡ESQUIVA PERFECTA!");
          setUltimateCharge((charge) => Math.min(100, charge + 18));
          later(() => setRoundCall(""), 720);
          haptic([12, 18, 12]);
          beep(620, .12, "sine");
          return;
        }
        const phaseDamage = bossPhase === 3 ? 3 : bossPhase === 2 ? 1 : 0;
        setGame((current) => ({ ...current, playerHealth: Math.max(0, current.playerHealth - (difficulty === "easy" ? 4 + phaseDamage : 7 + phaseDamage)) }));
        setUltimateCharge((charge) => Math.min(100, charge + 5 + bossPhase * 2));
        setBossPlayerHit(true);
        later(() => setBossPlayerHit(false), 480);
        haptic([28, 20, 42]);
        beep(72, 0.16, "sawtooth");
      }, 560);
    }, Math.max(980, (difficulty === "easy" ? 2400 : 1750) - (bossPhase - 1) * 360));
    return () => window.clearInterval(timer);
  }, [beep, bossHealth, bossPhase, campaignStep, difficulty, game.phase, haptic, later]);

  useEffect(() => () => {
    clearTransientTimers();
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    if (fightCallTimerRef.current) clearTimeout(fightCallTimerRef.current);
    if (comboTimerRef.current.player) clearTimeout(comboTimerRef.current.player);
    if (comboTimerRef.current.cpu) clearTimeout(comboTimerRef.current.cpu);
    audioRef.current?.close();
    audioRef.current = null;
  }, [clearTransientTimers]);

  const facing = useMemo(() => {
    const playerAttacking = game.playerAction === "punch" || game.playerAction === "kick" || game.playerAction === "special";
    const cpuAttacking = game.cpuAction === "punch" || game.cpuAction === "kick" || game.cpuAction === "special";
    return {
      // Lock the facing captured at attack start. Otherwise a rival crossing
      // behind the fighter could make the pose flip while the projectile or
      // strike still travels in its original direction.
      player: playerAttacking
        ? (game.playerAttackDirection === "toward-left" ? "face-left" : "face-right")
        : (game.playerX > game.cpuX ? "face-left" : "face-right"),
      cpu: cpuAttacking
        ? (game.cpuAttackDirection === "toward-left" ? "face-left" : "face-right")
        : (game.cpuX > game.playerX ? "face-left" : "face-right"),
    };
  }, [game.cpuAction, game.cpuAttackDirection, game.cpuX, game.playerAction, game.playerAttackDirection, game.playerX]);

  const beginTouch = (event: ReactPointerEvent<HTMLElement>, action: () => void) => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Some Android WebViews reject capture; still perform the pressed action.
    }
    action();
  };

  const beginTouchGuard = (side: Side, event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (guardTrackingRef.current[side] || gameRef.current.phase !== "fight" || pausedRef.current) return;
    const changeGuard = side === "player" ? setGuard : setCpuGuard;
    guardTrackingRef.current[side] = trackHeldPointer(event.currentTarget, event.pointerId, {
      release: () => {
        delete guardTrackingRef.current[side];
        changeGuard(false);
      },
    });
    changeGuard(true);
  };

  const resetJoystick = useCallback((side: Side) => {
    stickTrackingRef.current[side]?.();
    delete stickTrackingRef.current[side];
    joystickDirectionRef.current[side] = 0;
    joystickJumpLatchedRef.current[side] = false;
    keysRef.current.delete(side === "player" ? "touch-left" : "touch-cpu-left");
    keysRef.current.delete(side === "player" ? "touch-right" : "touch-cpu-right");
    if (joystickCrouchRef.current[side]) {
      joystickCrouchRef.current[side] = false;
      if (side === "player") setCrouch(false);
      else setCpuCrouch(false);
    }
    setJoystickVector((current) => ({ ...current, [side]: { x: 0, y: 0 } }));
  }, [setCpuCrouch, setCrouch]);

  const updateJoystick = useCallback((side: Side, clientX: number, clientY: number) => {
    const element = side === "player" ? playerJoystickRef.current : cpuJoystickRef.current;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    const radius = Math.max(1, Math.min(bounds.width, bounds.height) * 0.5 - 12);
    const intent = joystickIntent(clientX - (bounds.left + bounds.width * 0.5), clientY - (bounds.top + bounds.height * 0.5), radius);
    const nextDirection: -1 | 0 | 1 = intent.left ? -1 : intent.right ? 1 : 0;
    const leftKey = side === "player" ? "touch-left" : "touch-cpu-left";
    const rightKey = side === "player" ? "touch-right" : "touch-cpu-right";

    keysRef.current.delete(leftKey);
    keysRef.current.delete(rightKey);
    if (nextDirection === -1) keysRef.current.add(leftKey);
    if (nextDirection === 1) keysRef.current.add(rightKey);
    if (nextDirection !== 0 && nextDirection !== joystickDirectionRef.current[side]) directionalPress(side, nextDirection);
    joystickDirectionRef.current[side] = nextDirection;

    if (intent.jump && !joystickJumpLatchedRef.current[side]) {
      joystickJumpLatchedRef.current[side] = true;
      jump(side);
    } else if (!intent.jump && intent.y > -0.28) {
      joystickJumpLatchedRef.current[side] = false;
    }

    if (intent.crouch !== joystickCrouchRef.current[side]) {
      joystickCrouchRef.current[side] = intent.crouch;
      if (side === "player") setCrouch(intent.crouch);
      else setCpuCrouch(intent.crouch);
    }
    setJoystickVector((current) => current[side].x === intent.x && current[side].y === intent.y
      ? current : { ...current, [side]: { x: intent.x, y: intent.y } });
  }, [directionalPress, jump, setCpuCrouch, setCrouch]);

  const beginJoystick = (side: Side, event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (stickTrackingRef.current[side] || gameRef.current.phase !== "fight" || pausedRef.current) return;
    stickTrackingRef.current[side] = trackHeldPointer(event.currentTarget, event.pointerId, {
      move: (x, y) => updateJoystick(side, x, y),
      release: () => resetJoystick(side),
    });
    updateJoystick(side, event.clientX, event.clientY);
  };

  useEffect(() => {
    if (game.phase !== "fight" || paused) return;
    return () => {
      for (const side of ["player", "cpu"] as const) {
        if (stickTrackingRef.current[side]) resetJoystick(side);
        if (guardTrackingRef.current[side]) {
          guardTrackingRef.current[side]?.();
          delete guardTrackingRef.current[side];
          (side === "player" ? setGuard : setCpuGuard)(false);
        }
      }
    };
  }, [game.phase, paused, resetJoystick, setCpuGuard, setGuard]);

  const resetToSelect = useCallback(() => {
    clearTransientTimers();
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    if (fightCallTimerRef.current) clearTimeout(fightCallTimerRef.current);
    if (comboTimerRef.current.player) clearTimeout(comboTimerRef.current.player);
    if (comboTimerRef.current.cpu) clearTimeout(comboTimerRef.current.cpu);
    keysRef.current.clear();
    movementVelocityRef.current = { player: 0, cpu: 0 };
    movementHeldRef.current = { player: 0, cpu: 0 };
    cpuAiMovementDirectionRef.current = 0;
    directionTapRef.current = { player: { direction: 0, at: 0 }, cpu: { direction: 0, at: 0 } };
    dashCooldownRef.current = { player: 0, cpu: 0 };
    evadeUntilRef.current = { player: 0, cpu: 0 };
    jumpTravelRef.current = {};
    guardHeldRef.current = { player: false, cpu: false };
    queuedAttackRef.current = { player: null, cpu: null };
    takeoffInputRef.current = { player: null, cpu: null };
    attackTokenRef.current = { player: 0, cpu: 0 };
    comboCountRef.current = { player: 0, cpu: 0 };
    setCombo({ player: 0, cpu: 0 });
    setMovementGear({ player: "still", cpu: "still" });
    setPlayerWalkIntent("neutral");
    setCpuWalkIntent("neutral");
    resumeSequenceRef.current = null;
    setResumeCountdown(0);
    setPaused(false);
    setTrainingMode(false);
    setArcadeTool(null);
    setCampaignStep(0);
    setCampaignScore(0);
    setRoundNumber(1);
    setRoundWins({ player: 0, cpu: 0 });
    setFightPickup(null);
    setBossWarning(false);
    setBossDodging(false);
    setBossDodgeReady(true);
    setBossPlayerHit(false);
    bossDodgeUntilRef.current = 0;
    bossAttackCooldownRef.current = 0;
    immuneUntilRef.current = { player: 0, cpu: 0 };
    setImmuneUntil({ player: 0, cpu: 0 });
    setImmuneClock(0);
    setLobbyLocked([false, false]);
    setLobbyModesOpen(false);
    setGame(freshGame());
    setRoundCall("");
    setVsScreen(null);
    const run = arcadeRunRef.current;
    if (run) {
      setDifficulty(run.savedDifficulty);
      setArcadeRun(null);
    }
  }, [clearTransientTimers]);
  useEffect(() => { resetToSelectRef.current = resetToSelect; }, [resetToSelect]);

  const modeDifficulty: "easy" | "normal" = difficulty === "hard" ? "normal" : difficulty;
  const winnerName = game.winner === "player" ? playerData.name : game.winner === "cpu" ? cpuData.name : "EMPATE";
  const playerVictory = (game.phase === "ko" || game.phase === "over") && game.winner === "player";
  const cpuVictory = (game.phase === "ko" || game.phase === "over") && game.winner === "cpu";

  const chooseDifficulty = (value: Difficulty) => {
    setDifficulty(value);
    window.localStorage.setItem("benifaio-difficulty", value);
  };

  const chooseAiStyle = (value: AiStyle) => {
    setAiStyle(value);
    window.localStorage.setItem("hardcore-ai-style", value);
  };

  const chooseControlSize = (value: ControlSize) => {
    setControlSize(value);
    window.localStorage.setItem("hardcore-control-size", value);
  };

  const chooseFighterStyle = (value: FighterStyle) => {
    const unlocked = value === "classic" || value === "neon" && progress.fights >= 3 || value === "gold" && (progress.crowns ?? 0) >= 1;
    if (!unlocked) return;
    setFighterStyle(value);
    window.localStorage.setItem("hardcore-fighter-style", value);
  };

  const fightView: FightView = { stage, game, trainingMode, playerData, cpuData, superMeter, roundWins, roundNumber, battleMode, stageIndex, fightPickup, selected, opponent, playerVictory, cpuVictory, playerWalkIntent, cpuWalkIntent, movementGear, facing, immuneClock, immuneUntil, stunned, superAnim, lowAttack, passiveBadge, combo, damagePops, passiveDog, superFx, superFlash, fightCall, arenaWidth };
  return (
    <main className={`game-shell ${onlineRole ? `online-${onlineRole}` : ""}`} style={lobbyStyle}>
      <OnlineRoom open={onlineOpen} onClose={() => { setOnlineOpen(false); if (onlineRoleRef.current) resetToSelect(); }}
        fighters={FIGHTER_ORDER.map(id => ({ id, name: FIGHTERS[id].name }))} selected={selected}
        onRole={role => { onlineRoleRef.current = role; setOnlineRole(role); }}
        onStart={(mode, host, guest) => { if (!FIGHTER_ORDER.includes(host as FighterId) || !FIGHTER_ORDER.includes(guest as FighterId)) return; setSelected(host as FighterId); setLocalOpponent(guest as FighterId); setBattleMode("local"); setCampaignStep(0); setArcadeRun(null); if (mode === "fight") setOnlineStartPending(true); else setOnlineLaunchMode(mode); }}
        onInput={receiveOnlineInput} onDisconnect={disconnectOnline}
        getSnapshot={() => {
          const arena = arenaRef.current;
          const measure = (fighter: HTMLDivElement | null) => ({ width: arena && fighter ? fighter.offsetWidth / arena.clientWidth * 100 : 20, height: arena && fighter ? fighter.offsetHeight / arena.clientHeight * 100 : 50, bottom: arena && fighter ? parseFloat(getComputedStyle(fighter).bottom) / arena.clientHeight * 100 : 12 });
          return { view: { ...fightView, game: gameRef.current, geometry: { player: measure(playerFighterRef.current), cpu: measure(cpuFighterRef.current) } }, roundCall, paused, fighterStyle, aspect: arena ? arena.clientWidth / arena.clientHeight : 16/9 };
        }}
        renderSnapshot={snapshot => {
          if (!snapshot || typeof snapshot !== "object" || !("view" in snapshot)) return <p>Preparando combate…</p>;
          const data = snapshot as { view: FightView; roundCall: string; paused: boolean; fighterStyle: FighterStyle; aspect: number };
          const v = data.view;
          if (!v?.game || !FIGHTER_ORDER.includes(v.selected) || !FIGHTER_ORDER.includes(v.opponent) || !Number.isFinite(v.game.playerX) || !Number.isFinite(v.game.cpuX)) return <p>Esperando una partida válida…</p>;
          const safeView = { ...v, stage: STAGES[Math.max(0, Math.min(STAGES.length - 1, Math.trunc(v.stageIndex)))] ?? STAGES[0], playerData: FIGHTERS[v.selected], cpuData: FIGHTERS[v.opponent] };
          return <section id="game" style={{ aspectRatio: Number.isFinite(data.aspect) ? Math.max(1, Math.min(3, data.aspect)) : 16/9 }} className={`arena online-arena phase-${v.game.phase} style-classic impact-level-${v.game.impactLevel} ${data.paused ? "game-paused" : ""}`} aria-label="Combate online · jugador dos">
            <FightScene view={safeView} />
            {data.roundCall && <div className="online-round-call">{data.roundCall}</div>}
            {data.paused && <div className="online-round-call">PARTIDA EN PAUSA</div>}
            {v.game.phase === "over" && <div className="online-round-call">{v.game.winner === "cpu" ? "¡HAS GANADO!" : v.game.winner === "draw" ? "EMPATE" : "FIN DEL COMBATE"}<small>Tu amigo puede iniciar la revancha.</small></div>}
          </section>;
        }} />
      {onlineRole !== "guest" && (game.phase === "intro" || game.phase === "fight" || game.phase === "ko") && <FighterVisibilityGuard />}
      <AutoFullscreen />
      <GameDiagnostics open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
      <header className="topbar">
        <a className={`brand ${lobbyEditorOpen ? "lobby-editing" : ""}`} href="#game" aria-label="Hardcore Fighters, ir al juego" onClickCapture={handleLobbyEditClick}>
          <span className="brand-kicker" {...editAttrs("field", "brandKicker", "Frase sobre la marca", lobbyDesign.brandKicker)}>{lobbyDesign.brandKicker}</span>
          <span className="brand-name" {...editAttrs("field", "brandName", "Marca del juego", lobbyDesign.brandName)}>{lobbyDesign.brandName}</span>
          <span className="raspberry-edition-badge">{GAME_EDITION}</span>
        </a>
        <div className="topbar-actions">
          <button className="sound-button menu-online" type="button" onClick={() => setOnlineOpen(true)} disabled={game.phase !== "select" || Boolean(onlineRole)}>JUGAR ONLINE</button>
          <OnlineCount />
          <span className="streak"><b>{streak}</b> victorias</span>
          <span className="profile-level">NIVEL {1 + progress.fights + progress.adventures * 2 + progress.orbs}</span>
          <span className="build-chip" aria-label={`Versión ${GAME_VERSION}`}>{GAME_VERSION}</span>
          <button className="sound-button menu-media" type="button" onClick={() => setMusicOn((value) => !value)} aria-pressed={musicOn}>{musicOn ? "MÚSICA ON" : "MÚSICA OFF"}</button>
          <GamepadManager />
          <ArcadeDeviceManager />
          {game.phase === "select" && !lobbyEditorOpen && <a className="sound-button lobby-editor-toggle" href="/editor.html" target="_blank" rel="noopener noreferrer" onClick={(event) => {
            // An installed iOS app has separate storage from Safari. Keep its
            // editor in the same app so the saved design stays with the game.
            const installed = Boolean((navigator as Navigator & { standalone?: boolean }).standalone) || window.matchMedia("(display-mode: standalone)").matches;
            if (installed) { event.preventDefault(); window.location.assign("/editor.html"); }
          }}>✎ EDITAR MENÚ</a>}
          {game.phase === "select" && <button className="sound-button menu-advanced" type="button" onClick={() => setDiagnosticsOpen(true)}>🩺 DIAGNÓSTICO</button>}
          {game.phase === "select" && <button className="sound-button menu-advanced" type="button" onClick={() => setAnalyticsNoticeOpen(true)}>◌ PRIVACIDAD</button>}
          <button className="sound-button menu-media" type="button" onClick={() => setSoundOn((value) => !value)} aria-pressed={soundOn}>
            {soundOn ? "SONIDO ON" : "SONIDO OFF"}
          </button>
        </div>
      </header>

      {game.phase === "select" && analyticsNoticeOpen && <aside className="activity-consent" role="dialog" aria-label="Estadísticas anónimas del juego">
        <div><b>ESTADÍSTICAS DEL JUEGO</b><p>Siempre contamos un acceso anónimo para saber cuánta gente entra. No guardamos IP, nombre, cuenta ni móvil. El contador online usa un código anónimo temporal que caduca tras aproximadamente un minuto sin actividad. Si aceptas, también sumamos en total las partidas, victorias, modos y luchadores usados.</p></div>
        <div className="activity-consent-actions"><button type="button" className="secondary-choice" onClick={() => chooseAnalytics("limited")}>Solo contar entrada</button><button type="button" className="primary-choice" onClick={() => chooseAnalytics("accepted")}>Aceptar estadísticas</button></div>
      </aside>}

      <section ref={arenaRef} id={onlineRole === "guest" ? "game-background" : "game"} className={`arena phase-${game.phase} style-${fighterStyle} impact-level-${game.impactLevel} ${trainingMode ? "training-mode" : ""} ${campaignStep > 0 ? "campaign-active" : ""} ${(progress.crowns ?? 0) >= 2 ? "champion-aura" : ""} ${paused ? "game-paused" : ""} ${superFlash ? `super-active super-${superFlash.side}` : ""} ${game.playerMove || game.cpuMove ? "special-casting" : ""} ${game.phase === "orbs" ? "orb-active" : ""} ${game.phase === "platform" ? "platform-active" : ""} ${game.phase === "coop" ? "coop-active" : ""} ${game.impact ? (game.impact % 2 ? "impact-a" : "impact-b") : ""}`} aria-label={game.phase === "orbs" ? `Rompeobjetos con ${playerData.name}` : game.phase === "platform" ? `Aventura Central con ${playerData.name}` : game.phase === "coop" ? `Aventura cooperativa de ${FIGHTERS[coopPlayerOne].name} y ${FIGHTERS[coopPlayerTwo].name}` : `Combate en ${stage.name}`}>
        {onlineRole !== "guest" && <FightScene view={fightView} playerFighterRef={playerFighterRef} cpuFighterRef={cpuFighterRef} />}

        {game.phase === "select" && (
          <div className={`modal-layer select-screen lobby-v2168 lobby-v220 ${lobbyEditorOpen ? "lobby-editing" : ""}`} role="application" aria-label="Menú principal"
            style={customLobbyStyle("ink") ? { "--lobby-ink": lobbyDesign.ink } as CSSProperties : undefined}
            data-custom-height={customLobbyStyle("cardHeight") || undefined}
            data-custom-columns={customLobbyStyle("columns") || undefined}
            data-custom-gap={customLobbyStyle("cardGap") || undefined}
            data-custom-card-radius={customLobbyStyle("cardRadius") || undefined}
            data-custom-mode-gap={customLobbyStyle("modeGap") || undefined}
            data-custom-name-size={customLobbyStyle("nameSize") || undefined}
            data-custom-panel={customLobbyStyle("panel") || undefined}
            data-custom-accent={customLobbyStyle("accent") || undefined}
            data-custom-ink={customLobbyStyle("ink") || undefined}
            onClickCapture={handleLobbyEditClick}
            data-p1-locked={lobbyLocked[0]} data-p2-locked={lobbyLocked[1]}
            data-mobile-step={lobbyModesOpen ? "modes" : "fighters"}
            data-all-ready={lobbyLocked[0] && (battleMode === "cpu" || lobbyLocked[1])}>
            {lobbyEditorOpen && <div className="direct-editor-toolbar" role="region" aria-label="Editor del menú">
              <div><strong>✎ EDITANDO MENÚ</strong><span>Toca un texto, un personaje o un modo para cambiarlo. Se guarda en este dispositivo.</span></div>
              <div><button type="button" onClick={() => setAdvancedEditorOpen(true)}>Más opciones</button><button type="button" onClick={() => { setEditTarget(null); setLobbyEditorOpen(false); }}>Terminar</button></div>
            </div>}
            <header className="lobby-heading">
              <div className="lobby-heading-copy">
                <h1 {...editAttrs("field", "heading", "Título principal", lobbyDesign.heading)} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyDesign.heading}</h1>
                <span className="lobby-eyebrow">{FIGHTER_ORDER.length} <span {...editAttrs("field", "eyebrow", "Texto bajo el título", lobbyDesign.eyebrow)} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyDesign.eyebrow}</span></span>
              </div>
              <div className="lobby-online-panel"><OnlineCount prominent /><button type="button" onClick={() => setOnlineOpen(true)}>JUGAR ONLINE · CÓDIGO DE 4 CIFRAS</button></div>
              <div className="lobby-prison-mark">
                <Image {...placementAttrs("logo", "prison")} className="prison-logo prison-logo-clean" src="/assets/new-fighters/prison-logo-clean.webp" width={1689} height={374} alt="PRISON" unoptimized priority />
                <span {...editAttrs("labels", "prisonTagline", "Frase bajo PRISON", lobbyLabel("prisonTagline", "LUCHA · SUPERVIVENCIA · SIN LÍMITES"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("prisonTagline", "LUCHA · SUPERVIVENCIA · SIN LÍMITES")}</span>
              </div>
            </header>
            <div className="lobby-roster" {...placementAttrs("section", "roster")}>
              <div className="roster-heading"><span {...editAttrs("labels", "rosterHeading", "Título de personajes", lobbyLabel("rosterHeading", "SELECCIONA TU PERSONAJE"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("rosterHeading", "SELECCIONA TU PERSONAJE")}</span><b {...editAttrs("labels", "rosterHint", "Frase de selección", lobbyLabel("rosterHint", "P1 / P2 · ELIGE EN LAS TARJETAS"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("rosterHint", "P1 / P2 · ELIGE EN LAS TARJETAS")}</b></div>
              <div className="lobby-slots" aria-label="Jugador que elige con la pantalla">
                <button type="button" aria-pressed={touchSlot === 0} onClick={() => setTouchSlot(0)}>ELEGIR P1 · {lobbyFighter(selected).name} {lobbyLocked[0] ? "✓ LISTO" : "ELIGIENDO"}</button>
                {battleMode === "local"
                  ? <button type="button" aria-pressed={touchSlot === 1} onClick={() => setTouchSlot(1)}>ELEGIR P2 · {lobbyFighter(localOpponent).name} {lobbyLocked[1] ? "✓ LISTO" : "ELIGIENDO"}</button>
                  : <button type="button" aria-pressed={touchSlot === 1} onClick={() => setTouchSlot(1)}>RIVAL CPU · {lobbyFighter(opponent).name}</button>}
                <button type="button" className="random-rival-button" onClick={() => {
                  const pool = FIGHTER_ORDER.filter((fighter) => fighter !== selected);
                  setLocalOpponent(pool[Math.floor(Math.random() * pool.length)]);
                }}>🎲 RIVAL ALEATORIO</button>
              </div>
              <div className="character-cards" role="group" aria-label="Selecciona en las imágenes">
                {orderedFighters.map(fighter => (
                  <button {...placementAttrs("fighterNames", fighter)} type="button" key={fighter} data-fighter={fighter} data-edit-group="fighterNames" data-edit-key={fighter} data-edit-label={`Nombre de ${FIGHTERS[fighter].name}`} data-edit-value={lobbyFighter(fighter).name}
                    className={`character-card ${fighter} ${selected === fighter ? "selected-p1" : ""} ${opponent === fighter ? "selected-p2" : ""}`}
                    aria-label={`Elegir ${lobbyFighter(fighter).name} para P${touchSlot + 1}`}
                    aria-pressed={(touchSlot === 0 ? selected : opponent) === fighter}
                    onClick={() => {
                      (touchSlot === 0 ? setSelected : setLocalOpponent)(fighter);
                      setLobbyLocked(current => current.map((value, index) => index === touchSlot ? false : value) as [boolean, boolean]);
                    }}>
                    <span className={`portrait ${fighter}`} data-custom-portrait={lobbyDesign.portraitUrls[fighter] ? "true" : undefined} style={lobbyDesign.portraitUrls[fighter] ? { "--custom-portrait": `url("${lobbyDesign.portraitUrls[fighter].replace(/"/g, "")}")` } as CSSProperties : undefined} />
                    <b>{lobbyFighter(fighter).name}</b>
                    <span className="card-player-tags">
                      {selected === fighter && <em className="tag-p1">P1 {lobbyLocked[0] ? "✓" : ""}</em>}
                      {opponent === fighter && <em className="tag-p2">{battleMode === "local" ? `P2 ${lobbyLocked[1] ? "✓" : ""}` : "CPU"}</em>}
                    </span>
                  </button>
                ))}
              </div>
              <div className="lobby-help" aria-live="polite">
                <strong>{anyLobbyLocked ? "2 · ELIGE EL MODO DE JUEGO · ✕ JUGAR" : "1 · CONFIRMA TU PERSONAJE CON ✕"}</strong>
                <span {...editAttrs("labels", "playerHelp", "Ayuda para elegir", lobbyLabel("playerHelp", "Los dos jugadores eligen en las imágenes: P1 naranja · P2 azul."))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("playerHelp", "Los dos jugadores eligen en las imágenes: P1 naranja · P2 azul.")}</span>
                <span {...editAttrs("labels", "controlHelp", "Ayuda de controles", lobbyLabel("controlHelp", "Cruceta: mover · ✕: elegir y saltar a los modos · ✕ otra vez: jugar · ○: volver"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("controlHelp", "Cruceta: mover · ✕: elegir y saltar a los modos · ✕ otra vez: jugar · ○: volver")}</span>
                <button type="button" onClick={() => { setLobbyLocked([true, true]); setLobbyModesOpen(true); }}>IR A LOS JUEGOS →</button>
              </div>
            </div>
            {(() => {
              const shown = touchSlot === 1 ? opponent : selected;
              const profile = FIGHTER_PROFILES[shown];
              const stats: [string, number][] = [["FUERZA", profile.power], ["VELOCIDAD", profile.speed], ["DEFENSA", profile.defense], ["TÉCNICA", profile.technique]];
              const tag = touchSlot === 1 ? (battleMode === "local" ? "P2" : "CPU") : "P1";
              return (
                <aside className={`fighter-showcase ${shown} ${touchSlot === 1 ? "showcase-rival" : ""}`} style={{ "--dossier-color": FIGHTERS[shown].color } as CSSProperties} aria-live="polite" aria-label={`Ficha de ${lobbyFighter(shown).name}`}>
                  <div className="showcase-tabs" role="tablist" aria-label="Ver ficha">
                    <button type="button" role="tab" aria-selected={touchSlot === 0} onClick={() => setTouchSlot(0)}>P1 · {lobbyFighter(selected).name}</button>
                    <button type="button" role="tab" aria-selected={touchSlot === 1} onClick={() => setTouchSlot(1)}>{battleMode === "local" ? "P2" : "RIVAL"} · {lobbyFighter(opponent).name}</button>
                  </div>
                  <div className="showcase-top">
                    <span className="showcase-tag">{tag}</span>
                    <div className="showcase-portrait"><span className={`portrait ${shown}`} data-custom-portrait={lobbyDesign.portraitUrls[shown] ? "true" : undefined} style={lobbyDesign.portraitUrls[shown] ? { "--custom-portrait": `url("${lobbyDesign.portraitUrls[shown].replace(/"/g, "")}")` } as CSSProperties : undefined} /></div>
                    <div className="showcase-identity">
                      <strong>{lobbyFighter(shown).name}</strong>
                      <em>{lobbyFighter(shown).title}</em>
                      <q>{profile.motto}</q>
                      <div className="showcase-stats">
                        {stats.map(([label, value]) => (
                          <div key={label}><span>{label}</span><i><b style={{ width: `${value * 20}%` }} /></i></div>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="showcase-bottom">
                    <div className="showcase-style">
                      <small>ESTILO DE LUCHA</small>
                      <strong>{profile.archetype}</strong>
                      <p>{profile.bio}</p>
                      <div className="showcase-passive"><small>HABILIDAD ÚNICA</small><b>{profile.passive.name}</b><span>{profile.passive.description}</span></div>
                    </div>
                    <div className="showcase-moves">
                      <small>MOVIMIENTOS DESTACADOS</small>
                      <span><kbd className="key-k">K</kbd>{FIGHTERS[shown].specialOne}</span>
                      <span><kbd className="key-l">L</kbd>{FIGHTERS[shown].specialTwo}</span>
                      <span><kbd className="key-super">★</kbd>SUPER · {SUPER_MOVES[shown].name}</span>
                      <span><kbd className="key-throw">S+J</kbd>AGARRE</span>
                    </div>
                  </div>
                </aside>
              );
            })()}
            <div className="lobby-games" data-modes-reordered={orderedModes.some((id, index) => id !== MODE_ORDER[index]) || undefined} {...placementAttrs("section", "games")}>
              <h2 {...editAttrs("field", "modesHeading", "Título de los modos", lobbyDesign.modesHeading)} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyDesign.modesHeading} <small {...editAttrs("field", "modesSubtitle", "Frase de los modos", lobbyDesign.modesSubtitle)} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyDesign.modesSubtitle}</small></h2>
              <div className="mode-start-actions">
                {[
                  <button key="arcade" {...editAttrs("modeNames", "arcade", "Nombre de Modo Arcade", lobbyMode("arcade", "MODO ARCADE"))} className="fight-button arcade-ladder-button" type="button" onClick={startArcade} disabled={!fightersReady && !lobbyEditorOpen}>{lobbyMode("arcade", "MODO ARCADE")} <span>♜</span><small {...editAttrs("modeSubtitles", "arcade", "Frase de Modo Arcade", lobbyModeSubtitle("arcade", "6 RIVALES SEGUIDOS · TU FINAL"))} className="mode-sub">{lobbyModeSubtitle("arcade", "6 RIVALES SEGUIDOS · TU FINAL")}</small></button>,
                  <button key="fight" {...editAttrs("modeNames", "fight", "Nombre de Modo Lucha", lobbyMode("fight", "MODO LUCHA"))} className="fight-button" type="button" onClick={() => startRound()} disabled={!fightReady && !lobbyEditorOpen} data-gamepad-default="true">{lobbyMode("fight", "MODO LUCHA")} <span>↗</span><small {...editAttrs("modeSubtitles", "fight", "Frase de Modo Lucha", lobbyModeSubtitle("fight", "PARTIDAS RÁPIDAS CONTRA LA IA O UN AMIGO"))} className="mode-sub">{lobbyModeSubtitle("fight", "PARTIDAS RÁPIDAS CONTRA LA IA O UN AMIGO")}</small></button>,
                  <button key="coop" {...editAttrs("modeNames", "coop", "Nombre de Aventura Cooperativa", lobbyMode("coop", "AVENTURA COOPERATIVA"))} className="fight-button coop-mode-button" type="button" onClick={startCoopMode} disabled={!fightersReady && !lobbyEditorOpen}>{lobbyMode("coop", "AVENTURA COOPERATIVA")} <span>∞</span><small {...editAttrs("modeSubtitles", "coop", "Frase de Aventura Cooperativa", lobbyModeSubtitle("coop", "HASTA 2 JUGADORES"))} className="mode-sub">{lobbyModeSubtitle("coop", "HASTA 2 JUGADORES")}</small></button>,
                  <button key="orbs" {...editAttrs("modeNames", "orbs", "Nombre de Rompeobjetos", lobbyMode("orbs", "MODO ROMPEOBJETOS"))} className="fight-button orb-mode-button" type="button" onClick={startOrbMode} disabled={!fightersReady && !lobbyEditorOpen}>{lobbyMode("orbs", "MODO ROMPEOBJETOS")} <span>◆</span><small {...editAttrs("modeSubtitles", "orbs", "Frase de Rompeobjetos", lobbyModeSubtitle("orbs", "DESTRUYE Y CONSIGUE PUNTOS"))} className="mode-sub">{lobbyModeSubtitle("orbs", "DESTRUYE Y CONSIGUE PUNTOS")}</small></button>,
                  <button key="central" {...editAttrs("modeNames", "central", "Nombre de Aventura Central", lobbyMode("central", "AVENTURA CENTRAL"))} className="fight-button platform-mode-button" type="button" onClick={startPlatformMode} disabled={!fightersReady && !lobbyEditorOpen}>{lobbyMode("central", "AVENTURA CENTRAL")} <span>★</span><small {...editAttrs("modeSubtitles", "central", "Frase de Aventura Central", lobbyModeSubtitle("central", "HISTORIA PRINCIPAL"))} className="mode-sub">{lobbyModeSubtitle("central", "HISTORIA PRINCIPAL")}</small></button>,
                  <button key="slug" {...editAttrs("modeNames", "slug", "Nombre de Prison Slug", lobbyMode("slug", "PRISON SLUG"))} className="fight-button prison-slug-mode-button" type="button" onClick={startPrisonSlugMode} disabled={!fightersReady && !lobbyEditorOpen}>{lobbyMode("slug", "PRISON SLUG")} <span>▶</span><small {...editAttrs("modeSubtitles", "slug", "Frase de Prison Slug", lobbyModeSubtitle("slug", "SUPERVIVENCIA EXTREMA"))} className="mode-sub">{lobbyModeSubtitle("slug", "SUPERVIVENCIA EXTREMA")}</small></button>,
                  <button key="tournament" {...editAttrs("modeNames", "tournament", "Nombre del torneo", lobbyMode("tournament", "TORNEO DE LA RIBERA"))} className="fight-button campaign-mode-button" type="button" onClick={startCampaign} disabled={!fightReady && !lobbyEditorOpen}>{lobbyMode("tournament", "TORNEO DE LA RIBERA")} <span>♛</span><small {...editAttrs("modeSubtitles", "tournament", "Frase del torneo", lobbyModeSubtitle("tournament", "COMPITE Y DEMUESTRA TU VALOR"))} className="mode-sub">{lobbyModeSubtitle("tournament", "COMPITE Y DEMUESTRA TU VALOR")}</small></button>,
                  <button key="training" {...editAttrs("modeNames", "training", "Nombre de Entrenamiento", lobbyMode("training", "ENTRENAMIENTO"))} className="fight-button training-menu-button" type="button" onClick={startTraining} disabled={!fightReady && !lobbyEditorOpen}>{lobbyMode("training", "ENTRENAMIENTO")} <span>∞</span><small {...editAttrs("modeSubtitles", "training", "Frase de Entrenamiento", lobbyModeSubtitle("training", "PRACTICA TUS MOVIMIENTOS"))} className="mode-sub">{lobbyModeSubtitle("training", "PRACTICA TUS MOVIMIENTOS")}</small></button>,
                  <button key="ranking" {...editAttrs("modeNames", "ranking", "Nombre del ranking", lobbyMode("ranking", "RANKING MUNDIAL"))} className="fight-button ranking-menu-button" type="button" onClick={() => setRankingOpen(true)}>{lobbyMode("ranking", "RANKING MUNDIAL")}<small {...editAttrs("modeSubtitles", "ranking", "Frase del ranking", lobbyModeSubtitle("ranking", "ESCALA POSICIONES EN LÍNEA"))} className="mode-sub">{lobbyModeSubtitle("ranking", "ESCALA POSICIONES EN LÍNEA")}</small></button>,
                  <button key="moves" {...editAttrs("modeNames", "moves", "Nombre de Movimientos", lobbyMode("moves", "MOVIMIENTOS"))} className="fight-button arcade-tool-button" type="button" onClick={() => setArcadeTool("moves")}>{lobbyMode("moves", "MOVIMIENTOS")}<small {...editAttrs("modeSubtitles", "moves", "Frase de Movimientos", lobbyModeSubtitle("moves", "LISTA COMPLETA DE COMBOS"))} className="mode-sub">{lobbyModeSubtitle("moves", "LISTA COMPLETA DE COMBOS")}</small></button>,
                  <button key="profile" {...editAttrs("modeNames", "profile", "Nombre de Perfil y premios", lobbyMode("profile", "PERFIL Y PREMIOS"))} className="fight-button arcade-tool-button" type="button" onClick={() => setArcadeTool("profile")}>{lobbyMode("profile", "PERFIL Y PREMIOS")}<small {...editAttrs("modeSubtitles", "profile", "Frase de Perfil y premios", lobbyModeSubtitle("profile", "LOGROS Y RECOMPENSAS"))} className="mode-sub">{lobbyModeSubtitle("profile", "LOGROS Y RECOMPENSAS")}</small></button>,
                ].sort((a, b) => orderedModes.indexOf(a.key as LobbyModeId) - orderedModes.indexOf(b.key as LobbyModeId))}
              </div>
              <div className="match-settings-heading"><span>⚙</span><div><b {...editAttrs("labels", "settings", "Título de configuración", lobbyLabel("settings", "CONFIGURACIÓN DE PARTIDA"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("settings", "CONFIGURACIÓN DE PARTIDA")}</b><small {...editAttrs("labels", "settingsSub", "Frase de configuración", lobbyLabel("settingsSub", "AJUSTA TU COMBATE"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("settingsSub", "AJUSTA TU COMBATE")}</small></div></div>
              <button {...editAttrs("labels", "controlSize", "Botón de tamaño", lobbyLabel("controlSize", "TAMAÑO DE BOTONES"))} className="control-size-button" type="button" onClick={() => setArcadeTool("controls")}><span>▣</span>{lobbyLabel("controlSize", "TAMAÑO DE BOTONES")}</button>
              <div className="battle-mode-picker" aria-label="Tipo de combate">
                <button {...editAttrs("labels", "onePlayer", "Opción de un jugador", lobbyLabel("onePlayer", "1 JUGADOR + IA"))} type="button" className={battleMode === "cpu" ? "active" : ""} onClick={() => { setBattleMode("cpu"); setTouchSlot(0); }}>{lobbyLabel("onePlayer", "1 JUGADOR + IA")}</button>
                <button {...editAttrs("labels", "twoPlayers", "Opción de dos jugadores", lobbyLabel("twoPlayers", "2 JUGADORES"))} type="button" className={battleMode === "local" ? "active" : ""} onClick={() => setBattleMode("local")}>{lobbyLabel("twoPlayers", "2 JUGADORES")}</button>
              </div>
              <div className="difficulty-picker" aria-label="Dificultad"><span {...editAttrs("labels", "difficulty", "Título de dificultad", lobbyLabel("difficulty", "DIFICULTAD"))} role={lobbyEditorOpen ? "button" : undefined} tabIndex={lobbyEditorOpen ? 0 : undefined}>{lobbyLabel("difficulty", "DIFICULTAD")}</span>
                <button {...editAttrs("labels", "easy", "Opción fácil", lobbyLabel("easy", "FÁCIL"))} type="button" className={difficulty === "easy" ? "active" : ""} onClick={() => chooseDifficulty("easy")}>{lobbyLabel("easy", "FÁCIL")}</button>
                <button {...editAttrs("labels", "normal", "Opción normal", lobbyLabel("normal", "NORMAL"))} type="button" className={difficulty === "normal" ? "active" : ""} onClick={() => chooseDifficulty("normal")}>{lobbyLabel("normal", "NORMAL")}</button>
                <button {...editAttrs("labels", "hard", "Opción difícil", lobbyLabel("hard", "DIFÍCIL"))} type="button" className={difficulty === "hard" ? "active" : ""} onClick={() => chooseDifficulty("hard")}>{lobbyLabel("hard", "DIFÍCIL")}</button>
              </div>
              <div className="ai-style-picker" aria-label="Estilo CPU"><span>CPU</span>
                {(["balanced", "aggressive", "defensive"] as const).map((style, index) => <button {...editAttrs("labels", `cpu-${style}`, `Estilo CPU ${["equilibrada", "agresiva", "defensiva"][index]}`, lobbyLabel(`cpu-${style}`, ["EQUILIBRADA", "AGRESIVA", "DEFENSIVA"][index]))} key={style} type="button" className={aiStyle === style ? "active" : ""} onClick={() => chooseAiStyle(style)}>{lobbyLabel(`cpu-${style}`, ["EQUILIBRADA", "AGRESIVA", "DEFENSIVA"][index])}</button>)}
              </div>
              <small className="lobby-status">{fightReady ? `${gamepadCount} MANDOS · Lucha y cooperativo: hasta 2 jugadores` : "Preparando imágenes de los luchadores…"}</small>
            </div>
            <div className="lobby-footer-bar" aria-label="Controles del selector">
              <span>✕ CONFIRMAR / SELECCIONAR</span><span>○ ATRÁS</span><span>□ CAMBIAR LUCHADOR</span><span>← → NAVEGAR</span>
              <small>{GAME_TITLE} · {GAME_VERSION} · {GAME_EDITION}</small>
            </div>
          </div>
        )}
        {/* Outside the menu panel: its backdrop blur would pin a fixed button to the panel's end instead of the screen. */}
        {game.phase === "select" && <LobbyJump atModes={lobbyModesOpen} onChange={(showModes) => { setLobbyModesOpen(showModes); if (!showModes) setLobbyLocked([false, false]); window.scrollTo({ top: 0 }); }} />}

        {game.phase === "select" && lobbyEditorOpen && advancedEditorOpen && <LobbyEditor
          value={lobbyDesign}
          onChange={setLobbyDesign}
          onClose={() => setAdvancedEditorOpen(false)}
          onReset={() => { if (window.confirm("¿Restablecer todos los cambios del menú en este dispositivo?")) setLobbyDesign(DEFAULT_LOBBY_DESIGN); }}
          fighters={FIGHTER_ORDER.map((id) => ({ id, name: FIGHTERS[id].name, title: FIGHTERS[id].title }))}
          modes={[
            ["arcade", "MODO ARCADE"], ["fight", "MODO LUCHA"], ["coop", "AVENTURA COOPERATIVA"], ["orbs", "MODO ROMPEOBJETOS"], ["central", "AVENTURA CENTRAL"], ["slug", "PRISON SLUG"], ["tournament", "TORNEO DE LA RIBERA"], ["training", "ENTRENAMIENTO"], ["ranking", "RANKING MUNDIAL"], ["moves", "MOVIMIENTOS"], ["profile", "PERFIL Y PREMIOS"],
          ].map(([id, name]) => ({ id, name }))}
        />}

        {game.phase === "select" && lobbyEditorOpen && editTarget && <form className="direct-text-editor" role="dialog" aria-label="Editar texto" onSubmit={(event) => { event.preventDefault(); saveDirectEdit(); }}>
          <label htmlFor="direct-edit-text">{editTarget.label}</label>
          <input ref={editInputRef} id="direct-edit-text" value={editDraft} maxLength={160} onChange={(event) => setEditDraft(event.target.value)} />
          <div><button type="button" onClick={() => setEditTarget(null)}>Cancelar</button><button type="submit">Guardar texto</button></div>
        </form>}

        {game.phase === "select" && editorPinOpen && <div className="editor-pin-backdrop" role="dialog" aria-modal="true" aria-label="PIN del editor">
          <form className="editor-pin-panel" onSubmit={(event) => { event.preventDefault(); if (editorPin === "9030") { setEditorPinOpen(false); setReadyFramePair(""); setLobbyEditorOpen(true); } else { setEditorPinError(true); setEditorPin(""); } }}>
            <small>ZONA DE EDICIÓN</small><h2>INTRODUCE EL PIN</h2><p>Introduce el PIN para editar este menú.</p>
            <input inputMode="numeric" pattern="[0-9]*" maxLength={8} type="password" value={editorPin} onChange={event => { setEditorPin(event.target.value.replace(/\D/g, "")); setEditorPinError(false); }} aria-label="PIN del editor" />
            {editorPinError && <b className="editor-pin-error">PIN INCORRECTO</b>}
            <div><button type="button" onClick={() => setEditorPinOpen(false)}>CANCELAR</button><button type="submit">ENTRAR AL EDITOR</button></div>
          </form>
        </div>}

        {game.phase === "select" && arcadeTool && (
          <div className="arcade-tools-overlay" role="dialog" aria-modal="true" aria-label={arcadeTool === "moves" ? "Guía de movimientos" : arcadeTool === "profile" ? "Perfil y premios" : "Tamaño de controles"}>
            <div className="arcade-tools-panel">
              {arcadeTool === "moves" && <>
                <small>GUÍA DE {playerData.name}</small>
                <h2>MOVIMIENTOS</h2>
                <div className="move-guide-grid">
                  <b>ANDAR</b><span>Cruceta o joystick</span>
                  <b>SALTAR</b><span>Botón configurado como SALTO</span>
                  <b>PUÑO / PATADA</b><span>Alterna ambos golpes tras acertar para encadenarlos más rápido</span>
                  <b>{playerData.specialOne}</b><span>Sin recarga · ESPECIAL 1</span>
                  <b>{playerData.specialTwo}</b><span>Sin recarga · ESPECIAL 2</span>
                  <b>SUPER · {SUPER_MOVES[selected].name}</b><span>{SUPER_MOVES[selected].description}. Llena la barra SUPER golpeando y recibiendo golpes; con la barra llena, ESPECIAL 2 lo lanza</span>
                  <b>BARRIDA / PUÑO BAJO</b><span>Agáchate y pulsa patada para tirar al rival al suelo, o puño para golpear a un rival agachado</span>
                  <b>AGARRE</b><span>Mantén bloqueo y pulsa puño cerca del rival: rompe su guardia y lo tira al suelo</span>
                  <b>HABILIDAD · {FIGHTER_PROFILES[selected].passive.name}</b><span>{FIGHTER_PROFILES[selected].passive.description}</span>
                  <b>ESQUIVA</b><span>Mantén bloqueo y pulsa una dirección</span>
                  <b>BLOQUEO PERFECTO</b><span>Bloquea justo antes del impacto: no recibes daño y cargas mucha barra</span>
                  <b>CONTRAATAQUE</b><span>Golpea al rival mientras ataca para hacer daño extra</span>
                </div>
              </>}
              {arcadeTool === "profile" && <>
                <small>PERFIL PERSONAL</small>
                <h2>NIVEL {1 + progress.fights + progress.adventures * 2 + progress.orbs}</h2>
                <div className="profile-stats-grid">
                  <span><b>{progress.fights}</b> VICTORIAS</span><span><b>{progress.losses ?? 0}</b> DERROTAS</span><span><b>×{progress.bestCombo}</b> MEJOR COMBO</span><span><b>{progress.trainingSessions ?? 0}</b> ENTRENAMIENTOS</span>
                  {FIGHTER_ORDER.map((fighter) => <span key={fighter}><b>{progress.winsByFighter?.[fighter] ?? 0}</b> {FIGHTERS[fighter].name}</span>)}
                </div>
                <h3>ESTILO DESBLOQUEABLE</h3>
                <div className="style-picker">
                  <button type="button" className={fighterStyle === "classic" ? "active" : ""} onClick={() => chooseFighterStyle("classic")}>CLÁSICO</button>
                  <button type="button" disabled={progress.fights < 3} className={fighterStyle === "neon" ? "active" : ""} onClick={() => chooseFighterStyle("neon")}>NEÓN · {progress.fights >= 3 ? "LISTO" : "3 VICTORIAS"}</button>
                  <button type="button" disabled={(progress.crowns ?? 0) < 1} className={fighterStyle === "gold" ? "active" : ""} onClick={() => chooseFighterStyle("gold")}>ORO · {(progress.crowns ?? 0) >= 1 ? "LISTO" : "1 CORONA"}</button>
                </div>
              </>}
              {arcadeTool === "controls" && <>
                <small>IPAD + PROYECTOR</small>
                <h2>TAMAÑO DE BOTONES</h2>
                <p>Los botones de dirección y ataque mantienen más separación para evitar pulsaciones equivocadas.</p>
                <div className="control-size-picker">
                  <button type="button" className={controlSize === "large" ? "active" : ""} onClick={() => chooseControlSize("large")}>GRANDES</button>
                  <button type="button" className={controlSize === "xl" ? "active" : ""} onClick={() => chooseControlSize("xl")}>EXTRAGRANDES</button>
                </div>
              </>}
              <button className="secondary-button arcade-tools-close" type="button" onClick={() => setArcadeTool(null)} data-gamepad-default="true">VOLVER</button>
            </div>
          </div>
        )}

        {trainingMode && game.phase === "fight" && <div className="training-badge" role="group" aria-label="Postura del rival de entrenamiento">
          <span>RIVAL</span>
          {(["idle", "block", "crouch"] as const).map(stance => (
            <button key={stance} type="button" aria-pressed={practiceStance === stance} onClick={() => setPracticeStance(stance)}>
              {stance === "idle" ? "QUIETO" : stance === "block" ? "BLOQUEO" : "AGACHADO"}
            </button>
          ))}
        </div>}

        {campaignStep > 0 && (
          <div className="campaign-ribbon" aria-live="polite">
            <b>TORNEO DE LA RIBERA</b>
            <span className={campaignStep >= 1 ? "done" : ""}>1 LUCHA</span><i>›</i>
            <span className={campaignStep >= 2 ? "done" : ""}>2 OBJETOS</span><i>›</i>
            <span className={campaignStep >= 3 ? "done" : ""}>3 AVENTURA</span><i>›</i>
            <span className={campaignStep >= 4 ? "done" : ""}>4 JEFE</span>
            <strong>{String(campaignScore).padStart(6, "0")} PTS</strong>
          </div>
        )}

        {game.phase === "orbs" && (
          <OrbMode fighter={selected} fighterName={playerData.name} soundOn={soundOn} difficulty={modeDifficulty} campaign={campaignStep === 2} onDefeat={(score) => setPendingRanking({ mode: "tournament", score: campaignScore + score })} onComplete={campaignStep === 2 ? finishCampaignOrbs : (modeScore, completed = true) => { const score = modeScore ?? 0; if (completed) awardProgress("orbs", score); setPendingRanking({ mode: "orbs", score }); }} onExit={resetToSelect} />
        )}

        {game.phase === "platform" && (
          <PlatformMode fighter={selected} fighterName={playerData.name} soundOn={soundOn} difficulty={modeDifficulty} campaign={campaignStep === 3} onDefeat={(score) => setPendingRanking({ mode: "tournament", score: campaignScore + score })} onComplete={campaignStep === 3 ? finishCampaignAdventure : (modeScore, completed = true) => { const score = modeScore ?? 0; if (completed) awardProgress("adventures", score); setPendingRanking({ mode: "adventure", score }); }} onExit={resetToSelect} />
        )}

        {game.phase === "coop" && (
          <CoopMode playerOne={coopPlayerOne} playerTwo={coopPlayerTwo} aiPlayerTwo={coopHumanPlayers === 1} soundOn={soundOn} difficulty={modeDifficulty} onComplete={(modeScore, completed = true) => { const score = modeScore ?? 0; if (completed) awardProgress("adventures", score); setPendingRanking({ mode: "coop", score }); }} onExit={resetToSelect} />
        )}

        {game.phase === "prison-slug" && <PrisonSlugMode fighter={selected} onComplete={(score) => setPendingRanking({ mode: "slug", score })} onExit={resetToSelect} />}

        {game.phase === "campaign-final" && (
          <div className={`campaign-final boss-phase-${bossPhase} ending-${selected} ${bossHealth <= 0 ? "won" : ""} ${bossWarning ? "boss-warning" : ""} flash-${finalFlash % 2}`} aria-label="Jefe final del Torneo de La Ribera">
            <ArcadeCrowd mode="fight" seed={stageIndex + bossPhase} phase={bossHealth <= 0 ? "won" : "playing"} react={bossWarning} />
            <div className="final-player-hud"><small>{playerData.name}</small><div><span style={{ width: `${game.playerHealth}%` }} /></div><b>{game.playerHealth}%</b></div>
            <div className="final-hud"><small>JEFE FINAL · FASE {bossPhase}/3 · LA BESTIA DEL RUIDO</small><div><span style={{ width: `${bossHealth / CAMPAIGN_BOSS_MAX_HEALTH * 100}%` }} /></div><b>{bossHealth > 0 ? `${bossHealth}/${CAMPAIGN_BOSS_MAX_HEALTH}` : "DERROTADO"}</b></div>
            <div className={`final-boss attack-${bossAttack % 3}`}>
              <span className="boss-core">♛</span><i /><i /><i />
              {Array.from({ length: 3 }, (_, index) => <span className={`final-boss-bottle bottle-${index + 1}`} key={index}><Image src="/assets/platform-water-bottle-enemy.webp" alt="" width={72} height={136} unoptimized /></span>)}
            </div>
            <div className={`final-hero ${selected} ${bossDodging ? "dodging" : ""} ${bossPlayerHit ? "damaged" : ""}`}>
              <span className="dance-floor-ring" /><span className={`result-dancer-art ${selected}`} />
              {bossHealth <= 0 && <><i className="dance-note dance-note-one">♪</i><i className="dance-note dance-note-two">♫</i><i className="dance-note dance-note-three">★</i><i className="dance-note dance-note-four">♥</i><i className="dance-note dance-note-five">✦</i></>}
            </div>
            {bossHealth > 0 && game.playerHealth > 0 ? (
              <>
                <div className="final-copy"><small>ÚLTIMA PRUEBA</small><h2>¡ROMPE EL<br />ALTAVOZ!</h2><p>Esquiva las botellas cuando aparezca la alerta y contraataca.</p></div>
                <div className="final-controls"><button type="button" className={`dodge ${bossDodgeReady ? "ready" : "charging"}`} onPointerDown={(event) => beginTouch(event, dodgeCampaignBoss)}>S<small>{bossDodgeReady ? "ESQUIVA" : "RECARGA"}</small></button><button type="button" onPointerDown={(event) => beginTouch(event, () => hitCampaignBoss(false))}>J<small>GOLPE</small></button><button type="button" className={`ultimate ${ultimateCharge < 100 ? "charging" : "ready"}`} onPointerDown={(event) => beginTouch(event, () => hitCampaignBoss(true))}>K<small>{ultimateCharge < 100 ? `CARGA ${ultimateCharge}%` : "¡DEFINITIVO!"}</small></button></div>
              </>
            ) : bossHealth <= 0 ? (
              <div className="campaign-champion" aria-live="assertive"><small>TORNEO DE LA RIBERA COMPLETADO · +1 CORONA</small><h2>{FIGHTER_PROFILES[selected].endingTitle[0]}<br />{FIGHTER_PROFILES[selected].endingTitle[1]}</h2><p>{FIGHTER_PROFILES[selected].endingText}</p><strong>{String(campaignScore).padStart(6, "0")} PUNTOS · {game.playerHealth >= 60 ? "★★★" : "★★"}</strong><button type="button" className="fight-button" onClick={resetToSelect}>VOLVER AL MENÚ</button></div>
            ) : (
              <div className="campaign-champion lost" aria-live="assertive"><small>LA BESTIA SIGUE EN PIE</small><h2>¡INTÉNTALO<br />DE NUEVO!</h2><p>Has llegado hasta el jefe final con {campaignScore} puntos.</p><button type="button" className="fight-button" onClick={retryCampaignBoss}>REPETIR JEFE</button><button type="button" className="secondary-button" onClick={resetToSelect}>VOLVER AL MENÚ</button></div>
            )}
          </div>
        )}

        {vsScreen && game.phase === "intro" && (
          <div key={`vs-${vsScreen.id}`} className="vs-screen" aria-live="assertive">
            {([["player", selected], ["cpu", opponent]] as [Side, FighterId][]).map(([side, fighter]) => (
              <div key={side} className={`vs-side vs-${side}`} style={{ "--vs-color": FIGHTERS[fighter].color } as CSSProperties}>
                <span className={`vs-portrait portrait ${fighter}`} />
                <div className="vs-name">
                  <small>{side === "player" ? "JUGADOR 1" : battleMode === "local" ? "JUGADOR 2" : arcadeRun ? `RIVAL ${arcadeRun.index + 1} / ${arcadeRun.rivals.length}` : "CPU"}</small>
                  <strong>{FIGHTERS[fighter].name}</strong>
                  <em>{FIGHTERS[fighter].title}</em>
                  <q>{FIGHTER_PROFILES[fighter].motto}</q>
                </div>
              </div>
            ))}
            <b className="vs-mark">VS</b>
            <span className="vs-stage">{arcadeRun ? `ARCADE · COMBATE ${arcadeRun.index + 1}${arcadeRun.index === arcadeRun.rivals.length - 1 ? " · JEFE FINAL" : ""} · ` : ""}{stage.name}</span>
          </div>
        )}

        {((game.phase === "intro" || game.phase === "ko") || (game.phase === "campaign-final" && roundCall)) && <div key={roundCall} className={`round-call ${game.phase === "ko" ? `ko-call end-${roundEndKind}` : ""} ${game.phase === "ko" && roundCall === "PREPARA EL SIGUIENTE ASALTO" ? "waiting-call" : ""} ${game.phase === "campaign-final" ? "boss-phase-call" : ""}`} aria-live="assertive">{roundCall}</div>}

        {paused && <div className={`pause-layer ${resumeCountdown ? "resuming" : ""}`}><ArcadeCrowd mode="fight" seed={stageIndex + roundNumber} phase="paused" /><span>{resumeCountdown || "PAUSA"}</span><small>{resumeCountdown ? "PREPÁRATE · EL COMBATE CONTINÚA" : "PULSA ESC, P O START PARA CONTINUAR"}</small>{!resumeCountdown && <><button type="button" className="fight-button" onClick={resumeGame} data-gamepad-default="true">CONTINUAR</button><button type="button" className="secondary-button" onClick={resetToSelect}>VOLVER AL MENÚ</button>
          <div className="pause-moves" aria-label={`Movimientos de ${playerData.name}`}>
            <h3>{playerData.name} · MOVIMIENTOS</h3>
            <ul>
              <li><kbd>J</kbd> PUÑO <kbd>H</kbd> PATADA</li>
              <li><kbd>K</kbd> {playerData.specialOne}</li>
              <li><kbd>L</kbd> {playerData.specialTwo}</li>
              <li><kbd>L</kbd> CON BARRA LLENA · SUPER {SUPER_ANIM[selected]?.name ?? SUPER_MOVES[selected].name}</li>
              <li><kbd>S + J</kbd> AGARRE <kbd>C + H</kbd> BARRIDA <kbd>C + J</kbd> PUÑO BAJO</li>
              <li><kbd>S + A/D</kbd> ESQUIVA <kbd>A/D ×2</kbd> DASH <kbd>W</kbd> SALTO</li>
              <li className="pause-passive"><b>{FIGHTER_PROFILES[selected].passive.name}</b> · {FIGHTER_PROFILES[selected].passive.description}</li>
            </ul>
          </div></>}</div>}

        {game.phase === "fight" && <button className="pause-button" type="button" onClick={pauseFight}>Ⅱ <small>PAUSA</small></button>}

        {game.phase === "over" && (
          <div className="modal-layer result-screen" aria-live="assertive">
            <ArcadeCrowd mode="fight" seed={stageIndex + roundNumber} phase="won" react />
            {game.winner !== "draw" && (
              <div className={`result-celebration referee-${game.winner}`}>
                <div className={`result-dancer ${game.winner === "player" ? selected : opponent}`} aria-label={`${winnerName} bailando`} role="img">
                  <span className="dance-floor-ring" /><span className={`result-dancer-art ${game.winner === "player" ? selected : opponent}`} />
                  <i className="dance-note dance-note-one">♪</i><i className="dance-note dance-note-two">♫</i><i className="dance-note dance-note-three">★</i><i className="dance-note dance-note-four">♥</i><i className="dance-note dance-note-five">✦</i>
                </div>
                <div className={`result-dancer compact result-loser ${game.winner === "player" ? opponent : selected}`} aria-label={`${game.winner === "player" ? cpuData.name : playerData.name}, luchador derrotado`} role="img">
                  <span className={`result-dancer-art ${game.winner === "player" ? opponent : selected}`} />
                </div>
                <div className="result-referee-celebration" aria-label={`El árbitro celebrando con ${winnerName}`} role="img">
                  <span className="result-referee-art" />
                  <b>¡CAMPEÓN!</b>
                  <i>★</i><i>♫</i>
                </div>
              </div>
            )}
            <span className="eyebrow">RESULTADO FINAL · {roundWins.player}–{roundWins.cpu}</span>
            <h2>{game.winner === "draw" ? "EMPATE" : `${winnerName} GANA`}</h2>
            <p>{game.winner === "player" ? "¡Central ruge contigo!" : game.winner === "draw" ? "Central pide la revancha." : battleMode === "local" ? "¡El jugador 2 se lleva esta ronda!" : "La máquina se lleva esta ronda."}</p>
            {game.winner !== "draw" && game.winner && <blockquote className="win-quote">«{pickWinQuote(game.winner === "player" ? selected : opponent, roundWins.player * 7 + roundWins.cpu * 3 + matchStats.hits)}»<cite>— {winnerName}</cite></blockquote>}
            <div className="match-stats" aria-label="Estadísticas del combate">
              <span><b>{matchStats.hits}</b>GOLPES</span>
              <span><b>{matchStats.damage}</b>DAÑO</span>
              <span><b>×{matchStats.maxCombo}</b>MEJOR COMBO</span>
              <span><b>{matchStats.specials}</b>ESPECIALES</span>
              <span><b>{matchStats.supers}</b>SUPERS</span>
              <span><b>{matchStats.perfectGuards}</b>BLOQ. PERFECTOS</span>
              {matchStats.perfectRounds > 0 && <span className="perfect-stat"><b>{matchStats.perfectRounds}</b>PERFECT</span>}
            </div>
            {arcadeRun ? (
              <div className={`arcade-panel arcade-${arcadeRun.status}`}>
                <div className="arcade-ladder" aria-label="Progreso del modo arcade">
                  {arcadeRun.rivals.map((rival, index) => (
                    <span key={rival} className={`arcade-rung ${index < arcadeRun.index || (index === arcadeRun.index && (arcadeRun.status === "between" || arcadeRun.status === "cleared")) ? "beaten" : index === arcadeRun.index ? "current" : "upcoming"} ${index === arcadeRun.rivals.length - 1 ? "boss" : ""}`}>
                      <i className={`portrait ${rival}`} /><b>{index === arcadeRun.rivals.length - 1 ? "JEFE" : index + 1}</b>
                    </span>
                  ))}
                </div>
                <strong className="arcade-score">{String(arcadeRun.score).padStart(7, "0")} PTS{arcadeRun.lastScore ? <small> +{arcadeRun.lastScore}</small> : null}</strong>
                {arcadeRun.status === "between" && (
                  <div className="result-actions">
                    <button className="fight-button" type="button" onClick={nextArcadeFight} data-gamepad-default="true">SIGUIENTE: {FIGHTERS[arcadeRun.rivals[arcadeRun.index + 1]].name} ▶</button>
                    <button className="secondary-button" type="button" onClick={resetToSelect}>ABANDONAR</button>
                  </div>
                )}
                {arcadeRun.status === "lost" && (
                  <div className="result-actions">
                    {arcadeRun.continues > 0 && <button className="fight-button" type="button" onClick={continueArcade} data-gamepad-default="true">CONTINUAR · QUEDAN {arcadeRun.continues}</button>}
                    <button className="secondary-button" type="button" onClick={resetToSelect}>{arcadeRun.continues > 0 ? "ABANDONAR" : "FIN DE LA PARTIDA"}</button>
                  </div>
                )}
                {arcadeRun.status === "cleared" && (
                  <div className="arcade-ending">
                    <small>MODO ARCADE COMPLETADO · +1 CORONA</small>
                    <h3>{FIGHTER_PROFILES[selected].endingTitle[0]} {FIGHTER_PROFILES[selected].endingTitle[1]}</h3>
                    <p>{FIGHTER_PROFILES[selected].endingText}</p>
                    <div className="result-actions"><button className="fight-button" type="button" onClick={resetToSelect} data-gamepad-default="true">VOLVER AL MENÚ</button></div>
                  </div>
                )}
              </div>
            ) : (
              <div className="result-actions">
                <button className="fight-button" type="button" onClick={() => startRound()}>REVANCHA</button>
                <button className="secondary-button" type="button" onClick={resetToSelect}>CAMBIAR LUCHADOR</button>
              </div>
            )}
          </div>
        )}

        {(rankingOpen || pendingRanking) && (
          <Leaderboard
            key={pendingRanking ? `${pendingRanking.mode}-${pendingRanking.score}` : "browse"}
            initialMode={pendingRanking?.mode ?? "fight"}
            score={pendingRanking?.score}
            fighter={selected}
            onClose={() => { setRankingOpen(false); setPendingRanking(null); }}
          />
        )}

        {(game.phase === "fight" || game.phase === "intro" || game.phase === "ko") && (
          <div className={`touch-controls ${game.phase === "fight" ? "" : "touch-controls-waiting"}`} aria-label={game.phase === "fight" ? "Controles táctiles" : "Controles táctiles · espera al siguiente asalto"} aria-disabled={game.phase !== "fight"}>
            <div className="touch-joystick-wrap">
              <div ref={playerJoystickRef} className="touch-joystick" role="group" aria-label="Joystick: mover, saltar y agacharse" onPointerDown={(event) => beginJoystick("player", event)}>
                <span className="touch-joystick-arrows" aria-hidden="true"><i className="up">↑</i><i className="left">←</i><i className="right">→</i><i className="down">↓</i></span>
                <span className="touch-joystick-stick" style={{ transform: `translate(${joystickVector.player.x * 31}px, ${joystickVector.player.y * 31}px)` }} aria-hidden="true" />
              </div>
              <small className="touch-joystick-label">MOVER · ↑ SALTO · ↓ AGACHAR</small>
            </div>
            <div className="touch-actions touch-actions-redesign">
              <button type="button" className="touch-block" onPointerDown={(event) => beginTouchGuard("player", event)} aria-label="Bloquear">◆<small>BLOQUEO</small></button>
              <button type="button" className="touch-hit" onPointerDown={(event) => beginTouch(event, () => performAttack("player", 0, "punch"))} aria-label="Dar un puñetazo"><span>J</span><small>PUÑO</small></button>
              <button type="button" className="touch-kick" onPointerDown={(event) => beginTouch(event, () => performAttack("player", 0, "kick"))} aria-label="Dar una patada"><span>H</span><small>PATADA</small></button>
              <button type="button" className="touch-special-one" onPointerDown={(event) => beginTouch(event, () => performAttack("player", 1))} aria-label={playerData.specialOne}><span>K</span><small>{SHORT_SPECIALS[selected][0]}</small></button>
              <button type="button" className={`touch-special-two ${superMeter.player >= SUPER_MAX ? "super-ready" : ""}`} onPointerDown={(event) => beginTouch(event, () => performAttack("player", 2))} aria-label={superMeter.player >= SUPER_MAX ? `Super de ${playerData.name}` : playerData.specialTwo}><span>L</span><small>{superMeter.player >= SUPER_MAX ? "¡SUPER!" : SHORT_SPECIALS[selected][1]}</small></button>
            </div>
          </div>
        )}

        {(game.phase === "fight" || game.phase === "intro" || game.phase === "ko") && battleMode === "local" && (
          <div className={`touch-controls touch-controls-p2 ${game.phase === "fight" ? "" : "touch-controls-waiting"}`} aria-label={game.phase === "fight" ? "Controles táctiles del jugador dos" : "Controles táctiles del jugador dos · espera al siguiente asalto"} aria-disabled={game.phase !== "fight"}>
            <div className="touch-joystick-wrap">
              <div ref={cpuJoystickRef} className="touch-joystick" role="group" aria-label="Joystick del jugador dos" onPointerDown={(event) => beginJoystick("cpu", event)}>
                <span className="touch-joystick-arrows" aria-hidden="true"><i className="up">↑</i><i className="left">←</i><i className="right">→</i><i className="down">↓</i></span>
                <span className="touch-joystick-stick" style={{ transform: `translate(${joystickVector.cpu.x * 31}px, ${joystickVector.cpu.y * 31}px)` }} aria-hidden="true" />
              </div>
              <small className="touch-joystick-label">P2 · MOVER / SALTAR / AGACHAR</small>
            </div>
            <div className="touch-actions touch-actions-p2 touch-actions-redesign">
              <button type="button" className="touch-block" onPointerDown={(event) => beginTouchGuard("cpu", event)}>◆<small>BLOQUEO</small></button>
              <button type="button" className="touch-hit" onPointerDown={(event) => beginTouch(event, () => performAttack("cpu", 0, "punch"))}><span>1</span><small>PUÑO</small></button>
              <button type="button" className="touch-kick" onPointerDown={(event) => beginTouch(event, () => performAttack("cpu", 0, "kick"))}><span>2</span><small>PATADA</small></button>
              <button type="button" className="touch-special-one" onPointerDown={(event) => beginTouch(event, () => performAttack("cpu", 1))}><span>3</span><small>{SHORT_SPECIALS[opponent][0]}</small></button>
              <button type="button" className={`touch-special-two ${superMeter.cpu >= SUPER_MAX ? "super-ready" : ""}`} onPointerDown={(event) => beginTouch(event, () => performAttack("cpu", 2))}><span>4</span><small>{superMeter.cpu >= SUPER_MAX ? "¡SUPER!" : SHORT_SPECIALS[opponent][1]}</small></button>
            </div>
          </div>
        )}
      </section>

      <section className="below-arena" aria-label="Escenarios y controles">
        <div className="stage-selector">
          <span className="section-label">FONDOS AUTOMÁTICOS</span>
          <span className="rotation-note">CAMBIO CADA 7 SEGUNDOS</span>
          <div className="scene-dots" role="tablist" aria-label="Fondos de Central y La Fábrica">
            {STAGES.map((item, index) => (
              <button
                type="button"
                key={item.id}
                className={stageIndex === index ? "active" : ""}
                onClick={() => setStageIndex(index)}
                role="tab"
                aria-selected={stageIndex === index}
                aria-label={`Mostrar ${item.name}`}
                title={item.name}
              >
                {String(index + 1).padStart(2, "0")}
              </button>
            ))}
          </div>
        </div>
        <div className="control-guide">
          <span className="section-label">CONTROLES</span>
          {game.phase === "orbs" ? (
            <>
              <div><kbd>A</kbd><kbd>D</kbd><span>MOVER</span></div>
              <div><kbd>ESPACIO</kbd><span>DISPARAR</span></div>
              <div><kbd>J</kbd><kbd>K</kbd><span>DISPARAR</span></div>
              <div><kbd>ESC</kbd><span>SALIR</span></div>
            </>
          ) : game.phase === "platform" ? (
            <>
              <div><kbd>A</kbd><kbd>D</kbd><span>MOVER</span></div>
              <div><kbd>W</kbd><kbd>ESPACIO</kbd><span>SALTAR</span></div>
              <div><kbd>J</kbd><kbd>K</kbd><span>ATACAR</span></div>
              <div><kbd>ESC</kbd><span>SALIR</span></div>
            </>
          ) : game.phase === "coop" ? (
            <>
              <div><kbd>A/D/W</kbd><kbd>J/K</kbd><span>{FIGHTERS[coopPlayerOne].name}</span></div>
              <div><kbd>←/→/↑</kbd><kbd>1/3</kbd><span>{FIGHTERS[coopPlayerTwo].name}</span></div>
              <div><kbd>F</kbd><span>REMIX COMBINADO</span></div>
              <div><kbd>ESC</kbd><span>SALIR</span></div>
            </>
          ) : (
            <>
              <div><kbd>A/D ×2</kbd><span>MOVER · DASH</span></div>
              <div><kbd>W</kbd><span>SALTAR</span></div>
              <div><kbd>C</kbd><span>AGACHAR</span></div>
              <div><kbd>J</kbd><span>PUÑO</span></div>
              <div><kbd>H</kbd><span>PATADA</span></div>
              <div><kbd>K</kbd><span>{SHORT_SPECIALS[selected][0]}</span></div>
              <div><kbd>L</kbd><span>{SHORT_SPECIALS[selected][1]} · SUPER CON BARRA LLENA</span></div>
              <div><kbd>S + A/D</kbd><span>BLOQUEAR · ESQUIVAR</span></div>
              <div><kbd>S + J</kbd><span>AGARRE</span></div>
            </>
          )}
        </div>
      </section>

      <footer>
        <p>HECHO CON RITMO EN CENTRAL · VALÈNCIA</p>
        <span>EDICIÓN ARCADE 2026</span>
      </footer>
    </main>
  );
}
