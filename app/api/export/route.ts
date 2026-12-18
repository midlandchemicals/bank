import { getCurrentUser } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { ukStamp } from "@/lib/format";
import { payrollCsv, ukDate, type PayrollRow } from "@/lib/rules";

/** Payroll CSV of final-verified (green) claims. Final verifiers only; each export is logged. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return new Response("Sign in first", { status: 401 });
  if (me.role !== "final_verifier") return new Response("Only final verifiers can export payroll", { status: 403 });

  const rows = await asUser(me.id, async (tx) => {
    const r = await tx`
      select p.esr_number, p.full_name, p.grade, c.work_date, c.start_time::text, c.end_time::text, c.activity,
             c.std_hours, c.enh_hours, c.amount, c.cost_code, f.full_name as final_name, c.final_at
      from bank.claims c
      join bank.profiles p on p.id = c.clinician_id
      join bank.people f on f.id = c.final_by
      where c.status = 'green'
      order by c.work_date, p.full_name, c.id`;
    const out: PayrollRow[] = r.map((x) => ({
      esr: x.esr_number,
      name: x.full_name,
      grade: x.grade,
      workDate: x.work_date,
      start: x.start_time,
      end: x.end_time,
      activity: x.activity,
      stdHours: Number(x.std_hours),
      enhHours: Number(x.enh_hours),
      amount: Number(x.amount),
      costCode: x.cost_code,
      finalBy: x.final_name,
      finalAt: ukStamp(x.final_at),
    }));
    await tx`select bank.record_export(${out.length}, ${out.reduce((s, x) => s + x.amount, 0)})`;
    return out;
  });

  return new Response(payrollCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bank-claims-payroll-${ukDate(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
