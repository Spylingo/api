const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const paragraphs = (text: string): string =>
  text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

/**
 * The body of an admin reply. Plain: just the paragraphs (looks like a person wrote it).
 * Branded: the same text in the Spylingo card (table layout, inline styles, works in Outlook).
 */
export function renderReply(
  text: string,
  branded: boolean,
  opts: { preheader?: string; footerHtml?: string; footerText?: string } = {},
): { html: string; text: string } {
  const body = paragraphs(text);
  const pre = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(opts.preheader)}</div>`
    : "";
  const extraHtml = opts.footerHtml ? `<br>${opts.footerHtml}` : "";
  const extraText = opts.footerText ? `\n${opts.footerText}` : "";
  if (!branded) {
    return {
      html: `${pre}<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#17171A">${body}${opts.footerHtml ? `<p style="margin:18px 0 0;font-size:12px;color:#6B675E">${opts.footerHtml}</p>` : ""}</div>`,
      text: text.trim() + (opts.footerText ? `\n\n--${extraText}` : ""),
    };
  }
  const footer = process.env.MAIL_LEGAL_FOOTER || "Spylingo";
  return {
    html: `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"></head>
<body style="margin:0;padding:0;background:#EDE8DC">${pre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#EDE8DC"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%">
<tr><td style="padding:0 4px 14px;font-family:Arial,Helvetica,sans-serif;font-size:17px;color:#17171A"><b>Spy</b>lingo</td></tr>
<tr><td bgcolor="#FFFDF8" style="background:#FFFDF8;border:1.5px solid #17171A;border-radius:18px"><div style="height:8px;line-height:8px;font-size:0;background:#F2C230;border-radius:16px 16px 0 0">&nbsp;</div>
<div style="padding:26px 30px 8px;font-family:Arial,Helvetica,sans-serif;font-size:15.5px;line-height:1.6;color:#3A3935">${body}</div></td></tr>
<tr><td style="padding:16px 6px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6B675E">${esc(footer)}${extraHtml}</td></tr>
</table></td></tr></table></body></html>`,
    text: `${text.trim()}\n\n--\n${footer}${extraText}`,
  };
}
