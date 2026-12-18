import { InboxView } from "./InboxView";
import { requireUser } from "@/lib/auth";
import { loadInbox } from "@/lib/claims";
import { asUser } from "@/lib/db";

export default async function InboxPage() {
  const me = await requireUser(["clinician", "primary_verifier", "final_verifier"]);
  const notes = await asUser(me.id, loadInbox);
  return <InboxView notes={notes} />;
}
