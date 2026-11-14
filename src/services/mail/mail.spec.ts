import { render, formatCode } from "./templates";
import { MailService } from "./mail.service";
import { LogProvider, MailMessage, MailProvider, ResendProvider } from "./mail.provider";

process.env.PUBLIC_WEB_URL = "https://spylingo.test";
const KINDS = ["verify", "reset", "changed", "googleOnly", "welcome", "linked"] as const;

describe("render", () => {
  it("formats the code in two groups", () => {
    expect(formatCode("471906")).toBe("471 906");
  });

  it("verify: subject, text and button carry the code and the prefilled link", () => {
    const r = render("verify", { lang: "uk", code: "471906", nickname: "Ivan", email: "a+b@mail.com" });
    expect(r.subject).toBe("Ваш код Spylingo: 471 906");
    expect(r.text).toContain("471 906");
    expect(r.text).toContain("https://spylingo.test/uk/verify?e=a%2Bb%40mail.com&c=471906");
    expect(r.html).toContain("471 906");
    expect(r.html).toContain("https://spylingo.test/uk/verify?e=a%2Bb%40mail.com&amp;c=471906");
    expect(r.html).toContain("7 днів");
  });

  it("works with images off: the code and the button are text, the sticker has an empty alt", () => {
    const r = render("verify", { lang: "uk", code: "471906", email: "a@b.co" });
    const noImg = r.html.replace(/<img[^>]*>/g, "");
    expect(noImg).toContain("471 906");
    expect(noImg).toContain("Підтвердити пошту");
    expect(r.html).toMatch(/<img[^>]*alt=""/);
    expect(r.html).toContain("https://spylingo.test/mail/verify.png");
  });

  it("is 600 px wide, table based, with a dark scheme for clients and Outlook", () => {
    const r = render("verify", { lang: "en", code: "123456", email: "a@b.co" });
    expect(r.html).toContain('width="600"');
    expect(r.html).toContain("<table");
    expect(r.html).toContain("prefers-color-scheme: dark");
    expect(r.html).toContain("[data-ogsc]");
    expect(r.html).not.toContain("flex");
  });

  it("dark variant has the yellow button", () => {
    const r = render("verify", { lang: "uk", code: "123456", email: "a@b.co" }, { dark: true });
    expect(r.html).toContain("#F2C230");
    expect(r.html).toContain("#121214");
  });

  it("uk and en differ", () => {
    const uk = render("welcome", { lang: "uk", nickname: "Ivan" });
    const en = render("welcome", { lang: "en", nickname: "Ivan" });
    expect(uk.subject).toBe("Вітаємо в загоні, агенте!");
    expect(en.subject).not.toBe(uk.subject);
    expect(en.html).toContain('lang="en"');
  });

  it("reset: subject carries the code", () => {
    const r = render("reset", { lang: "uk", code: "238015", nickname: "Ivan", email: "a@b.co" });
    expect(r.subject).toBe("Код для відновлення пароля Spylingo: 238 015");
    expect(r.text).toContain("238 015");
  });

  it("every kind renders subject, html and a text part", () => {
    for (const k of KINDS) {
      for (const lang of ["uk", "en"] as const) {
        const r = render(k, { lang, code: "111222", nickname: "Ivan", email: "a@b.co", googleEmail: "g@x.co" });
        expect(r.subject.length).toBeGreaterThan(3);
        expect(r.html.length).toBeGreaterThan(500);
        expect(r.text.length).toBeGreaterThan(40);
      }
    }
  });

  it("changed and linked have no unsubscribe: they are security letters", () => {
    for (const k of ["changed", "linked"] as const) {
      const r = render(k, { lang: "en", nickname: "Ivan", googleEmail: "g@x.co" });
      expect(r.html.toLowerCase()).not.toContain("unsubscribe");
      expect(r.text).toMatch(/cannot be turned off|can't be turned off|не можна/i);
    }
  });

  it("escapes what comes from users", () => {
    const r = render("welcome", { lang: "uk", nickname: '<script>alert(1)</script>"' });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;");
  });
});

describe("MailService", () => {
  const sent: MailMessage[] = [];
  const provider: MailProvider = {
    send: async (m) => (sent.push(m), { id: "x" }),
    sendBatch: async (ms) => ms.map((m) => (sent.push(m), { id: "x" })),
  };
  beforeEach(() => {
    sent.length = 0;
    process.env.MAIL_FROM_NOREPLY = "Spylingo <noreply@spylingo.test>";
  });

  it("sends the rendered letter from the noreply address", async () => {
    await new MailService(provider).send("verify", "a@b.co", { lang: "uk", code: "471906", nickname: "Ivan" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: "Spylingo <noreply@spylingo.test>", to: "a@b.co" });
    expect(sent[0].subject).toContain("471 906");
    expect(sent[0].text).toContain("a%40b.co");
  });

  it("a provider failure does not break the caller", async () => {
    const bad: MailProvider = {
      send: async () => {
        throw new Error("down");
      },
      sendBatch: async () => {
        throw new Error("down");
      },
    };
    await expect(new MailService(bad).send("welcome", "a@b.co", { lang: "en" })).resolves.toBeUndefined();
  });

  it("picks Resend when RESEND_API_KEY is set, the log otherwise", () => {
    delete process.env.RESEND_API_KEY;
    expect(MailService.pickProvider()).toBeInstanceOf(LogProvider);
    process.env.RESEND_API_KEY = "re_test";
    expect(MailService.pickProvider()).toBeInstanceOf(ResendProvider);
    delete process.env.RESEND_API_KEY;
  });
});

describe("ResendProvider", () => {
  afterEach(() => jest.restoreAllMocks());

  it("posts the letter to the Resend API", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ id: "em_1" }),
    } as Response);
    const r = await new ResendProvider("re_key").send({
      from: "S <n@s.co>",
      to: "a@b.co",
      subject: "Hi",
      html: "<p>x</p>",
      text: "x",
      replyTo: "support@s.co",
    });
    expect(r.id).toBe("em_1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_key");
    expect(JSON.parse(String(init.body))).toMatchObject({ to: ["a@b.co"], reply_to: "support@s.co", subject: "Hi" });
  });

  it("throws on an API error", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status: 422, text: async () => "bad" } as Response);
    await expect(
      new ResendProvider("k").send({ from: "a", to: "b", subject: "s", html: "h", text: "t" }),
    ).rejects.toThrow(/422/);
  });
});

describe("LogProvider", () => {
  it("does not print codes in production", async () => {
    const orig = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const lines: string[] = [];
    const p = new LogProvider((l) => lines.push(l));
    await p.send({ from: "f", to: "alice@mail.com", subject: "Code 471 906", html: "h", text: "471 906" });
    process.env.NODE_ENV = orig;
    expect(lines.join(" ")).not.toContain("471");
    expect(lines.join(" ")).not.toContain("alice@");
  });

  it("prints the whole letter outside production", async () => {
    const lines: string[] = [];
    await new LogProvider((l) => lines.push(l)).send({ from: "f", to: "a@b.co", subject: "S", html: "h", text: "471 906" });
    expect(lines.join(" ")).toContain("471 906");
  });
});
