import type { ClueType, PartialClueType, GameMode, Mechanics, TeamColor } from "./game.rules";

export type { TeamColor } from "./game.rules";

export type Role = "leader" | "player";
export type Phase = "lobby" | "clue" | "guess" | "ended";
export type CardKind = TeamColor | "witness" | "trap" | "double";
// "assassin" and "last" belong to games saved before Traps stopped eliminating squads
// "round" ends a round of a tournament that goes on; "turns" and "shadow" are the Co-op and Solo defeats
export type EndReason =
  | "words"
  | "assassin"
  | "last"
  | "abandoned"
  | "round"
  | "turns"
  | "shadow";

export interface Elimination {
  team: TeamColor;
  // the assassin card that knocked the team out; null when it fell apart
  cardId: number | null;
  userId: number | null;
}

export interface PlayerState {
  id: number;
  username: string;
  color: string;
  avatar: string | null;
  team: TeamColor | null;
  role: Role | null;
  online: boolean;
  ready: boolean;
  joinedAt: number;
  /** shown next to the nick: Agent rank and the supporter badge (set when joining) */
  badges?: { rank: string; supporter: boolean };
}

export interface CardState {
  id: number;
  texts: { l: number; t: string }[];
  kind: CardKind;
  revealed: boolean;
  /** a word of its team: the first one guessed under a clue earns one more clue */
  safe?: boolean;
  /** shown in this language until opened */
  cipher?: { lang: number; code: string };
  /** Double agent: the squad that opened it first (the card stays closed) */
  doubleSeen?: TeamColor;
  /** Double agent: the squad that turned it by opening it a second time */
  claimedBy?: TeamColor;
}

export interface Clue {
  team: TeamColor;
  text: string;
  count: number;
  userId: number;
  at: number;
  // own cards found under this clue, and whether the turn ended on a wrong card
  guessed: number;
  miss: boolean;
  /** stage B: kind of cipher, the handler's bet, tries allowed and used */
  type?: ClueType;
  bet?: boolean;
  tries?: number;
  opened?: number;
  /** a Trap was hit under this clue (burns the bet) */
  trapped?: boolean;
  /** the bet has been paid out */
  settled?: boolean;
}

export interface LanguageInfo {
  id: number;
  lang: string;
  language: string;
}

export interface RoomSettings {
  countWords: number;
  categoryWords: number;
  categoryTexts: { l: number; t: string }[];
  languageWords: LanguageInfo;
  translationWords: LanguageInfo | null;
  translationCard: boolean;
  closeRoom: boolean;
  password: string | null;
  timeForStart: number;
  timeForBreak: number;
  timeForRound: number;
  timeForGuess: number;
  teamsCount: number;
  mode: GameMode;
  modeParams: Record<string, unknown>;
  mechanics: Mechanics;
}

export interface SeatRequest {
  userId: number;
  team: TeamColor | null;
  at: number;
}

export interface SettingChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface TournamentRound {
  round: number;
  winner: TeamColor | null;
  /** squads from first to last place */
  places: TeamColor[];
  place: Partial<Record<TeamColor, number>>;
  bonus: Partial<Record<TeamColor, number>>;
  total: Partial<Record<TeamColor, number>>;
}

/** Running totals of a Tournament; absent in the other modes. */
export interface TournamentState {
  round: number;
  rounds: number;
  points: Partial<Record<TeamColor, number>>;
  turns: Partial<Record<TeamColor, number>>;
  /** this round's bonuses and penalties (bets, interceptions, Traps) */
  roundBonus: Partial<Record<TeamColor, number>>;
  roundTurns: Partial<Record<TeamColor, number>>;
  history: TournamentRound[];
}

/** Turns used and allowed in the Co-op mode. */
export interface CoopState {
  turns: number;
  limit: number;
}

export interface GameState {
  code: string;
  /** Academy class of a lesson room (no stickers, only the class joins, hidden from the catalog) */
  classId?: number | null;
  /** Company the room was created for: its finished games feed the company statistics */
  companyId?: number | null;
  /** identifies the running game (progress events are keyed by it); set when it begins */
  gameKey?: string;
  roomId: number;
  creatorId: number;
  phase: Phase;
  turnTeam: TeamColor | null;
  firstTeam: TeamColor | null;
  deadline: number | null;
  paused: boolean;
  pausedLeft: number | null;
  requests: SeatRequest[];
  // users the creator banned from this room
  banned: number[];
  players: Record<string, PlayerState>;
  cards: CardState[];
  clues: Clue[];
  settings: RoomSettings;
  /** Changes the host made mid-game; applied when the game ends. */
  pendingSettings?: Record<string, unknown> | null;
  winner: TeamColor | null;
  reason: EndReason | null;
  endedBy: number | null;
  endedCardId: number | null;
  // guessers of the team on turn must agree: userId -> card they point at
  cardVotes: Record<string, number>;
  // guessers who want to end the turn
  endVotes: number[];
  // team colors of the room in team id order
  teams: TeamColor[];
  // turn order of the running game: `teams` rotated to start at `firstTeam`
  order: TeamColor[];
  eliminations: Elimination[];
  tournament?: TournamentState;
  coop?: CoopState;
  /** cards the Shadow opened this turn, waiting to be saved and announced */
  pendingShadow?: number[];
  /** interception window of the clue on the table: open until this time (ms) */
  interceptOpenUntil?: number | null;
  /** squads that already used their one interception attempt this turn */
  intercepted?: TeamColor[];
  /** tries won (+) or lost (−) with bets, applied to the squad's next clue */
  bonusTries: Partial<Record<TeamColor, number>>;
  /** partial ciphers each squad can still use */
  clueTypesLeft: Partial<Record<TeamColor, Record<PartialClueType, number>>>;
}

export interface RoomView {
  code: string;
  phase: Phase;
  turnTeam: TeamColor | null;
  deadline: number | null;
  paused: boolean;
  pausedLeft: number | null;
  requests: SeatRequest[];
  serverTime: number;
  creatorId: number;
  me: { id: number; team: TeamColor | null; role: Role | null };
  settings: Omit<RoomSettings, "password"> & { password?: string | null };
  /** Queued changes (password only shown as a flag), `null` when there are none. */
  pendingSettings: Record<string, unknown> | null;
  players: PlayerState[];
  cards: {
    id: number;
    texts: { l: number; t: string }[];
    revealed: boolean;
    kind: CardKind | null;
    safe?: boolean;
    cipher?: { lang: number; code: string };
    doubleSeen?: TeamColor;
    claimedBy?: TeamColor;
  }[];
  // `order` once the game started, otherwise `teams`
  teams: TeamColor[];
  eliminations: Elimination[];
  tournament?: TournamentState | null;
  coop?: CoopState | null;
  /** the bot squad of the Solo handler mode */
  shadowTeam?: TeamColor | null;
  /** an Academy lesson room: cosmetics are always the standard ones */
  classRoom?: boolean;
  /** the interception window of the current clue, `null` when closed */
  intercept?: { until: number; tried: TeamColor[] } | null;
  /** partial ciphers left for the viewer's squad */
  clueTypesLeft?: Record<PartialClueType, number>;
  maxPlayers: number;
  score: Record<string, number>;
  clues: Clue[];
  winner: TeamColor | null;
  reason: EndReason | null;
  endedBy: number | null;
  endedCardId: number | null;
  cardVotes: Record<string, number>;
  endVotes: number[];
}

export class GameError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
