import { EmoteLimiter, isEmoteId } from "./emotes";

describe("emotes", () => {
  it("accepts only known ids", () => {
    expect(isEmoteId("happy")).toBe(true);
    expect(isEmoteId("<script>")).toBe(false);
    expect(isEmoteId(5)).toBe(false);
  });

  it("limits one per 4 s and 5 per minute", () => {
    const l = new EmoteLimiter();
    expect(l.tryConsume("A", 1, 100_000)).toBeNull();
    expect(l.tryConsume("A", 1, 102_000)).toBe("EMOTE_RATE");
    expect(l.tryConsume("A", 2, 102_000)).toBeNull();
    for (const [i, t] of [104_100, 108_200, 112_300, 116_400].entries()) {
      expect(l.tryConsume("A", 1, t)).toBeNull();
      expect(i).toBeLessThan(4);
    }
    expect(l.tryConsume("A", 1, 120_500)).toBe("EMOTE_RATE");
    expect(l.tryConsume("A", 1, 161_000)).toBeNull();
  });

  it("is quiet for 3 s after a card opens", () => {
    const l = new EmoteLimiter();
    l.cardOpened("A", 10_000);
    expect(l.tryConsume("A", 1, 12_000)).toBe("EMOTE_QUIET");
    expect(l.tryConsume("A", 1, 13_100)).toBeNull();
    expect(l.tryConsume("B", 1, 12_000)).toBeNull();
  });
});
