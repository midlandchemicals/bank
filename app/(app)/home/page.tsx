import { requireUser } from "@/lib/auth";
import { pageData, viewer } from "@/lib/page-data";
import { HomeView } from "./HomeView";

export default async function HomePage() {
  const me = await requireUser(["clinician"]);
  const { claims, today } = await pageData(me);
  return <HomeView me={{ name: me.name, grade: me.grade, esr: me.esr }} viewer={viewer(me)} claims={claims.filter((c) => c.clinicianId === me.id)} today={today} />;
}
