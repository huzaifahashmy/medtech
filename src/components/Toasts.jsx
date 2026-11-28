import { useCallback, useMemo, useRef, useState } from "react";
import { ToastCtx } from "../lib/toast";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

const ICON = { error: AlertTriangle, success: CheckCircle2, info: Info };

export function ToastProvider({ children }) {
    const [items, setItems] = useState([]);
    const id = useRef(0);
    const dismiss = useCallback((k) => setItems((xs) => xs.filter((x) => x.id !== k)), []);
    const push = useCallback(
        (kind, title, msg) => {
            const k = ++id.current;
            setItems((xs) => [...xs.slice(-3), { id: k, kind, title, msg }]);
            setTimeout(() => dismiss(k), kind === "error" ? 7000 : 4000);
        },
        [dismiss],
    );
    const api = useMemo(
        () => ({
            error: (t, m) => push("error", t, m),
            success: (t, m) => push("success", t, m),
            info: (t, m) => push("info", t, m),
        }),
        [push],
    );
    return (
        <ToastCtx.Provider value={api}>
            {children}
            <div className="toasts" role="status" aria-live="polite">
                {items.map((t) => {
                    const I = ICON[t.kind];
                    return (
                        <div key={t.id} className={`toast toast-${t.kind}`}>
                            <I size={18} aria-hidden />
                            <div>
                                <b>{t.title}</b>
                                {t.msg && <p>{t.msg}</p>}
                            </div>
                            <button className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                                <X size={16} />
                            </button>
                        </div>
                    );
                })}
            </div>
        </ToastCtx.Provider>
    );
}

