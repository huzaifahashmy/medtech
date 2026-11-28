import { useCallback, useEffect, useRef, useState } from "react";
import { getHealth } from "../api";

const store = {
    get(k, d) {
        try {
            const v = localStorage.getItem(k);
            return v == null ? d : v;
        } catch {
            return d;
        }
    },
    set(k, v) {
        try {
            localStorage.setItem(k, v);
        } catch {
            /* storage unavailable (private mode) — preference just won't persist */
        }
    },
};

const systemTheme = () => (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function useTheme() {
    const [theme, setTheme] = useState(() => store.get("nt-theme", systemTheme()));
    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        store.set("nt-theme", theme);
    }, [theme]);
    return [theme, () => setTheme((t) => (t === "light" ? "dark" : "light"))];
}

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Eases a number towards its target, so a score visibly moves when an input changes. */
export function useAnimated(target, ms = 450) {
    const [v, setV] = useState(target);
    const from = useRef(target);
    useEffect(() => {
        const a = from.current, t0 = performance.now(), dur = reduceMotion() ? 0 : ms;
        let raf = 0;
        const step = (t) => {
            const k = dur ? Math.min(1, (t - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3);
            const x = a + (target - a) * e;
            from.current = x;
            setV(x);
            if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [target, ms]);
    return v;
}

export function useDebounced(value, ms = 250) {
    const [v, setV] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setV(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return v;
}

/** Polls /health: every 20 s while online, every 4 s while offline. */
export function useBackendHealth() {
    const [state, setState] = useState({ status: "checking", info: null });
    const timer = useRef(0);
    const alive = useRef(true);
    const check = useCallback(async function poll() {
        clearTimeout(timer.current);
        let ok = false;
        try {
            const info = await getHealth();
            ok = true;
            if (alive.current) setState({ status: "online", info });
        } catch {
            if (alive.current) setState((s) => ({ status: "offline", info: s.info }));
        }
        if (alive.current) timer.current = setTimeout(poll, ok ? 20000 : 4000);
    }, []);
    useEffect(() => {
        alive.current = true;
        const t = setTimeout(check, 0);
        return () => {
            alive.current = false;
            clearTimeout(t);
            clearTimeout(timer.current);
        };
    }, [check]);
    return { ...state, retry: check };
}

export function useMediaQuery(q) {
    const [m, setM] = useState(() => window.matchMedia(q).matches);
    useEffect(() => {
        const mq = window.matchMedia(q);
        const on = () => setM(mq.matches);
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    }, [q]);
    return m;
}
