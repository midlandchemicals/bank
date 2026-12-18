import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { DEMO_PEOPLE, DEMO_SWITCHER } from "@/lib/demo";
import { env } from "@/lib/env";
import { initials } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/rules";
import { LoginForm } from "./LoginForm";

const ERRORS: Record<string, string> = {
  link: "That sign-in link has expired or was already used. Ask for a new one.",
  sso: "Microsoft sign-in isn't available right now.",
  demo: "Demo sign-in failed. Check the demo accounts have been seeded.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const me = await getCurrentUser();
  if (me) redirect(homeFor(me.role));
  const { error } = await searchParams;
  const demo = env.demoMode
    ? DEMO_SWITCHER.map((k) => DEMO_PEOPLE.find((p) => p.key === k)!).map((p) => ({
        key: p.key,
        name: p.name,
        sub: p.role === "clinician" ? `Clinician · ${p.grade}` : ROLE_LABEL[p.role],
        initials: initials(p.name),
      }))
    : null;
  return (
    <div className="login">
      <div className="card">
        <Brand />
        <h1 style={{ fontSize: 26 }}>Sign in</h1>
        <p style={{ color: "var(--mute)", margin: "6px 0 18px" }}>Claim and verify additional hours work.</p>
        {error && ERRORS[error] && <div className="err" style={{ marginBottom: 12 }}>{ERRORS[error]}</div>}
        <LoginForm azure={env.azureEnabled} demo={demo} />
      </div>
    </div>
  );
}
