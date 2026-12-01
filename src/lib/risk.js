// Cut-offs mirror the backend (backend/app/engine.py): 0.65 high priority, 0.286 referral threshold.
export const HIGH = 0.65;
export const REFERRAL = 0.286;
export const W_CLINICAL = 0.75;
export const W_VOICE = 0.25;

export const pct = (x) => (x == null || Number.isNaN(x) ? "—" : `${Math.round(x * 100)}%`);

/** Signed number with a true minus sign, e.g. +1.45 / −0.06 */
export const signed = (x, d = 2) => (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(d);

// Tiers are named by the action they lead to. Colour is never the only cue: every use shows the words too.
export function tierOf(r) {
    if (r >= HIGH) return {
        key: "high", short: "Urgent referral", color: "var(--urgent)",
        verdict: "Refer to neurology urgently",
        advice: "Expedited specialist referral. Start the suggested work-up now so results are ready for the visit.",
        label: "High priority: expedited neurology referral",
    };
    if (r >= REFERRAL) return {
        key: "moderate", short: "Referral", color: "var(--refer)",
        verdict: "Refer to neurology",
        advice: "Arrange the targeted work-up and re-assess at a short interval.",
        label: "Moderate risk: neurology referral with targeted work-up",
    };
    return {
        key: "low", short: "Routine follow-up", color: "var(--routine)",
        verdict: "No referral needed now",
        advice: "Routine follow-up in primary care. Re-assess if symptoms progress or spread.",
        label: "Low risk: routine primary care follow-up",
    };
}

export const VOICE_BAND = {
    low: { label: "Typical", color: "var(--routine)", text: "Voice acoustics look typical of healthy speakers." },
    borderline: { label: "Borderline", color: "var(--refer)", text: "Voice acoustics are in the range where healthy and ALS speakers overlap." },
    elevated: { label: "ALS-like", color: "var(--urgent)", text: "Voice acoustics resemble the ALS speakers in the training data." },
};
