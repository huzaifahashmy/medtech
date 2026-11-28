import { useState } from "react";
import { Activity, ChevronDown, ClipboardList, Mic, RotateCcw, Stethoscope, User, UserRound, Zap } from "lucide-react";
import { DEMO_CASES, isPositive, SECTIONS } from "../lib/fields";
import { InfoTip, NumberField, Segmented, Toggle } from "./ui";

const ICONS = { user: User, activity: Activity, zap: Zap, mic: Mic, stethoscope: Stethoscope };

export function CasePicker({ activeId, onPick, onNew }) {
    return (
        <div className="cases" role="group" aria-label="Demo cases">
            {DEMO_CASES.map((c) => (
                <button
                    key={c.id}
                    type="button"
                    className={"case" + (activeId === c.id ? " active" : "")}
                    aria-pressed={activeId === c.id}
                    onClick={() => onPick(c)}
                >
                    <span className={`case-tag tag-${c.id}`}>{c.tag}</span>
                    <b>{c.title}</b>
                    <small>{c.blurb}</small>
                </button>
            ))}
            <button type="button" className="case case-new" onClick={onNew}>
                <RotateCcw size={18} aria-hidden />
                <b>New patient</b>
                <small>Start from a normal baseline exam</small>
            </button>
        </div>
    );
}

function Field({ f, value, onChange, error }) {
    return (
        <div className="field">
            <div className="field-label">
                <span className="field-name">{f.label}</span>
                <InfoTip text={f.help} label={`About ${f.label}`} />
            </div>
            <div className="field-control">
                {f.type === "num" && (
                    <NumberField value={value} onChange={onChange} min={f.min} max={f.max} step={f.step}
                                 unit={f.unit} label={f.label} error={error} />
                )}
                {f.type === "tog" && <Toggle checked={value} onChange={onChange} label={f.label} />}
                {f.type === "seg" && <Segmented value={value} options={f.options} onChange={onChange} label={f.label} />}
            </div>
            {error && <span className="field-error" role="alert">{error}</span>}
        </div>
    );
}

export function IntakeForm({ patient, setField, errors }) {
    const [closed, setClosed] = useState({});
    return (
        <div className="card intake">
            <div className="card-head">
                <h2>
                    <ClipboardList size={18} aria-hidden /> Clinical exam
                </h2>
                <span className="mut small">Results update as you type</span>
            </div>
            {SECTIONS.map((s) => {
                const I = ICONS[s.icon];
                const n = s.fields.filter((f) => isPositive(f.key, patient[f.key])).length;
                const open = !closed[s.id];
                return (
                    <section key={s.id} className={"sect" + (open ? " open" : "")}>
                        <button
                            type="button"
                            className="sect-head"
                            aria-expanded={open}
                            aria-controls={`sect-${s.id}`}
                            onClick={() => setClosed((c) => ({ ...c, [s.id]: open }))}
                        >
                            <span className="sect-icon"><I size={16} aria-hidden /></span>
                            <span className="sect-title">{s.title}</span>
                            {n > 0 && <span className="pill pill-warn">{n} positive</span>}
                            {s.fields.some((f) => errors[f.key]) && <span className="pill pill-err">check</span>}
                            <ChevronDown size={18} className="chev" aria-hidden />
                        </button>
                        <div className="sect-body" id={`sect-${s.id}`} hidden={!open}>
                            {s.fields.map((f) => (
                                <Field key={f.key} f={f} value={patient[f.key]} error={errors[f.key]}
                                       onChange={(v) => setField(f.key, v)} />
                            ))}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}

export function PatientDetails({ meta, setMeta, onSexChange }) {
    const up = (k) => (e) => setMeta((m) => ({ ...m, [k]: e.target.value }));
    return (
        <div className="card">
            <div className="card-head">
                <h2>
                    <UserRound size={18} aria-hidden /> Patient details
                </h2>
                <span className="mut small">Stays in this browser · used for the referral letter</span>
            </div>
            <div className="meta-grid">
                <label className="text-field">
                    <span>Patient name</span>
                    <input value={meta.name} onChange={up("name")} placeholder="optional" autoComplete="off" />
                </label>
                <label className="text-field">
                    <span>Patient ID / MRN</span>
                    <input value={meta.mrn} onChange={up("mrn")} placeholder="optional" autoComplete="off" />
                </label>
                <label className="text-field">
                    <span>Referring clinician</span>
                    <input value={meta.clinician} onChange={up("clinician")} placeholder="optional" autoComplete="off" />
                </label>
                <div className="text-field">
                    <span className="with-tip">
                        Sex <InfoTip text="Used only by the voice analysis (pitch range and a sex feature). The clinical model does not use it." />
                    </span>
                    <Segmented
                        label="Sex"
                        value={meta.sex}
                        options={[["F", "Female"], ["M", "Male"], [null, "Not set"]]}
                        onChange={onSexChange}
                    />
                </div>
            </div>
        </div>
    );
}
