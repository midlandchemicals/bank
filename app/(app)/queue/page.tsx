import { requireUser } from "@/lib/auth";
import { pageData, viewer } from "@/lib/page-data";
import { QueueView } from "./QueueView";

export default async function QueuePage() {
  const me = await requireUser(["primary_verifier", "final_verifier"]);
  const { claims, today } = await pageData(me);
  return <QueueView viewer={viewer(me)} claims={claims} today={today} />;
}
