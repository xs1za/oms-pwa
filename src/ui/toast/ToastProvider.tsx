import { createContext, useCallback, useContext, useMemo, useRef, useState, type PropsWithChildren } from "react";

type Toast = { id: number; message: string; kind: "info" | "error" };
type ToastContextValue = { showToast: (message: string, kind?: Toast["kind"]) => void };

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: PropsWithChildren) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const showToast = useCallback((message: string, kind: Toast["kind"] = "info") => {
    const id = ++nextId.current;
    setToasts((current) => [...current, { id, message, kind }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" aria-live="polite" aria-relevant="additions text">
        {toasts.map((toast) => (
          <div className={`toast toast--${toast.kind}`} key={toast.id} role={toast.kind === "error" ? "alert" : "status"}>
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context.showToast;
}

export function useOptionalToast() {
  const context = useContext(ToastContext);
  return useCallback(
    (message: string, kind: Toast["kind"] = "info") => {
      context?.showToast(message, kind);
    },
    [context],
  );
}
