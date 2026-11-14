import { Injectable, Logger, Optional } from "@nestjs/common";
import { LogProvider, MailMessage, MailProvider, ResendProvider } from "./mail.provider";
import { MailKind, MailVars, render } from "./templates";

export type { MailKind, MailVars } from "./templates";

export function maskEmail(email: string): string {
  const [name = "", domain = ""] = String(email).split("@");
  return `${name.slice(0, 1)}***@${domain}`;
}

/**
 * Transactional (service) mail: renders a template and hands it to the provider
 * (Resend with RESEND_API_KEY, the log otherwise). A delivery failure is logged and
 * never breaks the request: the user can always ask for a new letter.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger("Mail");
  private readonly provider: MailProvider;

  constructor(@Optional() provider?: MailProvider) {
    this.provider = provider ?? MailService.pickProvider();
  }

  static pickProvider(): MailProvider {
    const key = process.env.RESEND_API_KEY;
    return key ? new ResendProvider(key) : new LogProvider();
  }

  /** A hand-written letter (admin replies): unlike `send`, a failure is thrown so the admin sees it. */
  sendRaw(message: MailMessage): Promise<{ id: string }> {
    return this.provider.send(message);
  }

  sendBatch(messages: MailMessage[]): Promise<{ id: string }[]> {
    return this.provider.sendBatch(messages);
  }

  async send(kind: MailKind, to: string, vars: MailVars = {}): Promise<void> {
    try {
      const { subject, html, text } = render(kind, { email: to, ...vars });
      await this.provider.send({
        from: process.env.MAIL_FROM_NOREPLY || "Spylingo <noreply@spylingo.com>",
        to,
        subject,
        html,
        text,
      });
    } catch (e) {
      this.logger.error(`[${kind}] to ${maskEmail(to)} failed: ${(e as Error).message}`);
    }
  }
}
