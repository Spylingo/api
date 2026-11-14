import {
  codeMatches,
  generateCode,
  hashCode,
  isValidNickname,
  isValidPassword,
  nicknameSuggestions,
  normalizeEmail,
  passwordStrength,
  unverifiedAction,
} from "./account.rules";

describe("account.rules", () => {
  it("normalizeEmail trims and lower-cases", () => {
    expect(normalizeEmail("  Foo@Mail.COM ")).toBe("foo@mail.com");
  });

  it("isValidNickname", () => {
    expect(isValidNickname("ab")).toBe(false);
    expect(isValidNickname("a.b_1")).toBe(true);
    expect(isValidNickname("a".repeat(20))).toBe(true);
    expect(isValidNickname("a".repeat(21))).toBe(false);
    expect(isValidNickname("a b")).toBe(false);
    expect(isValidNickname("ім'я")).toBe(false);
  });

  it("isValidPassword needs 8+ chars, a letter and a digit", () => {
    expect(isValidPassword("abcdefg1")).toBe(true);
    expect(isValidPassword("abcdefgh")).toBe(false);
    expect(isValidPassword("abc123")).toBe(false);
    expect(isValidPassword("12345678")).toBe(false);
  });

  it("passwordStrength grows with length and variety", () => {
    expect(passwordStrength("abc")).toBe(0);
    expect(passwordStrength("abcdefg1")).toBe(1);
    expect(passwordStrength("Abcdefg1xyz")).toBe(2);
    expect(passwordStrength("Abcdefg1xyz!#")).toBe(3);
  });

  it("generateCode gives 6 digits", () => {
    for (let i = 0; i < 50; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });

  it("codeMatches compares by hash", () => {
    const c = generateCode();
    const h = hashCode(c);
    expect(codeMatches(c, h)).toBe(true);
    expect(codeMatches(c === "000000" ? "000001" : "000000", h)).toBe(false);
    expect(codeMatches(c, "short")).toBe(false);
    const salted = hashCode(c, "salt");
    expect(codeMatches(c, salted, "salt")).toBe(true);
    expect(codeMatches(c, salted)).toBe(false);
  });

  it("nicknameSuggestions are valid and differ from the input", () => {
    const list = nicknameSuggestions("Ivan");
    expect(list).toHaveLength(3);
    for (const s of list) {
      expect(isValidNickname(s)).toBe(true);
      expect(s.toLowerCase()).not.toBe("ivan");
    }
    expect(nicknameSuggestions("a".repeat(20)).every(isValidNickname)).toBe(true);
  });
});

describe("unverifiedAction", () => {
  const now = new Date("2026-11-14T00:00:00Z");
  const day = 86400_000;
  const base = {
    type: "user",
    email: "a@b.co",
    emailVerifiedAt: null as Date | null,
    emailSetAt: new Date(now.getTime() - 8 * day),
    createdAt: new Date(now.getTime() - 8 * day),
    scores: 0,
    wins: 0,
    lose: 0,
  };
  it("deletes a fresh never-played account after 7 days", () => {
    expect(unverifiedAction(base, now)).toBe("delete");
  });
  it("waits until 7 days have passed", () => {
    expect(unverifiedAction({ ...base, emailSetAt: new Date(now.getTime() - 6 * day) }, now)).toBe("none");
  });
  it("only clears the email of an old account that added a mailbox later", () => {
    expect(unverifiedAction({ ...base, createdAt: new Date(now.getTime() - 400 * day) }, now)).toBe("clear");
  });
  it("only clears the email of an account with play history", () => {
    expect(unverifiedAction({ ...base, scores: 5 }, now)).toBe("clear");
  });
  it("never touches verified accounts, guests or accounts without a pending email", () => {
    expect(unverifiedAction({ ...base, emailVerifiedAt: new Date() }, now)).toBe("none");
    expect(unverifiedAction({ ...base, type: "guest" }, now)).toBe("none");
    expect(unverifiedAction({ ...base, email: null }, now)).toBe("none");
    expect(unverifiedAction({ ...base, emailSetAt: null }, now)).toBe("none");
  });
});
