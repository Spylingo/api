export enum RoomStatus {
  START = "start",
  PLAY = "play",
  END = "end",
}

export enum WordType {
  ANSWER = "answer",
  SKIP = "skip",
  REMOVE = "remove",
  /** a card nobody owns until it is opened twice */
  DOUBLE = "double",
  /** a word of its team that grants one more clue */
  SAFE = "safe",
}

/** Card counts a room can be created with; the client offers the same set. */
export { WORDS_COUNTS } from "../../services/game.rules";

export type TWordsCount = (typeof import("../../services/game.rules").WORDS_COUNTS)[number];
