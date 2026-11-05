/** Agent Stamp stickers a player may send (ids = file names without the number). */
export const EMOTE_IDS = [
  "happy", "laugh", "starstruck", "party", "love", "kiss", "clap", "thumbsup",
  "cool", "confident", "relief", "surprised", "scared", "peek", "shush",
  "inspect", "thinking", "sly", "awkward", "tongue", "bleh", "sad",
  "disappointed", "crying", "teary", "angry", "facepalm", "sleep", "pray",
  "vomit", "wave", "fingerguns", "nope", "shocked", "idea", "notes", "listen",
  "hurry", "shrug", "ok",
] as const;

export type EmoteId = (typeof EMOTE_IDS)[number];

const EMOTE_SET: ReadonlySet<string> = new Set(EMOTE_IDS);
export const isEmoteId = (id: unknown): id is EmoteId =>
  typeof id === "string" && EMOTE_SET.has(id);

// Anti-hint rules: stickers must not become a side channel for clues.
/** Nobody sends a sticker for this long after a card is opened. */
export const EMOTE_QUIET_AFTER_OPEN_MS = 3000;
/** One sticker per player per this interval... */
export const EMOTE_MIN_GAP_MS = 4000;
/** ...and at most this many per minute. */
export const EMOTE_PER_MINUTE = 5;

/** In-memory limiter state of one process. */
export class EmoteLimiter {
  private readonly sent = new Map<string, number[]>();
  private readonly lastOpen = new Map<string, number>();

  cardOpened(code: string, now = Date.now()) {
    this.lastOpen.set(code, now);
  }

  /** Returns an error code, or null when the sticker may go out (and records it). */
  tryConsume(code: string, userId: number, now = Date.now()): string | null {
    if (now - (this.lastOpen.get(code) ?? 0) < EMOTE_QUIET_AFTER_OPEN_MS) {
      return "EMOTE_QUIET";
    }
    const key = `${code}:${userId}`;
    const recent = (this.sent.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length && now - recent[recent.length - 1] < EMOTE_MIN_GAP_MS) {
      return "EMOTE_RATE";
    }
    if (recent.length >= EMOTE_PER_MINUTE) {
      return "EMOTE_RATE";
    }
    recent.push(now);
    this.sent.set(key, recent);
    return null;
  }

  forget(code: string) {
    this.lastOpen.delete(code);
    for (const key of this.sent.keys()) {
      if (key.startsWith(`${code}:`)) {
        this.sent.delete(key);
      }
    }
  }
}
