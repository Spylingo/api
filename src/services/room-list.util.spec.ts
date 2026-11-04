import {
  freeSeats,
  RoomListItem,
  RoomListQuery,
  selectRooms,
} from "./room-list.util";

const person = (id: number, username: string) => ({
  id,
  username,
  color: "#6F7C8E",
  avatar: null,
});

const room = (over: Partial<RoomListItem> & { code: string }): RoomListItem => ({
  creator: person(1, "anna"),
  teamsCount: 2,
  maxPlayers: 12,
  occupied: 1,
  free: 11,
  full: false,
  closed: false,
  isMine: false,
  language: { id: 1, lang: "uk" },
  countWords: 24,
  categoryId: 1,
  createdAt: "2026-10-27T10:00:00.000Z",
  friendsInside: [],
  friendsTotal: 0,
  ...over,
});

const query = (over: Partial<RoomListQuery> = {}): RoomListQuery => ({
  sort: "occupancy",
  order: "desc",
  onlyOpen: false,
  onlyFree: false,
  onlyFriends: false,
  page: 1,
  limit: 10,
  ...over,
});

const codes = (r: { items: RoomListItem[] }) => r.items.map((i) => i.code);

describe("selectRooms", () => {
  const rooms = [
    room({ code: "BBB", occupied: 3, creator: person(2, "Bohdan") }),
    room({ code: "AAA", occupied: 12, full: true, free: 0, closed: true }),
    room({ code: "CCC", occupied: 7, creator: person(3, "Zoya"), closed: true }),
  ];

  it("sorts by occupancy, fullest first by default", () => {
    expect(codes(selectRooms(rooms, query()))).toEqual(["AAA", "CCC", "BBB"]);
  });

  it("reverses the direction", () => {
    expect(codes(selectRooms(rooms, query({ order: "asc" })))).toEqual([
      "BBB",
      "CCC",
      "AAA",
    ]);
  });

  it("sorts alphabetically by code and by creator nick", () => {
    expect(
      codes(selectRooms(rooms, query({ sort: "alphabetical", order: "asc" }))),
    ).toEqual(["AAA", "BBB", "CCC"]);
    expect(
      codes(selectRooms(rooms, query({ sort: "creator", order: "asc" }))),
    ).toEqual(["AAA", "BBB", "CCC"]);
  });

  it("sorts open rooms before closed ones ascending", () => {
    const result = selectRooms(rooms, query({ sort: "access", order: "asc" }));
    expect(result.items[0].closed).toBe(false);
  });

  it("searches the creator nick only, ignoring case", () => {
    expect(codes(selectRooms(rooms, query({ search: "zOY" })))).toEqual(["CCC"]);
    expect(selectRooms(rooms, query({ search: "AAA" })).total).toBe(0);
  });

  it("applies the open, free and friends filters", () => {
    expect(selectRooms(rooms, query({ onlyOpen: true })).total).toBe(1);
    expect(selectRooms(rooms, query({ onlyFree: true })).total).toBe(2);
    const withFriend = [room({ code: "FFF", friendsTotal: 1 }), ...rooms];
    expect(codes(selectRooms(withFriend, query({ onlyFriends: true })))).toEqual([
      "FFF",
    ]);
  });

  it("filters by language, card count and category", () => {
    const mixed = [
      room({ code: "UK1" }),
      room({ code: "EN1", language: { id: 2, lang: "en" } }),
      room({ code: "C28", countWords: 28 }),
      room({ code: "CAT", categoryId: 9 }),
    ];
    expect(codes(selectRooms(mixed, query({ languageId: 2 })))).toEqual(["EN1"]);
    expect(codes(selectRooms(mixed, query({ countWords: 28 })))).toEqual(["C28"]);
    expect(codes(selectRooms(mixed, query({ categoryId: 9 })))).toEqual(["CAT"]);
  });

  it("paginates and reports the total before slicing", () => {
    const many = Array.from({ length: 14 }, (_, i) =>
      room({ code: `R${String(i).padStart(2, "0")}`, occupied: i }),
    );
    const second = selectRooms(many, query({ page: 2, limit: 10 }));
    expect(second.total).toBe(14);
    expect(second.items).toHaveLength(4);
    expect(selectRooms(many, query({ page: 5 })).items).toEqual([]);
  });

  it("breaks ties by newest room so pages stay stable", () => {
    const tied = [
      room({ code: "OLD", createdAt: "2026-10-27T09:00:00.000Z" }),
      room({ code: "NEW", createdAt: "2026-10-27T11:00:00.000Z" }),
    ];
    expect(codes(selectRooms(tied, query()))).toEqual(["NEW", "OLD"]);
  });

  it("sorts by the occupied fraction of each room's own capacity", () => {
    const mixed = [
      room({ code: "T3", teamsCount: 3, maxPlayers: 18, occupied: 9 }),
      room({ code: "T2", teamsCount: 2, maxPlayers: 12, occupied: 11 }),
    ];
    expect(codes(selectRooms(mixed, query()))).toEqual(["T2", "T3"]);
  });
});

describe("freeSeats", () => {
  it("counts seats left against the given capacity", () => {
    expect(freeSeats(9, 18)).toBe(9);
    expect(freeSeats(12, 12)).toBe(0);
    expect(freeSeats(20, 12)).toBe(0);
  });
});
