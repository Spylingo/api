import { GameService } from "./game.service";

/** Lesson rooms: only the class (and its teacher) joins, students play nowhere else, no stickers. */
const make = (studentOf: number[]) => {
  const query = jest.fn().mockResolvedValue(studentOf.map((classId) => ({ classId })));
  const svc: any = new GameService({} as any, {} as any, {} as any, { query } as any, {} as any, {} as any);
  return { svc, query };
};

describe("lesson rooms", () => {
  it("lets a student of the class in, and the teacher who created the room", async () => {
    const { svc } = make([7]);
    await expect(svc.assertClassAccess(50, { classId: 7, creatorId: 1 })).resolves.toBeUndefined();
    const teacher = make([]);
    await expect(teacher.svc.assertClassAccess(1, { classId: 7, creatorId: 1 })).resolves.toBeUndefined();
  });

  it("refuses a student of another class, and anybody who is not in the class", async () => {
    await expect(make([8]).svc.assertClassAccess(50, { classId: 7, creatorId: 1 })).rejects.toMatchObject({ code: "NOT_IN_CLASS" });
    await expect(make([]).svc.assertClassAccess(60, { classId: 7, creatorId: 1 })).rejects.toMatchObject({ code: "NOT_IN_CLASS" });
  });

  it("keeps a student out of ordinary rooms", async () => {
    await expect(make([7]).svc.assertClassAccess(50, { classId: null, creatorId: 1 })).rejects.toMatchObject({ code: "NOT_IN_CLASS" });
    await expect(make([]).svc.assertClassAccess(60, { classId: null, creatorId: 1 })).resolves.toBeUndefined();
  });

  it("has no stickers in a lesson room, even for the teacher", async () => {
    const { svc } = make([]);
    svc.load = async () => ({ classId: 7, players: { 1: { id: 1 } }, phase: "lobby" });
    svc.emitEvent = jest.fn();
    await expect(svc.sendEmote(1, "ROOM", "happy")).rejects.toMatchObject({ code: "EMOTES_OFF" });
    expect(svc.emitEvent).not.toHaveBeenCalled();
  });
});
