// Clinical intake definition. Values/encodings match the backend schema (backend/app/schemas.py) exactly.

export const SECTIONS = [
    {
        id: "course",
        title: "Demographics & course",
        icon: "user",
        fields: [
            { key: "age", label: "Age", type: "num", min: 18, max: 100, step: 1, unit: "years",
              help: "Age at assessment. ALS incidence peaks between 55 and 75." },
            { key: "symptom_duration_months", label: "Symptom duration", type: "num", min: 0, max: 240, step: 0.5,
              unit: "months", help: "Months since the first motor symptom was noticed." },
            { key: "progressive_weakness", label: "Progressive weakness", type: "tog",
              help: "Motor weakness that is getting worse over weeks to months, a core feature of ALS." },
            { key: "affected_regions_count", label: "Affected regions", type: "seg",
              options: [[0, "0"], [1, "1"], [2, "2"], [3, "3"], [4, "4"]],
              help: "Number of body regions with motor signs: bulbar, cervical (arms), thoracic, lumbosacral (legs). Spread to 2 or more regions supports ALS." },
        ],
    },
    {
        id: "lmn",
        title: "Lower motor neuron signs",
        icon: "activity",
        fields: [
            { key: "muscle_twitching", label: "Fasciculations", type: "tog",
              help: "Visible muscle twitching. Common in ALS, but also benign on its own (benign fasciculation syndrome)." },
            { key: "muscle_atrophy", label: "Muscle wasting", type: "tog",
              help: "Loss of muscle bulk (atrophy), a lower motor neuron sign." },
        ],
    },
    {
        id: "umn",
        title: "Upper motor neuron signs",
        icon: "zap",
        fields: [
            { key: "reflex_abnormalities", label: "Reflexes", type: "seg",
              options: [[0, "Normal"], [1, "Reduced"], [2, "Brisk"]],
              help: "Brisk (hyper-) reflexes are an upper motor neuron sign; reduced reflexes point to a lower motor neuron or nerve problem." },
            { key: "muscle_stiffness", label: "Spasticity", type: "tog",
              help: "Velocity-dependent stiffness, an upper motor neuron sign." },
        ],
    },
    {
        id: "bulbar",
        title: "Bulbar & respiratory",
        icon: "mic",
        fields: [
            { key: "speech_changes", label: "Dysarthria", type: "seg",
              options: [[0, "None"], [1, "Mild"], [2, "Severe"]],
              help: "Slurred or effortful speech caused by weakness of the speech muscles." },
            { key: "swallowing_difficulties", label: "Dysphagia", type: "seg",
              options: [[0, "None"], [1, "Mild"], [2, "Severe"]],
              help: "Difficulty swallowing, choking or coughing when eating or drinking." },
            { key: "shortness_of_breath", label: "Shortness of breath", type: "tog",
              help: "Breathlessness, orthopnoea or a weak cough, which can mean respiratory muscle involvement." },
        ],
    },
    {
        id: "diag",
        title: "Diagnostics & mimic filter",
        icon: "stethoscope",
        fields: [
            { key: "emg_findings", label: "EMG", type: "seg",
              options: [[null, "Not done"], [0, "Normal"], [1, "Denervation"]],
              help: "Electromyography. Active denervation supports ALS. Leave as 'Not done' if unavailable; the model handles missing EMG." },
            { key: "sensory_loss_or_pain", label: "Sensory loss or pain", type: "tog",
              help: "Numbness, tingling or neuropathic pain. Rare in ALS, so it strongly suggests a mimic (e.g. myelopathy, neuropathy)." },
        ],
    },
];

export const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields);
export const FIELD = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f]));

// Is a value "abnormal" (used for the per-section finding counters)?
export const isPositive = (key, v) => {
    if (v == null) return false;
    if (key === "age" || key === "symptom_duration_months") return false;
    if (key === "affected_regions_count") return v >= 2;
    return v > 0;
};

export const NEW_PATIENT = {
    age: 50, symptom_duration_months: 6, progressive_weakness: 0, affected_regions_count: 1,
    muscle_twitching: 0, muscle_atrophy: 0, reflex_abnormalities: 0, muscle_stiffness: 0,
    speech_changes: 0, swallowing_difficulties: 0, shortness_of_breath: 0, emg_findings: null,
    sensory_loss_or_pain: 0,
};

export const DEMO_CASES = [
    {
        id: "als", title: "Early suspected ALS", tag: "Typical",
        blurb: "62 y · mixed UMN + LMN signs in 2 regions, mild dysarthria, EMG not done",
        sex: "M",
        patient: { age: 62, symptom_duration_months: 8, progressive_weakness: 1, affected_regions_count: 2,
                   muscle_twitching: 1, muscle_atrophy: 1, reflex_abnormalities: 2, muscle_stiffness: 1,
                   speech_changes: 1, swallowing_difficulties: 0, shortness_of_breath: 0, emg_findings: null,
                   sensory_loss_or_pain: 0 },
    },
    {
        id: "mimic", title: "ALS mimic (myelopathy)", tag: "Mimic",
        blurb: "64 y · weakness with brisk reflexes but sensory symptoms",
        sex: "F",
        patient: { age: 64, symptom_duration_months: 14, progressive_weakness: 1, affected_regions_count: 2,
                   muscle_twitching: 1, muscle_atrophy: 1, reflex_abnormalities: 2, muscle_stiffness: 0,
                   speech_changes: 0, swallowing_difficulties: 0, shortness_of_breath: 0, emg_findings: null,
                   sensory_loss_or_pain: 1 },
    },
    {
        id: "bfs", title: "Benign fasciculations", tag: "Benign",
        blurb: "34 y · twitching only, no weakness, normal EMG",
        sex: "F",
        patient: { age: 34, symptom_duration_months: 3, progressive_weakness: 0, affected_regions_count: 1,
                   muscle_twitching: 1, muscle_atrophy: 0, reflex_abnormalities: 0, muscle_stiffness: 0,
                   speech_changes: 0, swallowing_difficulties: 0, shortness_of_breath: 0, emg_findings: 0,
                   sensory_loss_or_pain: 0 },
    },
];

// Readable names for the backend's feature-level SHAP keys
export const FEATURE_LABEL = {
    ...Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.label])),
    umn_lmn_coexistence: "UMN + LMN signs together",
    gold_coast_flag: "Gold Coast criteria met",
};

export const formatValue = (key, v) => {
    const f = FIELD[key];
    if (!f) return String(v);
    if (f.type === "tog") return v ? "Yes" : "No";
    if (f.type === "seg") return (f.options.find(([o]) => o === v) || [null, String(v)])[1];
    return `${v} ${f.unit || ""}`.trim();
};

// Range validation identical to the backend (prevents 422s while typing)
export function validate(patient) {
    const errors = {};
    for (const f of ALL_FIELDS) {
        if (f.type !== "num") continue;
        const v = patient[f.key];
        if (v === "" || v == null || Number.isNaN(v)) errors[f.key] = "Required";
        else if (v < f.min || v > f.max) errors[f.key] = `${f.min}–${f.max} ${f.unit}`;
    }
    return errors;
}

// Voice-metric display names + which direction is "more ALS-like"
export const VOICE_METRICS = [
    { key: "jitter_pct", ref: "vf_jitter_local", label: "Jitter", unit: "%", higherIsWorse: true,
      help: "Cycle-to-cycle pitch instability." },
    { key: "shimmer_pct", ref: "vf_shimmer_local", label: "Shimmer", unit: "%", higherIsWorse: true,
      help: "Cycle-to-cycle loudness instability." },
    { key: "hnr_db", ref: "vf_hnr_db", label: "HNR", unit: "dB", higherIsWorse: false,
      help: "Harmonics-to-noise ratio: lower means a breathier, noisier voice." },
    { key: "cpps_db", ref: "vf_cpps_db", label: "CPPS", unit: "dB", higherIsWorse: false,
      help: "Cepstral peak prominence: lower means a less periodic voice." },
    { key: "f0_std_st", ref: "vf_f0_std_st", label: "Pitch variability", unit: "st", higherIsWorse: true,
      help: "Pitch wobble across the sustained vowel, in semitones." },
];
