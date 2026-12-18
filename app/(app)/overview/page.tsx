import { requireUser } from "@/lib/auth";
import { pageData, viewer } from "@/lib/page-data";
import { OverviewView } from "./OverviewView";

export default async function OverviewPage() {
  const me = await requireUser(["primary_verifier", "final_verifier"]);
  const { claims, today } = await pageData(me);
  return <OverviewView me={{ name: me.name, title: me.title }} viewer={viewer(me)} claims={claims} today={today} />;
}
