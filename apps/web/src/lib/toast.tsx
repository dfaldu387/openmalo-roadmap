import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

// Toasts say what happened and reuse the verb: "Archived", "Saved", "Declined".
export interface ToastInput {
  message: string;
  tone?: "ok" | "error" | "info";
  /** Adds an Undo button, shown for 6 seconds. */
  undo?: () => void | Promise<void>;
  /** Override the default 4 second lifetime. */
  ms?: number;
}
interface Toast extends ToastInput {
  id: number;
}

interface ToastValue {
  toast: (t: ToastInput) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setItems((list) => [...list.slice(-3), { ...input, id }]);
      window.setTimeout(() => dismiss(id), input.ms ?? (input.undo ? 6000 : 4000));
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2"
        role="status"
        aria-live="polite"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-3 rounded-card border border-line bg-raised px-4 py-3 text-sm text-ink shadow-elevated"
          >
            <span
              className={
                t.tone === "error" ? "mt-1.5 size-2 shrink-0 rounded-full bg-risk" : t.tone === "ok" ? "mt-1.5 size-2 shrink-0 rounded-full bg-done" : "mt-1.5 size-2 shrink-0 rounded-full bg-brand"
              }
              aria-hidden="true"
            />
            <p className="flex-1 leading-5">{t.message}</p>
            {t.undo && (
              <button
                type="button"
                className="rounded-input px-2 py-1 font-semibold text-brand hover:bg-surface"
                onClick={() => {
                  void t.undo?.();
                  dismiss(t.id);
                }}
              >
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
