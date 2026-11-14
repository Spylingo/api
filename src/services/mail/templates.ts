/** The six service letters (reference: docs/spylingo-design-source/Email.dc.html). Table layout, inline styles, text part. */

export type MailKind = "verify" | "reset" | "changed" | "googleOnly" | "welcome" | "linked";
export type MailLang = "uk" | "en";

export interface MailVars {
  lang?: string;
  code?: string;
  nickname?: string;
  /** the recipient: goes into the prefilled link */
  email?: string;
  /** linked: the Google address */
  googleEmail?: string;
  /** changed / linked: when and from where */
  when?: Date;
  device?: string;
  place?: string;
  [key: string]: unknown;
}

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

export const formatCode = (code: string): string => String(code).replace(/^(\d{3})(\d{3})$/, "$1 $2");

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const LIGHT = { page: "#EDE8DC", card: "#FFFDF8", line: "#17171A", ink: "#17171A", text: "#3A3935", mute: "#6B675E", codeBg: "#F4F1EA", btnBg: "#17171A", btnFg: "#FFFDF8" };
const DARK = { page: "#121214", card: "#1C1C20", line: "#3A3935", ink: "#F4F1EA", text: "#D8D2C4", mute: "#9C978B", codeBg: "#26262B", btnBg: "#F2C230", btnFg: "#17171A" };
const BAND: Record<MailKind, string> = {
  verify: "#F2C230",
  reset: "#1F6F86",
  changed: "#A83019",
  googleOnly: "#4285F4",
  welcome: "#256B3A",
  linked: "#4285F4",
};
const DANGER = new Set<MailKind>(["changed", "linked"]);

interface Copy {
  subject: string;
  tag: string;
  title: string;
  lead: string;
  codeLbl?: string;
  items?: { t: string; d: string }[];
  rows?: boolean;
  btn: string;
  small: string;
  why: string;
}

const SECURITY_WHY = {
  uk: "Такі листи надсилаються завжди, коли змінюються дані входу. Вимкнути їх не можна.",
  en: "These letters are always sent when sign-in details change. They cannot be turned off.",
};
const REQUESTED_WHY = {
  uk: "Ви отримали цей лист, бо на spylingo.com запросили відновлення пароля для цього акаунта.",
  en: "You received this letter because a password reset was requested for this account on spylingo.com.",
};

function copy(kind: MailKind, lang: MailLang, nick: string, code: string): Copy {
  const uk: Record<MailKind, Copy> = {
    verify: {
      subject: `Ваш код Spylingo: ${code}`,
      tag: "ПІДТВЕРДЖЕННЯ",
      title: "Підтвердіть пошту",
      lead: `Привіт, ${nick}! Ще один крок — і допуск видано. Введіть цей код на сторінці реєстрації:`,
      codeLbl: "КОД ДІЄ 15 ХВИЛИН",
      btn: "Підтвердити пошту",
      small: "Кнопка відкриє сторінку з уже підставленим кодом. Не реєструвалися в Spylingo? Просто проігноруйте лист — акаунт без підтвердження видалиться за 7 днів.",
      why: "Ви отримали цей лист, бо цю адресу вказали під час реєстрації на spylingo.com.",
    },
    reset: {
      subject: `Код для відновлення пароля Spylingo: ${code}`,
      tag: "ВІДНОВЛЕННЯ ПАРОЛЯ",
      title: "Код для нового пароля",
      lead: `Хтось (сподіваємось, ви) попросив відновити пароль для акаунта ${nick}.`,
      codeLbl: "КОД ДІЄ 15 ХВИЛИН",
      btn: "Ввести код",
      small: "Не просили? Нічого не робіть — пароль не зміниться. Якщо такі листи приходять часто, напишіть нам.",
      why: REQUESTED_WHY.uk,
    },
    changed: {
      subject: "Пароль Spylingo змінено",
      tag: "БЕЗПЕКА",
      title: "Пароль змінено",
      lead: `Пароль акаунта ${nick} щойно змінили. Якщо це ви — усе гаразд, нічого робити не треба.`,
      rows: true,
      btn: "Це був не я — захистити акаунт",
      small: "Кнопка скине пароль, завершить усі сесії й допоможе повернути доступ через пошту.",
      why: SECURITY_WHY.uk,
    },
    googleOnly: {
      subject: "Ваш акаунт Spylingo входить через Google",
      tag: "ВІДНОВЛЕННЯ ПАРОЛЯ",
      title: "Пароля немає — є Google",
      lead: `Ви запросили відновлення пароля, але акаунт ${nick} входить через Google. Пароль не потрібен.`,
      btn: "Увійти з Google",
      small: "Хочете входити й паролем? Після входу додайте його в Профіль → Безпека. Не просили відновлення — проігноруйте лист.",
      why: REQUESTED_WHY.uk,
    },
    welcome: {
      subject: "Вітаємо в загоні, агенте!",
      tag: "ДОПУСК ВИДАНО",
      title: "Вітаємо в загоні, агенте!",
      lead: `Пошту підтверджено, акаунт ${nick} активний. З чого почати:`,
      items: [
        { t: "Брифінг", d: "2 хвилини про правила" },
        { t: "Тренування 3 × 3", d: "спробувати без людей і без поспіху" },
        { t: "Друзі", d: "надішліть код кімнати — і гра почалась" },
      ],
      btn: "Почати операцію",
      small: "Цей лист — одноразовий. Розсилок без вашої згоди не буде.",
      why: "Ви отримали цей лист, бо щойно зареєструвались на spylingo.com.",
    },
    linked: {
      subject: "До Spylingo підключено вхід через Google",
      tag: "БЕЗПЕКА",
      title: "Google підключено",
      lead: `До акаунта ${nick} додали вхід через Google. Тепер можна входити й паролем, і через Google.`,
      rows: true,
      btn: "Це був не я",
      small: "Кнопка відв’яже Google і завершить усі сесії.",
      why: SECURITY_WHY.uk,
    },
  };
  const en: Record<MailKind, Copy> = {
    verify: {
      subject: `Your Spylingo code: ${code}`,
      tag: "CONFIRMATION",
      title: "Confirm your email",
      lead: `Hi, ${nick}! One more step and your clearance is issued. Enter this code on the sign-up page:`,
      codeLbl: "CODE VALID FOR 15 MINUTES",
      btn: "Confirm email",
      small: "The button opens the page with the code already filled in. Did not sign up for Spylingo? Just ignore this letter — an unconfirmed account is deleted after 7 days.",
      why: "You received this letter because this address was used to sign up on spylingo.com.",
    },
    reset: {
      subject: `Spylingo password reset code: ${code}`,
      tag: "PASSWORD RESET",
      title: "Your new password code",
      lead: `Someone (hopefully you) asked to reset the password of the account ${nick}.`,
      codeLbl: "CODE VALID FOR 15 MINUTES",
      btn: "Enter the code",
      small: "Did not ask for it? Do nothing — the password stays the same. If these letters keep coming, write to us.",
      why: REQUESTED_WHY.en,
    },
    changed: {
      subject: "Your Spylingo password was changed",
      tag: "SECURITY",
      title: "Password changed",
      lead: `The password of the account ${nick} has just been changed. If it was you, all is well and there is nothing to do.`,
      rows: true,
      btn: "It was not me — secure the account",
      small: "The button resets the password, ends all sessions and helps you recover access through your email.",
      why: SECURITY_WHY.en,
    },
    googleOnly: {
      subject: "Your Spylingo account signs in with Google",
      tag: "PASSWORD RESET",
      title: "No password — you have Google",
      lead: `You asked to reset a password, but the account ${nick} signs in with Google. No password is needed.`,
      btn: "Sign in with Google",
      small: "Want a password as well? After signing in add one in Profile → Security. Did not ask for a reset — ignore this letter.",
      why: REQUESTED_WHY.en,
    },
    welcome: {
      subject: "Welcome to the squad, agent!",
      tag: "CLEARANCE ISSUED",
      title: "Welcome to the squad, agent!",
      lead: `Your email is confirmed and the account ${nick} is active. Where to start:`,
      items: [
        { t: "Briefing", d: "2 minutes on the rules" },
        { t: "Training 3 × 3", d: "try it with no people and no rush" },
        { t: "Friends", d: "send the room code and the game is on" },
      ],
      btn: "Start the operation",
      small: "This letter is one-off. There will be no mailings without your consent.",
      why: "You received this letter because you have just signed up on spylingo.com.",
    },
    linked: {
      subject: "Google sign-in was added to Spylingo",
      tag: "SECURITY",
      title: "Google connected",
      lead: `Sign-in with Google was added to the account ${nick}. You can now sign in with the password or with Google.`,
      rows: true,
      btn: "It was not me",
      small: "The button unlinks Google and ends all sessions.",
      why: SECURITY_WHY.en,
    },
  };
  return (lang === "en" ? en : uk)[kind];
}

const web = () => (process.env.PUBLIC_WEB_URL || "http://localhost:3000").replace(/\/$/, "");

function link(kind: MailKind, lang: MailLang, v: MailVars): string {
  const q = new URLSearchParams();
  if (v.email) q.set("e", v.email);
  if (v.code) q.set("c", String(v.code));
  const qs = q.toString() ? `?${q.toString()}` : "";
  switch (kind) {
    case "verify":
      return `${web()}/${lang}/verify${qs}`;
    case "reset":
      return `${web()}/${lang}/reset${qs}`;
    case "changed":
      return `${web()}/${lang}/reset`;
    case "googleOnly":
      return `${web()}/${lang}/login`;
    case "linked":
      return `${web()}/${lang}/profile`;
    default:
      return `${web()}/${lang}`;
  }
}

function whenText(lang: MailLang, d: Date): string {
  const f = new Intl.DateTimeFormat(lang === "uk" ? "uk-UA" : "en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Kyiv" });
  return `${f.format(d)} (${lang === "uk" ? "Київ" : "Kyiv"})`;
}

function rowsOf(kind: MailKind, lang: MailLang, v: MailVars): { k: string; v: string }[] {
  const uk = lang === "uk";
  const rows = [{ k: uk ? "Коли" : "When", v: whenText(lang, v.when ?? new Date()) }];
  if (kind === "linked" && v.googleEmail) rows.unshift({ k: "Google", v: String(v.googleEmail) });
  if (kind === "changed" && v.device) rows.push({ k: uk ? "Пристрій" : "Device", v: String(v.device) });
  if (kind === "changed" && v.place) rows.push({ k: uk ? "Де" : "Where", v: String(v.place) });
  return rows;
}

export function render(kind: MailKind, vars: MailVars = {}, opts: { dark?: boolean } = {}): Rendered {
  const lang: MailLang = vars.lang === "en" ? "en" : "uk";
  const code = vars.code ? formatCode(vars.code) : "";
  const nick = String(vars.nickname ?? (lang === "uk" ? "агент" : "agent"));
  const c = copy(kind, lang, nick, code);
  const url = link(kind, lang, vars);
  const pal = opts.dark ? DARK : LIGHT;
  const danger = DANGER.has(kind);
  const btnBg = danger ? "#A83019" : pal.btnBg;
  const btnFg = danger ? "#FFFDF8" : pal.btnFg;
  const rows = c.rows ? rowsOf(kind, lang, vars) : [];
  const footer = process.env.MAIL_LEGAL_FOOTER || "Spylingo";
  const help = `${web()}/${lang}/help`;
  const privacy = `${web()}/${lang}/privacy`;
  const noReply = lang === "uk" ? "Не відповідайте на цей лист — скринька не читається. Питання:" : "Do not reply to this letter — the mailbox is not read. Questions:";
  const privacyLbl = lang === "uk" ? "Конфіденційність" : "Privacy";
  const F = "font-family:Onest,Arial,Helvetica,sans-serif;";
  const H = "font-family:Unbounded,Arial,Helvetica,sans-serif;";
  const M = "font-family:'JetBrains Mono',Courier,monospace;";

  const codeBlock = code
    ? `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="codebg" align="center" bgcolor="${pal.codeBg}" style="background:${pal.codeBg};border:2px dashed ${pal.ink};border-radius:14px;padding:18px 12px"><div class="mute" style="${M}font-size:11px;letter-spacing:.14em;color:${pal.mute}">${esc(c.codeLbl)}</div><div class="ink" style="${M}font-size:36px;font-weight:600;letter-spacing:.3em;padding-top:6px;color:${pal.ink}">${esc(code)}</div></td></tr></table></td></tr>`
    : "";
  const list = c.items
    ? `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${c.items
        .map(
          (i, n) =>
            `<tr><td width="38" valign="top" style="padding:0 0 10px"><div class="num" style="${H}width:26px;height:26px;line-height:26px;border-radius:13px;background:${pal.ink};color:${pal.card};font-size:12px;font-weight:800;text-align:center">${n + 1}</div></td><td class="text" style="${F}padding:0 0 10px;font-size:15px;line-height:1.5;color:${pal.text}"><b class="ink" style="color:${pal.ink}">${esc(i.t)}</b> — ${esc(i.d)}</td></tr>`,
        )
        .join("")}</table></td></tr>`
    : "";
  const meta = rows.length
    ? `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="codebg" bgcolor="${pal.codeBg}" style="background:${pal.codeBg};border-radius:12px;padding:14px 16px"><table role="presentation" cellpadding="0" cellspacing="0" border="0">${rows
        .map(
          (r) =>
            `<tr><td class="mute" width="92" valign="top" style="${F}font-size:14px;line-height:1.5;color:${pal.mute};padding:0 12px 4px 0">${esc(r.k)}</td><td class="ink" style="${F}font-size:14px;line-height:1.5;font-weight:600;color:${pal.ink};padding:0 0 4px">${esc(r.v)}</td></tr>`,
        )
        .join("")}</table></td></tr></table></td></tr>`
    : "";

  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(c.subject)}</title>
<style>
@media only screen and (max-width:620px){.wrap{width:100%!important}.inner{padding:22px 18px 24px!important}.h1{font-size:22px!important}.codeval{font-size:28px!important}}
@media (prefers-color-scheme: dark){.bgpage{background:${DARK.page}!important}.bgcard{background:${DARK.card}!important;border-color:${DARK.line}!important}.ink{color:${DARK.ink}!important}.text{color:${DARK.text}!important}.mute{color:${DARK.mute}!important}.codebg{background:${DARK.codeBg}!important;border-color:${DARK.ink}!important}.btn{background:${danger ? "#A83019" : DARK.btnBg}!important;color:${danger ? "#FFFDF8" : DARK.btnFg}!important}.num{background:${DARK.ink}!important;color:${DARK.card}!important}}
[data-ogsc] .bgpage{background:${DARK.page}!important}[data-ogsc] .bgcard{background:${DARK.card}!important}[data-ogsc] .ink{color:${DARK.ink}!important}[data-ogsc] .text{color:${DARK.text}!important}[data-ogsc] .mute{color:${DARK.mute}!important}[data-ogsc] .codebg{background:${DARK.codeBg}!important}[data-ogsc] .btn{background:${danger ? "#A83019" : DARK.btnBg}!important;color:${danger ? "#FFFDF8" : DARK.btnFg}!important}
</style></head>
<body class="bgpage" style="margin:0;padding:0;background:${pal.page}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="bgpage" bgcolor="${pal.page}" style="background:${pal.page}"><tr><td align="center" style="padding:28px 12px 32px">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%">
<tr><td style="padding:0 4px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="ink" style="${H}font-size:17px;color:${pal.ink}"><b style="font-weight:800">Spy</b><span style="font-weight:500">lingo</span></td><td align="right" class="mute" style="${M}font-size:10.5px;letter-spacing:.12em;color:${pal.mute}">${esc(c.tag)}</td></tr></table></td></tr>
<tr><td class="bgcard" bgcolor="${pal.card}" style="background:${pal.card};border:1.5px solid ${pal.line};border-radius:18px">
<div style="height:8px;line-height:8px;font-size:0;background:${BAND[kind]};border-radius:16px 16px 0 0">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="inner" style="padding:32px 32px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="bottom"><h1 class="ink h1" style="${H}margin:0;font-size:26px;font-weight:800;line-height:1.15;color:${pal.ink}">${esc(c.title)}</h1></td><td width="96" align="right" valign="bottom"><img src="${web()}/mail/${kind}.png" alt="" width="96" height="96" style="display:block;width:96px;height:96px;border:0"></td></tr></table></td></tr>
<tr><td class="text" style="${F}padding:0 0 18px;font-size:16px;line-height:1.6;color:${pal.text}">${esc(c.lead)}</td></tr>
${codeBlock}${list}${meta}
<tr><td style="padding:0 0 18px"><a class="btn" href="${esc(url)}" style="${F}display:block;text-align:center;text-decoration:none;font-weight:700;font-size:16px;padding:16px 20px;border-radius:12px;background:${btnBg};color:${btnFg}">${esc(c.btn)}</a></td></tr>
<tr><td class="mute" style="${F}font-size:13.5px;line-height:1.55;color:${pal.mute}">${esc(c.small)}</td></tr>
</table></td></tr></table></td></tr>
<tr><td class="mute" style="${F}padding:18px 6px 0;font-size:12px;line-height:1.55;color:${pal.mute}">${esc(c.why)}<br>${esc(noReply)} <a href="${esc(help)}" class="mute" style="color:${pal.mute}">spylingo.com/help</a><br>${esc(footer)} · <a href="${esc(privacy)}" class="mute" style="color:${pal.mute}">${esc(privacyLbl)}</a></td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    c.title,
    "",
    c.lead,
    ...(code ? ["", `${c.codeLbl}: ${code}`] : []),
    ...(c.items ? ["", ...c.items.map((i, n) => `${n + 1}. ${i.t} — ${i.d}`)] : []),
    ...(rows.length ? ["", ...rows.map((r) => `${r.k}: ${r.v}`)] : []),
    "",
    `${c.btn}: ${url}`,
    "",
    c.small,
    "",
    c.why,
    `${help} · ${footer}`,
  ].join("\n");

  return { subject: c.subject, html, text };
}
