export interface InboundAttachment {
  name: string;
  contentType: string;
  size: number;
  /** temporary link: Resend removes it after a while, so the file is copied to our storage */
  downloadUrl: string;
}

export interface InboundEmail {
  from: string;
  to: string;
  subject: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  html: string | null;
  text: string | null;
  attachments: InboundAttachment[];
}

/** Reads a received letter (body, headers, attachments) from Resend; a seam so the inbox is testable. */
export interface InboundSource {
  fetch(emailId: string): Promise<InboundEmail>;
  download(url: string): Promise<Buffer>;
}

const API = "https://api.resend.com";

/** `Name <a@b.co>` -> `a@b.co`, lower-cased. */
export const bareAddress = (value: string): string => {
  const m = /<([^>]+)>/.exec(value);
  return (m ? m[1] : value).trim().toLowerCase();
};

export class ResendInbound implements InboundSource {
  constructor(private readonly apiKey: string) {}

  private async json<T>(path: string): Promise<T> {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${this.apiKey}` } });
    if (!res.ok) throw new Error(`Resend responded ${res.status} for ${path}`);
    return (await res.json()) as T;
  }

  async fetch(emailId: string): Promise<InboundEmail> {
    const e = await this.json<{
      from: string;
      to: string[] | string;
      subject?: string;
      html?: string | null;
      text?: string | null;
      message_id?: string;
      headers?: Record<string, string>;
      attachments?: { id: string; filename?: string; content_type?: string; size?: number }[];
    }>(`/emails/receiving/${encodeURIComponent(emailId)}`);

    const headers = Object.fromEntries(Object.entries(e.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const ids = (v?: string) => (v ? (v.match(/<[^>]+>/g) ?? [v.trim()]) : []);

    const attachments: InboundAttachment[] = [];
    for (const a of e.attachments ?? []) {
      const meta = await this.json<{ download_url?: string }>(
        `/emails/receiving/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(a.id)}`,
      );
      if (meta.download_url) {
        attachments.push({
          name: a.filename ?? "file",
          contentType: a.content_type ?? "application/octet-stream",
          size: a.size ?? 0,
          downloadUrl: meta.download_url,
        });
      }
    }

    return {
      from: e.from,
      to: Array.isArray(e.to) ? (e.to[0] ?? "") : e.to,
      subject: e.subject ?? "",
      messageId: e.message_id ?? headers["message-id"] ?? null,
      inReplyTo: ids(headers["in-reply-to"])[0] ?? null,
      references: ids(headers["references"]),
      html: e.html ?? null,
      text: e.text ?? null,
      attachments,
    };
  }

  async download(url: string): Promise<Buffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Attachment download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}
