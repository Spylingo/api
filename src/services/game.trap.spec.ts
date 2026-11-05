import { GameService } from "./game.service";

const card = (id: number, kind: string, revealed: boolean, t = `w${id}`) => ({
  id,
  kind,
  revealed,
  texts: [{ l: 1, t }],
});

const make = (query: jest.Mock) => {
  const update = jest.fn().mockResolvedValue(undefined);
  const svc: any = new GameService(
    {} as any,
    {} as any,
    {} as any,
    { query } as any,
    { update } as any,
    {} as any,
  );
  svc.emitEvent = jest.fn();
  return { svc, update };
};

const state = (cards: any[]) =>
  ({
    code: "ABC123",
    roomId: 7,
    cards,
    settings: { categoryWords: 3 },
  }) as any;

describe("soft Trap", () => {
  it("closes one found word of the squad again, under a new word", async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ id: 99 }])
      .mockResolvedValueOnce([{ l: 1, t: "new" }]);
    const { svc, update } = make(query);
    const s = state([
      card(1, "red", true),
      card(2, "red", false),
      card(3, "blue", true),
      card(4, "trap", true),
    ]);

    await svc.springTrap(s, "red", 4);

    expect(s.cards[0].revealed).toBe(false);
    expect(s.cards[0].texts).toEqual([{ l: 1, t: "new" }]);
    expect(update).toHaveBeenCalledWith(1, { words: 99, guessWord: false });
    expect(svc.emitEvent).toHaveBeenCalledWith(
      "ABC123",
      "card:reclosed",
      expect.objectContaining({ cardId: 1, team: "red" }),
    );
    // other squads' and unopened words are untouched
    expect(s.cards[2].revealed).toBe(true);
    expect(s.cards[1].revealed).toBe(false);
  });

  it("only loses the turn when the squad has found nothing yet", async () => {
    const query = jest.fn();
    const { svc, update } = make(query);
    const s = state([card(1, "red", false), card(4, "trap", true)]);

    await svc.springTrap(s, "red", 4);

    expect(query).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(svc.emitEvent).not.toHaveBeenCalled();
  });

  it("only loses the turn when no spare word is left", async () => {
    const query = jest.fn().mockResolvedValueOnce([]);
    const { svc, update } = make(query);
    const s = state([card(1, "red", true), card(4, "trap", true)]);

    await svc.springTrap(s, "red", 4);

    expect(s.cards[0].revealed).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });
});
