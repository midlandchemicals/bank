import { Shell, type NavItem } from "@/components/Shell";
import { requireUser } from "@/lib/auth";
import { loadBadges } from "@/lib/claims";
import { asUser } from "@/lib/db";
import { DEMO_PEOPLE, DEMO_SWITCHER, demoEmail } from "@/lib/demo";
import { env } from "@/lib/env";
import { initials } from "@/lib/format";
import type { Role } from "@/lib/rules";

const roleLine = (role: Role, grade?: string | null, title?: string | null) =>
  role === "clinician" ? `Clinician${grade ? " · " + grade : ""}` : role === "primary_verifier" ? "Primary verifier" : role === "final_verifier" ? "Final verifier" : (title ?? "Admin");

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  const b = await asUser(me.id, (tx) => loadBadges(tx, me.id));

  let nav: NavItem[];
  if (me.role === "clinician") {
    nav = [
      { href: "/home", icon: "home", label: "Home" },
      { href: "/new", icon: "plus", label: "New claim" },
      { href: "/mine", icon: "list", label: "My claims", count: b.queried, hot: true },
      { href: "/inbox", icon: "inbox", label: "Inbox", count: b.unread, hot: true },
    ];
  } else if (me.role === "admin") {
    nav = [
      { href: "/admin", icon: "users", label: "Users" },
      { href: "/admin/settings", icon: "settings", label: "Pay rules" },
      { href: "/admin/log", icon: "log", label: "Admin log" },
    ];
  } else {
    nav = [
      { href: "/overview", icon: "chart", label: "Overview" },
      { href: "/queue", icon: "queue", label: "Verify", count: me.role === "primary_verifier" ? b.red : b.amber },
      { href: "/inbox", icon: "inbox", label: "Inbox", count: b.unread, hot: true },
    ];
  }

  const demo = env.demoMode
    ? DEMO_SWITCHER.map((k) => DEMO_PEOPLE.find((p) => p.key === k)!).map((p) => ({
        key: p.key,
        email: demoEmail(p.key),
        name: p.name,
        sub: roleLine(p.role, p.grade, p.title),
        initials: initials(p.name),
      }))
    : null;

  return (
    <Shell nav={nav} demo={demo} me={{ name: me.name, email: me.email, sub: roleLine(me.role, me.grade, me.title), initials: initials(me.name) }}>
      {children}
    </Shell>
  );
}
