import type { TeamColor } from "./game.rules";

export type { TeamColor } from "./game.rules";

export type Role = "leader" | "player";
export type Phase = "lobby" | "clue" | "guess" | "ended";
export type CardKind = TeamColor | "neutral" | "assassin";
// "assassin" ends a two-team game, "last" a 3-4 team game with one team left
export type EndReason = "words" | "assassin" | "last" | "abandoned";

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
}

export interface CardState {
  id: number;
  texts: { l: number; t: string }[];
  kind: CardKind;
  revealed: boolean;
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

export interface GameState {
  code: string;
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
  }[];
  // `order` once the game started, otherwise `teams`
  teams: TeamColor[];
  eliminations: Elimination[];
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
