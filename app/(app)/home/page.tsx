import { requireUser } from "@/lib/auth";
import { pageData, signedInWith, viewer } from "@/lib/page-data";
import { HomeView } from "./HomeView";

export default async function HomePage() {
  const me = await requireUser(["clinician"]);
  const { claims, settings, today } = await pageData(me);
  return (
    <HomeView
      me={{ name: me.name, grade: me.grade, esr: me.esr, how: signedInWith(me.provider) }}
      viewer={viewer(me)}
      claims={claims.filter((c) => c.clinicianId === me.id)}
      today={today}
      rates={{ std: settings.stdRate, enh: settings.enhRate, from: settings.enhStart, weekend: settings.weekendEnhanced }}
    />
  );
}
