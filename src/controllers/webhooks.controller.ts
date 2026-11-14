import { Body, Controller, Get, Header, HttpCode, Post, Query, Req, UnauthorizedException } from "@nestjs/common";
import { RawBodyRequest } from "@nestjs/common";
import { Request } from "express";

import { MailCampaignService, MailInboxService } from "@services";
import { verifySvix } from "../services/mail/svix";

/** Called by Resend, not by a browser: authenticated by the Svix signature over the raw body. */
@Controller("webhooks")
export class WebhooksController {
  constructor(
    private readonly inbox: MailInboxService,
    private readonly campaigns: MailCampaignService,
  ) {}

  @Post("resend")
  @HttpCode(200)
  async resend(@Req() req: RawBodyRequest<Request>) {
    const raw = req.rawBody?.toString("utf8") ?? "";
    if (!verifySvix(raw, req.headers, process.env.RESEND_WEBHOOK_SECRET ?? "")) {
      throw new UnauthorizedException("INVALID_SIGNATURE");
    }
    let event: Parameters<MailInboxService["handle"]>[0];
    try {
      event = JSON.parse(raw);
    } catch {
      return { ok: true, handled: false };
    }
    // an error here is a 500: Resend retries the delivery
    const { handled } = await this.inbox.handle(event);
    const counted = await this.campaigns.recordEvent(event);
    return { ok: true, handled: handled || counted };
  }
}

const page = (title: string, body: string, form = "") =>
  `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font-family:Arial,sans-serif;background:#F4F1EA;color:#17171A;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<div style="max-width:420px;background:#FFFDF8;border:1.5px solid #17171A;border-radius:16px;padding:28px"><h1 style="font-size:20px;margin:0 0 12px">${title}</h1><p style="line-height:1.5">${body}</p>${form}</div></body></html>`;

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * "Unsubscribe" from the News letters. GET only shows a button (mail scanners open links, and must not unsubscribe anybody);
 * POST does it: the button here and the one-click request mail clients send for `List-Unsubscribe-Post`.
 */
@Controller("unsubscribe")
export class UnsubscribeController {
  constructor(private readonly campaigns: MailCampaignService) {}

  @Get()
  @Header("Content-Type", "text/html; charset=utf-8")
  show(@Query("t") token: string) {
    return page(
      "Відписатися від новин / Unsubscribe",
      "Ми більше не надсилатимемо новини Spylingo на цю адресу. Сервісні листи (код, безпека) продовжать приходити.<br>We will stop sending Spylingo news to this address. Service letters (codes, security) still arrive.",
      `<form method="post" action="/unsubscribe"><input type="hidden" name="t" value="${escapeAttr(String(token ?? ""))}"><button style="margin-top:12px;height:44px;padding:0 20px;border-radius:10px;border:0;background:#17171A;color:#FFFDF8;font-weight:700;cursor:pointer">Відписатися / Unsubscribe</button></form>`,
    );
  }

  @Post()
  @HttpCode(200)
  @Header("Content-Type", "text/html; charset=utf-8")
  async apply(@Query("t") queryToken: string, @Body("t") bodyToken: string) {
    await this.campaigns.unsubscribe(String(bodyToken ?? queryToken ?? ""));
    return page("Готово / Done", "Ви відписані від новин. / You are unsubscribed from the news.");
  }
}
