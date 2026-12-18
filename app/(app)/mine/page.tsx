import { requireUser } from "@/lib/auth";
import { pageData, viewer } from "@/lib/page-data";
import { MineView } from "./MineView";

export default async function MinePage() {
  const me = await requireUser(["clinician"]);
  const { claims } = await pageData(me);
  return <MineView viewer={viewer(me)} claims={claims.filter((c) => c.clinicianId === me.id)} />;
}
