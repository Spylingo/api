export type RoomSort = "occupancy" | "alphabetical" | "creator" | "access";

export interface RoomPerson {
  id: number;
  username: string;
  color: string;
  avatar: string | null;
}

export interface RoomListItem {
  code: string;
  creator: RoomPerson;
  teamsCount: number;
  maxPlayers: number;
  occupied: number;
  free: number;
  full: boolean;
  closed: boolean;
  isMine: boolean;
  language: { id: number; lang: string };
  countWords: number;
  categoryId: number;
  createdAt: string;
  friendsInside: RoomPerson[];
  friendsTotal: number;
}

export interface RoomListQuery {
  search?: string;
  sort: RoomSort;
  order: "asc" | "desc";
  onlyOpen: boolean;
  onlyFree: boolean;
  onlyFriends: boolean;
  languageId?: number;
  countWords?: number;
  categoryId?: number;
  page: number;
  limit: number;
}

export const MAX_FRIENDS_SHOWN = 3;

const compare = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

const sortValue = (a: RoomListItem, b: RoomListItem, sort: RoomSort): number => {
  switch (sort) {
    case "occupancy":
      return a.occupied / a.maxPlayers - b.occupied / b.maxPlayers;
    case "alphabetical":
      return compare(a.code, b.code);
    case "creator":
      return compare(a.creator.username, b.creator.username);
    case "access":
      return Number(a.closed) - Number(b.closed);
  }
};

/** Filters, sorts and slices one page out of every joinable lobby. */
export function selectRooms(
  rooms: RoomListItem[],
  query: RoomListQuery,
): { items: RoomListItem[]; total: number } {
  const needle = query.search?.trim().toLowerCase();
  const filtered = rooms.filter(
    (room) =>
      (!needle || room.creator.username.toLowerCase().includes(needle)) &&
      (!query.onlyOpen || !room.closed) &&
      (!query.onlyFree || !room.full) &&
      (!query.onlyFriends || room.friendsTotal > 0) &&
      (query.languageId === undefined || room.language.id === query.languageId) &&
      (query.countWords === undefined || room.countWords === query.countWords) &&
      (query.categoryId === undefined || room.categoryId === query.categoryId),
  );
  const direction = query.order === "asc" ? 1 : -1;
  // ties fall back to the newest room and then the code, so pages never shuffle
  filtered.sort(
    (a, b) =>
      sortValue(a, b, query.sort) * direction ||
      b.createdAt.localeCompare(a.createdAt) ||
      compare(a.code, b.code),
  );
  const start = (query.page - 1) * query.limit;
  return {
    items: filtered.slice(start, start + query.limit),
    total: filtered.length,
  };
}

export const freeSeats = (occupied: number, max: number) =>
  Math.max(0, max - occupied);
