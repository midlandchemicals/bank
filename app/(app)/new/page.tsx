import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { pageData } from "@/lib/page-data";
import { PRESETS, applyPreset, type CheckClaim } from "@/lib/rules";
import { NewClaimForm, type Draft } from "./NewClaimForm";

export default async function NewClaimPage({ searchParams }: { searchParams: Promise<{ edit?: string; preset?: string; correct?: string }> }) {
  const me = await requireUser(["clinician"]);
  const sp = await searchParams;
  const { claims, settings, today } = await pageData(me);
  const mine = claims.filter((c) => c.clinicianId === me.id);

  const editing = sp.edit ? mine.find((c) => c.id === Number(sp.edit) && c.status === "queried") : undefined;
  if (sp.edit && !editing) redirect("/mine");
  const correcting = sp.correct ? mine.find((c) => c.id === Number(sp.correct) && c.status === "green") : undefined;
  if (sp.correct && !correcting) redirect("/mine");

  const from = editing ?? correcting;
  let draft: Draft = from
    ? { activity: from.activity, workDate: from.workDate, start: from.start, end: from.end, details: from.details, costCode: from.costCode }
    : {
        activity: "Weekday extra session",
        workDate: today,
        start: "08:00",
        end: "13:00",
        details: "",
        costCode: settings.costCodes.includes("Core anaesthetics") ? "Core anaesthetics" : settings.costCodes[0],
      };
  const presetIndex = sp.preset != null && PRESETS[Number(sp.preset)] ? Number(sp.preset) : -1;
  if (presetIndex >= 0) draft = applyPreset(draft, PRESETS[presetIndex]);

  const others: CheckClaim[] = mine.map((c) => ({ id: c.id, clinicianId: c.clinicianId, activity: c.activity, workDate: c.workDate, start: c.start, end: c.end }));

  return (
    <NewClaimForm
      key={`${sp.edit ?? ""}-${sp.correct ?? ""}-${sp.preset ?? ""}`}
      initial={draft}
      initialPreset={presetIndex}
      editing={editing?.id ?? null}
      correcting={correcting?.id ?? null}
      settings={settings}
      grade={me.grade}
      userId={me.id}
      others={others}
      today={today}
    />
  );
}
