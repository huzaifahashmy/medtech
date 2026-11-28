import { useEffect, useRef, useState } from "react";
import {
    PieChart,
    Pie,
    Cell,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    ReferenceLine,
    ResponsiveContainer,
    LabelList,
} from "recharts";
import {
    CASES,
    tierOf,
    predictClinical,
    whatIf,
    predictVoice,
    getBenchmarks,
    recordWav,
} from "./api";

const FIELDS = [
    [
        "Demographics & course",
        [
            ["age", "Age", "num", 18, 95, 1],
            [
                "symptom_duration_months",
                "Symptom duration (months)",
                "num",
                0.5,
                60,
                0.5,
            ],
            ["progressive_weakness", "Progressive weakness", "tog"],
            [
                "affected_regions_count",
                "Affected regions",
                "seg",
                [
                    [1, "1"],
                    [2, "2"],
                    [3, "3"],
                    [4, "4"],
                ],
                "Bulbar, cervical, thoracic, lumbosacral",
            ],
        ],
    ],
    [
        "Lower motor neuron",
        [
            ["muscle_twitching", "Fasciculations", "tog"],
            ["muscle_atrophy", "Wasting", "tog"],
        ],
    ],
    [
        "Upper motor neuron",
        [
            [
                "reflex_abnormalities",
                "Reflexes",
                "seg",
                [
                    [0, "Normal"],
                    [1, "Reduced"],
                    [2, "Brisk"],
                ],
            ],
            ["muscle_stiffness", "Spasticity", "tog"],
        ],
    ],
    [
        "Bulbar & respiratory",
        [
            [
                "speech_changes",
                "Dysarthria",
                "seg",
                [
                    [0, "None"],
                    [1, "Mild"],
                    [2, "Severe"],
                ],
            ],
            [
                "swallowing_difficulties",
                "Dysphagia",
                "seg",
                [
                    [0, "None"],
                    [1, "Mild"],
                    [2, "Severe"],
                ],
            ],
            ["shortness_of_breath", "Shortness of breath", "tog"],
        ],
    ],
    [
        "Diagnostics & mimic filter",
        [
            [
                "emg_findings",
                "EMG",
                "seg",
                [
                    [null, "Not done"],
                    [0, "Normal"],
                    [1, "Abnormal"],
                ],
            ],
            [
                "sensory_loss_or_pain",
                "Sensory loss or pain",
                "tog",
                "Numbness or pain often indicates an ALS mimic",
            ],
        ],
    ],
];
const WHATIFS = [
    ["EMG abnormal", { emg_findings: 1 }],
    ["EMG normal", { emg_findings: 0 }],
    ["Sensory loss present", { sensory_loss_or_pain: 1 }],
    ["Speech changes develop", { speech_changes: 1 }],
];
const pct = (x) => Math.round(x * 100);

function Field({ f, P, set }) {
    const [k, label, type, a, b, c] = f;
    return (
        <div className="row">
            <label>
                {label}
                {(type === "tog" ? a : b) && (
                    <small>{type === "tog" ? a : b}</small>
                )}
            </label>
            {type === "num" && (
                <input
                    type="number"
                    min={a}
                    max={b}
                    step={c}
                    value={P[k]}
                    onChange={(e) => set(k, +e.target.value)}
                />
            )}
            {type === "tog" && (
                <button
                    className={"tog" + (P[k] ? " on" : "")}
                    role="switch"
                    aria-checked={!!P[k]}
                    aria-label={label}
                    onClick={() => set(k, P[k] ? 0 : 1)}
                />
            )}
            {type === "seg" && (
                <div className="seg">
                    {a.map(([v, n]) => (
                        <button
                            key={n}
                            className={P[k] === v ? "on" : ""}
                            onClick={() => set(k, v)}
                        >
                            {n}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function Gauge({ risk }) {
    const col = tierOf(risk)[1];
    const data = [{ v: risk }, { v: 1 - risk }, { v: 1 }];
    return (
        <div style={{ position: "relative", height: 150 }}>
            <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie
                        data={data}
                        dataKey="v"
                        startAngle={180}
                        endAngle={-180}
                        cx="50%"
                        cy="85%"
                        innerRadius="95%"
                        outerRadius="130%"
                        stroke="none"
                    >
                        <Cell fill={col} />
                        <Cell fill="#2a3441" />
                        <Cell fill="none" />
                    </Pie>
                </PieChart>
            </ResponsiveContainer>
            <div
                style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 8,
                    textAlign: "center",
                    fontSize: 34,
                    fontWeight: 700,
                    fontFamily: "Georgia,serif",
                }}
            >
                {pct(risk)}%
            </div>
        </div>
    );
}

export default function App() {
    const [P, setP] = useState({ ...CASES[0] });
    const [voice, setVoice] = useState(null);
    const [res, setRes] = useState(null);
    const [wi, setWi] = useState(null);
    const [count, setCount] = useState(null);
    const [bench, setBench] = useState(null);
    const dlg = useRef();
    const set = (k, v) => setP((p) => ({ ...p, [k]: v }));

    const [apiErr, setApiErr] = useState(null);
    const fail = (what) => (e) => alert(`${what} failed: ${e.message}`);

    useEffect(() => {
        let stale = false; // ignore out-of-order responses while the user is typing
        predictClinical(P, voice ? voice.voice_risk_score : null)
            .then((r) => {
                if (stale) return;
                setRes(r);
                setWi(null);
                setApiErr(null);
            })
            .catch((e) => !stale && setApiErr(e.message));
        return () => {
            stale = true;
        };
    }, [P, voice]);
    const loadCase = (i) => {
        setP({ ...CASES[i] });
        setVoice(null);
    };
    const getVoice = async (file) => {
        try {
            setVoice(await predictVoice(file));
        } catch (e) {
            fail("Voice check")(e);
        }
    };
    const record = async () => {
        let n = 4;
        setCount(n);
        const t = setInterval(() => {
            n--;
            if (n > 0) setCount(n);
        }, 1000);
        try {
            const file = await recordWav(4);
            clearInterval(t);
            setCount(null);
            await getVoice(file);
        } catch (e) {
            fail("Recording")(e);
        } finally {
            clearInterval(t);
            setCount(null);
        }
    };
    const openBench = async () => {
        try {
            setBench(await getBenchmarks());
            dlg.current.showModal();
        } catch (e) {
            fail("Benchmarks")(e);
        }
    };
    const simulate = async (o) => {
        try {
            setWi(await whatIf(P, res.voice_risk, o));
        } catch (e) {
            fail("What-if")(e);
        }
    };

    const [tier, col] = res ? tierOf(res.final_risk) : [];
    // SHAP is in log-odds: scale the axis to the data, symmetric around 0
    const shapMax = res
        ? Math.max(0.5, ...res.domain_shap.map((d) => Math.abs(d.impact))) * 1.2
        : 1;
    return (
        <>
            <div id="app">
                <header>
                    <h1>NeuroTriage · Early ALS Decision Support</h1>
                    <span className="badge">
                        Clinical Decision Support Only — Not a Definitive
                        Diagnosis
                    </span>
                    <button className="btn" onClick={openBench}>
                        Model validation
                    </button>
                </header>
                <div className="hbar">
                    <span className="mut">Demo cases:</span>
                    <button className="btn" onClick={() => loadCase(0)}>
                        Case 1: Early suspected ALS
                    </button>
                    <button className="btn" onClick={() => loadCase(1)}>
                        Case 2: ALS mimic (myelopathy)
                    </button>
                    <button className="btn" onClick={() => loadCase(2)}>
                        Case 3: Benign fasciculations
                    </button>
                </div>
                <main>
                    <section>
                        <div className="card">
                            <h2>Clinical exam</h2>
                            {FIELDS.map(([title, fs], i) => (
                                <div key={title} className={i ? "sec" : ""}>
                                    <h3>{title}</h3>
                                    {fs.map((f) => (
                                        <Field
                                            key={f[0]}
                                            f={f}
                                            P={P}
                                            set={set}
                                        />
                                    ))}
                                </div>
                            ))}
                        </div>
                        <div className="card">
                            <h2>Voice check (optional)</h2>
                            <p style={{ marginTop: 0 }}>
                                Ask the patient to sustain “Aaaah” steadily for
                                4 seconds.
                            </p>
                            <button
                                className="btn"
                                disabled={count !== null}
                                onClick={record}
                            >
                                {count
                                    ? `Recording… ${count}s`
                                    : "Record 4 seconds"}
                            </button>{" "}
                            <label
                                className="btn"
                                style={{ display: "inline-block" }}
                            >
                                Upload .wav
                                <input
                                    type="file"
                                    accept=".wav,audio/wav"
                                    hidden
                                    onChange={(e) =>
                                        e.target.files[0] &&
                                        getVoice(e.target.files[0])
                                    }
                                />
                            </label>
                            {voice && (
                                <div style={{ marginTop: 10 }}>
                                    <span className="chip">
                                        Voice risk:{" "}
                                        {pct(voice.voice_risk_score)}%
                                    </span>
                                    <span className="chip">
                                        Jitter {voice.jitter_pct}%
                                    </span>
                                    <span className="chip">
                                        Shimmer {voice.shimmer_pct}%
                                    </span>
                                    <span className="chip">
                                        HNR {voice.hnr_db} dB
                                    </span>{" "}
                                    <button
                                        className="btn"
                                        onClick={() => setVoice(null)}
                                    >
                                        Clear voice data
                                    </button>
                                </div>
                            )}
                            <small className="mut">
                                Prototype: returns simulated scores. Swap in a
                                real .wav recorder (extendable-media-recorder +
                                wav encoder) next.
                            </small>
                        </div>
                    </section>

                    <section>
                        {apiErr && <div className="alert">Backend error: {apiErr}</div>}
                        {!res ? (
                            <div className="card empty">
                                Results update live as you enter exam findings.
                                Try a demo case above.
                            </div>
                        ) : (
                            <>
                                {res.subclinical_bulbar_alert && (
                                    <div className="alert">
                                        <b>
                                            Subclinical bulbar signal detected
                                        </b>
                                        <br />
                                        Acoustic biomarkers indicate vocal
                                        instability despite no overt speech
                                        complaints.
                                    </div>
                                )}
                                <div className="card">
                                    <h2>Risk score</h2>
                                    <Gauge risk={res.final_risk} />
                                    <span
                                        className="tier"
                                        style={{ borderLeftColor: col }}
                                    >
                                        {tier}
                                    </span>
                                    {voice && (
                                        <div style={{ marginTop: 10 }}>
                                            <span className="chip">
                                                Clinical exam:{" "}
                                                {pct(res.clinical_risk)}%
                                            </span>
                                            <span className="chip">
                                                Voice biomarker:{" "}
                                                {pct(res.voice_risk)}%
                                            </span>
                                            <span className="chip">
                                                Combined: {pct(res.final_risk)}%
                                            </span>
                                        </div>
                                    )}
                                    <div
                                        style={{ marginTop: 12 }}
                                        title="70% base for the exam, +18% with EMG, +12% with a voice check"
                                    >
                                        <div
                                            className="row"
                                            style={{ padding: 0 }}
                                        >
                                            <span>Data confidence</span>
                                            <b>{res.confidence_score}%</b>
                                        </div>
                                        <div className="bar">
                                            <i
                                                style={{
                                                    width:
                                                        res.confidence_score +
                                                        "%",
                                                }}
                                            />
                                        </div>
                                        <small className="mut">
                                            {[
                                                P.emg_findings == null &&
                                                    "EMG not done (+18%)",
                                                !voice &&
                                                    "Voice check not run (+12%)",
                                            ]
                                                .filter(Boolean)
                                                .join(" · ") ||
                                                "All optional data provided."}
                                        </small>
                                    </div>
                                </div>
                                <div className="card">
                                    <h2>Clinical drivers</h2>
                                    <div style={{ height: 270 }}>
                                        <ResponsiveContainer>
                                            <BarChart
                                                data={res.domain_shap}
                                                layout="vertical"
                                                margin={{ left: 10, right: 30 }}
                                            >
                                                <XAxis
                                                    type="number"
                                                    domain={[-shapMax, shapMax]}
                                                    hide
                                                />
                                                <YAxis
                                                    type="category"
                                                    dataKey="domain"
                                                    width={170}
                                                    tick={{
                                                        fontSize: 13,
                                                        fill: "#8b93a1",
                                                    }}
                                                    axisLine={false}
                                                    tickLine={false}
                                                />
                                                <ReferenceLine
                                                    x={0}
                                                    stroke="#6b7787"
                                                />
                                                <Bar
                                                    dataKey="impact"
                                                    barSize={14}
                                                >
                                                    {res.domain_shap.map(
                                                        (d) => (
                                                            <Cell
                                                                key={d.domain}
                                                                fill={
                                                                    d.impact >=
                                                                    0
                                                                        ? "#ef5b5b"
                                                                        : "#4a9fe0"
                                                                }
                                                            />
                                                        ),
                                                    )}
                                                    <LabelList
                                                        dataKey="impact"
                                                        position="right"
                                                        fontSize={12}
                                                        fill="#c9d3df"
                                                    />
                                                </Bar>
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                    <small className="mut">
                                        Red pushes ALS risk up; blue lowers it (SHAP, log-odds).
                                    </small>
                                    <p
                                        style={{
                                            background: "var(--tealbg)",
                                            padding: "10px 12px",
                                            borderRadius: 8,
                                            marginBottom: 0,
                                        }}
                                    >
                                        {res.clinical_summary}
                                    </p>
                                </div>
                                <div className="card">
                                    <h2>What-if simulator</h2>
                                    <div
                                        style={{
                                            display: "flex",
                                            flexWrap: "wrap",
                                            gap: 8,
                                        }}
                                    >
                                        {WHATIFS.map(([l, o]) => (
                                            <button
                                                key={l}
                                                className="btn"
                                                onClick={() => simulate(o)}
                                            >
                                                {l}
                                            </button>
                                        ))}
                                    </div>
                                    {wi && (
                                        <p style={{ marginBottom: 0 }}>
                                            <b>
                                                {pct(wi.original_risk)}% →{" "}
                                                {pct(wi.simulated_risk)}%
                                            </b>{" "}
                                            <b
                                                style={{
                                                    color:
                                                        wi.delta > 0
                                                            ? "var(--r)"
                                                            : "var(--g)",
                                                }}
                                            >
                                                ({wi.delta > 0 ? "+" : ""}
                                                {pct(wi.delta)}%)
                                            </b>
                                            <small className="mut">
                                                {wi.updated_risk_tier}
                                            </small>
                                        </p>
                                    )}
                                </div>
                                <div className="card">
                                    <h2>Recommended next tests</h2>
                                    {res.next_test_recommendations.map((r) => (
                                        <div className="rec" key={r.test}>
                                            <b>{r.test}</b>
                                            <span>{r.reason}</span>
                                        </div>
                                    ))}
                                    <button
                                        className="pri"
                                        onClick={() => window.print()}
                                    >
                                        Download referral summary (PDF)
                                    </button>
                                </div>
                            </>
                        )}
                    </section>
                </main>
                <dialog ref={dlg}>
                    <h2>Model validation</h2>
                    <p className="mut">
                        Live figures from GET /benchmarks.
                    </p>
                    {bench &&
                        [
                            [
                                "Voice model (validated on real recordings, VOC-ALS)",
                                bench.voice,
                            ],
                            [
                                "Clinical triage model (Gold Coast–calibrated)",
                                bench.clinical,
                            ],
                        ].map(([t, rows]) => (
                            <div key={t}>
                                <h3>{t}</h3>
                                <table>
                                    <tbody>
                                        {rows.map(([m, v]) => (
                                            <tr key={m}>
                                                <td>{m}</td>
                                                <td>{v}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ))}
                    <button className="btn" onClick={() => dlg.current.close()}>
                        Close
                    </button>
                </dialog>
            </div>

            {res && (
                <div className="print-only">
                    <h1>Neurology referral brief</h1>
                    <p>Generated {new Date().toLocaleDateString()}</p>
                    <h2>Risk</h2>
                    <p>
                        <b>{pct(res.final_risk)}%</b> — {res.risk_tier}. Data
                        confidence: {res.confidence_score}%.
                    </p>
                    <h2>Exam findings</h2>
                    <p>
                        {Object.entries(P)
                            .map(
                                ([k, v]) =>
                                    `${k.replace(/_/g, " ")}: ${k === "emg_findings" ? (v == null ? "not done" : v ? "abnormal" : "normal") : v}`,
                            )
                            .join("; ")}
                    </p>
                    <h2>Top red flags</h2>
                    <p>{res.clinical_summary}</p>
                    {voice && (
                        <>
                            <h2>Voice biomarker</h2>
                            <p>
                                Risk {pct(voice.voice_risk_score)}%; jitter{" "}
                                {voice.jitter_pct}%, shimmer {voice.shimmer_pct}
                                %, HNR {voice.hnr_db} dB.
                            </p>
                        </>
                    )}
                    <h2>Recommended pre-visit workup</h2>
                    <p>
                        {res.next_test_recommendations
                            .map((r) => r.test)
                            .join("; ") || "None additional"}
                    </p>
                    <p style={{ border: "1px solid #000", padding: 8 }}>
                        <b>{res.disclaimer}</b>
                    </p>
                </div>
            )}
        </>
    );
}
