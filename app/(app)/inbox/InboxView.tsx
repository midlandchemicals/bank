"use client";
import { useTransition } from "react";
import { markAllRead } from "@/app/actions";
import { Head } from "@/components/claims";
import { useToast } from "@/components/Toast";
import type { Notice } from "@/lib/claims";
import { niceStamp } from "@/lib/format";

export function InboxView({ notes }: { notes: Notice[] }) {
  const unread = notes.filter((n) => !n.read).length;
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <>
      <Head
        title="Inbox"
        sub={`${unread} unread`}
        right={
          unread ? (
            <button className="btn sec" disabled={pending} onClick={() => start(async () => { const r = await markAllRead(); if (!r.ok) toast(r.error); })}>
              Mark all read
            </button>
          ) : null
        }
      />
      <div className="card inbox">
        {notes.length ? (
          notes.map((n) => (
            <div key={n.id} className={`msg${n.read ? "" : " unread"}`}>
              <span className="dot" />
              <div className="t">{n.text}</div>
              <small className="mono">{niceStamp(n.at)}</small>
            </div>
          ))
        ) : (
          <div className="empty">Nothing yet</div>
        )}
      </div>
    </>
  );
}
