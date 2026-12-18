"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { demoSignIn, signOut } from "@/app/actions";
import { Brand } from "./Brand";
import { Icon, type IconName } from "./icons";
import { ToastProvider } from "./Toast";

export interface NavItem {
  href: string;
  icon: IconName;
  label: string;
  count?: number;
  hot?: boolean;
}

export interface Person {
  key?: string;
  name: string;
  sub: string;
  initials: string;
}

export function Shell({
  nav,
  me,
  demo,
  children,
}: {
  nav: NavItem[];
  me: Person & { email: string };
  demo: (Person & { key: string; email: string })[] | null;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const isOn = (href: string) =>
    path === href || (path.startsWith(href + "/") && !nav.some((n) => n.href !== href && n.href.startsWith(href) && path.startsWith(n.href)));

  return (
    <ToastProvider>
      <div className="mtop">
        <Brand />
        <div className="us">
          {demo ? (
            demo.map((u) => (
              <form key={u.key} action={demoSignIn.bind(null, u.key)}>
                <button className={u.email === me.email ? "on" : ""} aria-label={`Switch to ${u.name}, ${u.sub}`}>
                  <span className="av">{u.initials}</span>
                </button>
              </form>
            ))
          ) : (
            <form action={signOut}>
              <button className="on" aria-label={`Signed in as ${me.name}. Sign out`} title="Sign out">
                <span className="av">{me.initials}</span>
              </button>
            </form>
          )}
        </div>
      </div>
      <div className="app">
        <aside className="side">
          <Brand />
          <nav className="nav" aria-label="Main">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className={isOn(n.href) ? "on" : ""} aria-current={isOn(n.href) ? "page" : undefined}>
                <Icon name={n.icon} />
                {n.label}
                {n.count ? <span className={`c${n.hot ? " hot" : ""}`}>{n.count}</span> : null}
              </Link>
            ))}
          </nav>
          <div className="acct">
            {demo ? (
              <>
                <div className="lbl">Demo · switch user</div>
                {demo.map((u) => (
                  <form key={u.key} action={demoSignIn.bind(null, u.key)}>
                    <button className={u.email === me.email ? "on" : ""}>
                      <span className="av">{u.initials}</span>
                      <span className="who">
                        {u.name}
                        <small>{u.sub}</small>
                      </span>
                    </button>
                  </form>
                ))}
              </>
            ) : (
              <>
                <div className="lbl">Signed in</div>
                <div className="me">
                  <span className="av">{me.initials}</span>
                  <span className="who">
                    {me.name}
                    <small>{me.sub}</small>
                  </span>
                </div>
              </>
            )}
            <a className="reset" href="/api/my-data">
              Download my data
            </a>
            <form action={signOut}>
              <button className="reset" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </aside>
        <main className="main" id="main">
          {children}
        </main>
      </div>
      <nav className="tabs" aria-label="Main">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className={isOn(n.href) ? "on" : ""}>
            <Icon name={n.icon} />
            {n.label}
            {n.count ? <span className="c">{n.count}</span> : null}
          </Link>
        ))}
      </nav>
    </ToastProvider>
  );
}
