import { AcademyService } from "./academy.service";
import { SchoolService } from "./school.service";

/** Tiny in-memory repository: find/findOne/count/save/delete/update on plain objects. */
const repo = (rows: any[] = []) => {
  let seq = 0;
  const match = (r: any, w: any = {}) => Object.entries(w).every(([k, v]) => (v && typeof v === "object" && "_type" in (v as any) ? true : r[k] === v));
  return {
    rows,
    find: async (o: any = {}) => rows.filter((r) => match(r, o.where)),
    findOne: async (o: any = {}) => rows.find((r) => match(r, o.where)) ?? null,
    count: async (o: any = {}) => rows.filter((r) => match(r, o.where)).length,
    save: async (x: any) => { if (x.id && rows.includes(x)) return x; const row = { id: ++seq, ...x }; rows.push(row); return row; },
    delete: async (w: any) => { for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], w)) rows.splice(i, 1); },
    update: async (w: any, patch: any) => { rows.filter((r) => (typeof w === "number" ? r.id === w : match(r, w))).forEach((r) => Object.assign(r, patch)); },
  };
};

const lead = { institution: "Ліцей 5", city: "Львів", teachers: 8, contactName: "Ірина", position: "Директор", email: "A@B.ua", consent: true };

const make = () => {
  const schools = repo(), members = repo(), leads = repo(), users = repo([{ id: 1, username: "boss" }, { id: 2, username: "t2" }, { id: 3, username: "t3" }]);
  const lists = repo(), threads = repo(), messages = repo();
  const svc = new SchoolService(schools as any, members as any, leads as any, users as any, repo() as any, repo() as any, repo() as any, lists as any, { ...threads, create: (x: any) => x } as any, { ...messages, create: (x: any) => x } as any);
  return { svc, schools, members, leads, lists, threads, messages };
};

describe("SchoolService", () => {
  it("needs consent and a valid email for the application form", async () => {
    const { svc, leads } = make();
    await expect(svc.submitLead({ ...lead, consent: false })).rejects.toMatchObject({ response: { code: "CONSENT_REQUIRED" } });
    await expect(svc.submitLead({ ...lead, email: "nope" })).rejects.toMatchObject({ response: { code: "BAD_EMAIL" } });
    await svc.submitLead(lead);
    expect(leads.rows[0]).toMatchObject({ email: "a@b.ua", teachers: 8, consent: true });
  });

  it("an application also opens a SCHOOL thread in the Inbox with the form as the first letter", async () => {
    const { svc, leads, threads, messages } = make();
    await svc.submitLead({ ...lead, comment: "Потрібен рахунок" });
    expect(threads.rows).toHaveLength(1);
    expect(threads.rows[0]).toMatchObject({ label: "school", status: "new", peerEmail: "a@b.ua", subject: "Заявка школи: Ліцей 5" });
    expect(messages.rows[0]).toMatchObject({ threadId: threads.rows[0].id, direction: "in", from: "a@b.ua" });
    expect(messages.rows[0].text).toContain("Ліцей 5");
    expect(messages.rows[0].text).toContain("Потрібен рахунок");
    expect(leads.rows[0].threadId).toBe(threads.rows[0].id);
  });

  it("keeps the application when the Inbox cannot be written", async () => {
    const { svc, leads, threads } = make();
    threads.save = async () => { throw new Error("db down"); };
    await expect(svc.submitLead(lead)).resolves.toEqual({ ok: true });
    expect(leads.rows).toHaveLength(1);
  });

  it("a rejected application makes no thread", async () => {
    const { svc, threads } = make();
    await expect(svc.submitLead({ ...lead, consent: false })).rejects.toBeDefined();
    expect(threads.rows).toHaveLength(0);
  });

  it("creates a school with its first administrator and fills the seats", async () => {
    const { svc, members } = make();
    const { id } = await svc.adminCreate({ name: "Ліцей 5", seats: 2, adminUsername: "boss" });
    expect(members.rows[0]).toMatchObject({ schoolId: id, userId: 1, role: "admin" });
    await expect(svc.adminCreate({ name: "X", adminUsername: "boss" })).rejects.toMatchObject({ response: { code: "ALREADY_IN_SCHOOL" } });
    const code = ((await svc.mine(1)) as any).inviteCode;
    await svc.join(2, code);
    await expect(svc.join(3, code)).rejects.toMatchObject({ response: { code: "NO_SEATS" } });
  });

  it("refuses an unpaid school and the last administrator leaving", async () => {
    const { svc, schools } = make();
    const { id } = await svc.adminCreate({ name: "S", adminUsername: "boss", paidUntil: "2020-01-01" });
    await expect(svc.join(2, schools.rows[0].inviteCode)).rejects.toMatchObject({ response: { code: "SCHOOL_NOT_PAID" } });
    await svc.adminUpdate(id, { paidUntil: null });
    await expect(svc.removeMember(1, 1)).rejects.toMatchObject({ response: { code: "LAST_ADMIN" } });
  });

  it("only the administrator removes others; the administrator view has no student names", async () => {
    const { svc, schools } = make();
    await svc.adminCreate({ name: "S", adminUsername: "boss" });
    await svc.join(2, schools.rows[0].inviteCode);
    await expect(svc.removeMember(2, 1)).rejects.toMatchObject({ response: { code: "NOT_SCHOOL_ADMIN" } });
    expect(JSON.stringify(await svc.mine(1))).not.toMatch(/studentName/);
    expect(await svc.mine(2)).not.toHaveProperty("teachers");
    await svc.removeMember(1, 2);
    expect(await svc.mine(2)).toBeNull();
  });
});

describe("shared word lists", () => {
  const setup = () => {
    const teachers = repo([{ userId: 1, plan: "free" }, { userId: 2, plan: "free" }, { userId: 9, plan: "free" }]);
    const lists = repo([{ id: 10, teacherId: 1, schoolId: null, name: "A", words: [] }]);
    const members = repo([{ userId: 1, schoolId: 5, role: "teacher" }, { userId: 2, schoolId: 5, role: "admin" }]);
    const schools = repo([{ id: 5, paidUntil: null }]);
    const svc = new AcademyService(teachers as any, repo() as any, repo() as any, lists as any, repo() as any, {} as any, undefined, members as any, schools as any);
    return { svc, lists };
  };

  it("a teacher shares a list; colleagues see it, outsiders do not; only the author or the admin edits it", async () => {
    const { svc, lists } = setup();
    await svc.shareList(1, 10, true);
    expect(lists.rows[0].schoolId).toBe(5);
    expect((await svc.getLists(2)).map((l: any) => l.id)).toContain(10);
    expect(await svc.getLists(9)).toEqual([]);
    await expect(svc.getList(9, 10)).rejects.toMatchObject({ response: { code: "LIST_NOT_FOUND" } });
    await expect(svc.shareList(2, 10, false)).rejects.toMatchObject({ response: { code: "LIST_NOT_FOUND" } });
    // the school admin (user 2) may delete a colleague's shared list
    await svc.deleteList(2, 10);
    expect(lists.rows).toHaveLength(0);
  });

  it("a teacher outside a school cannot share", async () => {
    const { svc, lists } = setup();
    lists.rows.push({ id: 11, teacherId: 9, schoolId: null, words: [] });
    await expect(svc.shareList(9, 11, true)).rejects.toMatchObject({ response: { code: "NO_SCHOOL" } });
  });
});
