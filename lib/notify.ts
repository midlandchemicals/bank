import "server-only";
import type { Tx } from "@/lib/db";
import type { Role } from "@/lib/rules";

/**
 * One place for every notification.
 *
 * notify() writes the in-app inbox rows inside the same transaction as the
 * change it reports (so a claim never changes without its notification),
 * and queues the message for any external channels, which are sent after
 * the transaction commits.
 *
 * To add Teams or NHS.net email later, register a Channel that sends via
 * Microsoft Graph (chatMessage / sendMail). Message text must never contain
 * pay amounts: keep it to claim number, names, activity and status.
 */
export type Audience = { role: Role } | { userId: string };

export interface Message {
  claimId: number;
  to: Audience;
  text: string;
}

export interface Channel {
  name: string;
  send(messages: Message[]): Promise<void>;
}

const channels: Channel[] = [];
export function registerChannel(c: Channel) {
  channels.push(c);
}

const MONEY = /£\s?\d/;

export class Outbox {
  private queue: Message[] = [];

  async notify(tx: Tx, m: Message): Promise<void> {
    if (MONEY.test(m.text)) throw new Error("Notifications must not include pay amounts");
    const text = m.text.length > 300 ? m.text.slice(0, 297) + "…" : m.text;
    if ("role" in m.to) await tx`select bank.notify(${m.claimId}, ${m.to.role}::bank.app_role, null, ${text})`;
    else await tx`select bank.notify(${m.claimId}, null, ${m.to.userId}::uuid, ${text})`;
    this.queue.push({ ...m, text });
  }

  /** Call after the transaction has committed. External failures never undo the change. */
  async flush(): Promise<void> {
    const batch = this.queue.splice(0);
    if (!batch.length) return;
    await Promise.allSettled(channels.map((c) => c.send(batch)));
  }
}
