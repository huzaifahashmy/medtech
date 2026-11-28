import { useEffect, useId, useRef, useState } from "react";
import { Info, Minus, Plus, X } from "lucide-react";

export function InfoTip({ text, label = "More information" }) {
    const id = useId();
    return (
        <span className="tip">
            <button type="button" className="tip-btn" aria-label={label} aria-describedby={id}>
                <Info size={14} aria-hidden />
            </button>
            <span role="tooltip" id={id} className="tip-body">
                {text}
            </span>
        </span>
    );
}

export function Toggle({ checked, onChange, label }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={!!checked}
            aria-label={label}
            className={"switch" + (checked ? " on" : "")}
            onClick={() => onChange(checked ? 0 : 1)}
        >
            <span className="switch-knob" />
            <span className="switch-text">{checked ? "Yes" : "No"}</span>
        </button>
    );
}

export function Segmented({ value, options, onChange, label }) {
    const refs = useRef([]);
    const idx = Math.max(0, options.findIndex(([v]) => v === value));
    const onKey = (e) => {
        const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const n = (idx + d + options.length) % options.length;
        onChange(options[n][0]);
        refs.current[n]?.focus();
    };
    return (
        <div className="seg" role="radiogroup" aria-label={label} onKeyDown={onKey}>
            {options.map(([v, text], i) => (
                <button
                    key={text}
                    ref={(el) => (refs.current[i] = el)}
                    type="button"
                    role="radio"
                    aria-checked={value === v}
                    tabIndex={i === idx ? 0 : -1}
                    className={value === v ? "on" : ""}
                    onClick={() => onChange(v)}
                >
                    {text}
                </button>
            ))}
        </div>
    );
}

export function NumberField({ value, onChange, min, max, step, unit, label, error }) {
    const [text, setText] = useState(String(value ?? ""));
    const [prev, setPrev] = useState(value);
    // keep the text box in sync when the value changes from outside (demo case, reset, what-if apply)
    if (value !== prev) {
        setPrev(value);
        if (!(Number(text) === value && text !== "")) setText(String(value ?? ""));
    }
    const commit = (t) => {
        setText(t);
        onChange(t.trim() === "" ? "" : Number(t));
    };
    const bump = (d) => {
        const base = Number.isFinite(value) ? value : min;
        const n = Math.min(max, Math.max(min, Math.round((base + d * step) / step) * step));
        commit(String(+n.toFixed(2)));
    };
    return (
        <div className={"num" + (error ? " invalid" : "")}>
            <button type="button" className="num-btn" aria-label={`Decrease ${label}`} onClick={() => bump(-1)}
                    disabled={Number.isFinite(value) && value <= min}>
                <Minus size={14} />
            </button>
            <input
                type="number"
                inputMode="decimal"
                aria-label={label}
                aria-invalid={!!error}
                min={min}
                max={max}
                step={step}
                value={text}
                onChange={(e) => commit(e.target.value)}
            />
            <span className="num-unit">{unit}</span>
            <button type="button" className="num-btn" aria-label={`Increase ${label}`} onClick={() => bump(1)}
                    disabled={Number.isFinite(value) && value >= max}>
                <Plus size={14} />
            </button>
        </div>
    );
}

export function Modal({ open, onClose, title, icon, children, wide }) {
    const ref = useRef(null);
    useEffect(() => {
        const d = ref.current;
        if (!d) return;
        if (open && !d.open) d.showModal();
        if (!open && d.open) d.close();
    }, [open]);
    return (
        <dialog
            ref={ref}
            className={"modal" + (wide ? " wide" : "")}
            onClose={onClose}
            onClick={(e) => e.target === ref.current && onClose()}
            aria-labelledby="modal-title"
        >
            <div className="modal-inner">
                <header className="modal-head">
                    <h2 id="modal-title">
                        {icon}
                        {title}
                    </h2>
                    <button className="icon-btn" aria-label="Close" onClick={onClose}>
                        <X size={18} />
                    </button>
                </header>
                <div className="modal-body">{open && children}</div>
            </div>
        </dialog>
    );
}

export const Skeleton = ({ h = 16, w = "100%", r = 6 }) => (
    <span className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden />
);
