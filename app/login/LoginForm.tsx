"use client";
import { useActionState } from "react";
import { demoSignIn, sendMagicLink, signInWithMicrosoft } from "@/app/actions";

export function LoginForm({ azure, demo }: { azure: boolean; demo: { key: string; name: string; sub: string; initials: string }[] | null }) {
  const [state, action, pending] = useActionState(sendMagicLink, {});
  return (
    <>
      {azure && (
        <>
          <form action={signInWithMicrosoft}>
            <button className="btn" style={{ width: "100%" }}>
              Sign in with NHS.net (Microsoft)
            </button>
          </form>
          <div className="or">or</div>
        </>
      )}
      {state.sent ? (
        <div className="qbox" style={{ background: "#e3f1ef", borderColor: "rgba(13,138,128,.35)" }} role="status">
          <b style={{ color: "var(--teal)" }}>Check your email.</b>
          <br />
          If <b style={{ color: "var(--ink)" }}>{state.sent}</b> is registered, a sign-in link is on its way. It works once and expires after an hour.
        </div>
      ) : (
        <form action={action}>
          <label htmlFor="email" className="lbl2">
            Work email
          </label>
          <input className="in" id="email" name="email" type="email" autoComplete="email" required placeholder="name@nhs.net" />
          {state.error && <div className="err">{state.error}</div>}
          <button className={`btn${azure ? " sec" : ""}`} style={{ width: "100%", marginTop: 14 }} disabled={pending}>
            Email me a sign-in link
          </button>
        </form>
      )}
      {demo && (
        <>
          <div className="or">Demo · sample data only</div>
          <div className="demo-users">
            {demo.map((u) => (
              <form key={u.key} action={demoSignIn.bind(null, u.key)}>
                <button style={{ width: "100%" }}>
                  <span className="av">{u.initials}</span>
                  <span className="who">
                    {u.name}
                    <small>{u.sub}</small>
                  </span>
                </button>
              </form>
            ))}
          </div>
        </>
      )}
    </>
  );
}
