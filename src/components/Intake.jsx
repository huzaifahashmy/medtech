import { DEMO_CASES, isPositive, SECTIONS } from "../lib/fields";
import { InfoTip, NumberField, Segmented, Term, Toggle } from "./ui";

export function ExamplePicker({ activeId, onPick, onNew }) {
    const active = DEMO_CASES.find((c) => c.id === activeId);
    return (
        <div className="examples-wrap">
            <div className="examples" role="group" aria-labelledby="examples-label">
                <span id="examples-label" className="examples-label">Load an example patient</span>
                {DEMO_CASES.map((c) => (
                    <button
                        key={c.id}
                        type="button"
                        className={"example" + (activeId === c.id ? " on" : "")}
                        aria-pressed={activeId === c.id}
                        title={c.blurb}
                        onClick={() => onPick(c)}
                    >
                        {c.title}
                    </button>
                ))}
                <button type="button" className="example example-new" onClick={onNew}>
                    New patient
                </button>
            </div>
            <p className="loaded-note" aria-live="polite">
                {active ? active.blurb : "Custom exam. The assessment updates as you edit."}
            </p>
        </div>
    );
}

function Field({ f, value, onChange, error }) {
    const abn = isPositive(f.key, value);
    return (
        <div className={"field" + (abn ? " abn" : "")}>
            <div className="field-label">
                <Term text={f.help}>{f.label}</Term>
                {abn && <span className="flag" title="Abnormal finding"><span className="sr-only">abnormal</span></span>}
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

export function ExamSections({ patient, setField, errors }) {
    return SECTIONS.map((s) => {
        const n = s.fields.filter((f) => isPositive(f.key, patient[f.key])).length;
        const bad = s.fields.some((f) => errors[f.key]);
        return (
            <section key={s.id} className="sheet-sect" aria-labelledby={`sect-${s.id}`}>
                <div className="sheet-margin">
                    <h3 id={`sect-${s.id}`}>{s.title}</h3>
                    {n > 0 && <p className="abn-count"><span className="flag" aria-hidden /> {n} abnormal</p>}
                    {bad && <p className="err-count">Check the values</p>}
                </div>
                <div className="sheet-body">
                    {s.fields.map((f) => (
                        <Field key={f.key} f={f} value={patient[f.key]} error={errors[f.key]}
                               onChange={(v) => setField(f.key, v)} />
                    ))}
                </div>
            </section>
        );
    });
}

export function PatientDetails({ meta, setMeta, onSexChange }) {
    const up = (k) => (e) => setMeta((m) => ({ ...m, [k]: e.target.value }));
    return (
        <section className="sheet-sect" aria-labelledby="sect-patient">
            <div className="sheet-margin">
                <h3 id="sect-patient">Patient</h3>
                <p>Optional. Printed on the referral letter and kept only in this browser.</p>
            </div>
            <div className="sheet-body meta-grid">
                <label className="text-field">
                    <span>Name</span>
                    <input value={meta.name} onChange={up("name")} autoComplete="off" />
                </label>
                <label className="text-field">
                    <span>Patient ID or MRN</span>
                    <input value={meta.mrn} onChange={up("mrn")} autoComplete="off" />
                </label>
                <label className="text-field">
                    <span>Referring clinician</span>
                    <input value={meta.clinician} onChange={up("clinician")} autoComplete="off" />
                </label>
                <div className="text-field">
                    <span className="with-tip">
                        Sex
                        <InfoTip align="end" text="Used only by the voice analysis (pitch range and one sex feature). The clinical model does not use it." />
                    </span>
                    <Segmented
                        label="Sex"
                        value={meta.sex}
                        options={[["F", "Female"], ["M", "Male"], [null, "Not set"]]}
                        onChange={onSexChange}
                    />
                </div>
            </div>
        </section>
    );
}
