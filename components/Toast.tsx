"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";

const Ctx = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [text, setText] = useState("");
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((t: string) => {
    setText(t);
    setOn(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), 2800);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className={`toast${on ? " on" : ""}`} role="status">
        {text}
      </div>
    </Ctx.Provider>
  );
}
