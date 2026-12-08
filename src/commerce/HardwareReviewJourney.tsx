import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useCopy } from "../i18n/locale";
import { useLocale } from "../i18n/locale";
import { Arrow } from "./Shell";
import "./hardware-review-journey.css";

const stages = [
  { title: "Start with the decision", detail: "Name the user, the job the device must do and the decision you want to make. Keep the brief short and non-confidential." },
  { title: "Check the service fit", detail: "This is a 45-minute early feasibility consultation. Detailed circuit design, physical testing and a full design review need a separate scope." },
  { title: "Place the order", detail: "Review the service terms and total at secure checkout. The appointment picker opens only after the payment provider confirms payment." },
  { title: "Book after payment", detail: "Choose an open time in your workspace after payment. We’ll email your confirmation. Your joining link and calendar file stay with the order." },
  { title: "Get ready for the call", detail: "Bring constraints, dimensions, power needs, interfaces and evidence so far. If a report is already in Files, read it before the call." },
  { title: "Explore findings together", detail: "Use the session to separate evidence from assumptions, examine key risks and identify what a small first experiment should test." },
  { title: "Get a written handoff", detail: "The feasibility and next-steps summary records key findings, risks, and what to investigate or prototype first. Files and History retain released files and messages." },
  { title: "Continue with a follow-up", detail: "Send your remaining questions together in one order message. One follow-up round is included. Three days after completion, we’ll invite you to share feedback." },
];
const storageKey = "capistor:hardware-review-walkthrough:v1";

const evidenceScreens = [
  { stage: 2, src: "/walkthrough/hardware-review-checkout.webp", alt: "Fictional hardware review checkout screenshot" },
  { stage: 3, src: "/walkthrough/hardware-review-booking.webp", alt: "Fictional appointment booking screenshot" },
  { stage: 6, src: "/walkthrough/hardware-review-summary.webp", alt: "Fictional completed order history screenshot" },
];

function useReducedMotionPreference() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

export default function HardwareReviewJourney() {
  const tr = useCopy();
  const { lang } = useLocale();
  const reducedMotion = useReducedMotionPreference();
  const [active, setActive] = useState(0);
  const [completed, setCompleted] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(false);
  const progress = completed.length / stages.length;

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(saved)) setCompleted(saved.filter((value): value is number => Number.isInteger(value) && value >= 0 && value < stages.length));
      setStorageAvailable(true);
    } catch { setStorageAvailable(false); }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!playing || reducedMotion) return;
    if (active >= stages.length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setActive(index => index + 1), 8500);
    return () => window.clearTimeout(timer);
  }, [playing, reducedMotion, active]);

  function toggleCheckpoint() {
    const next = completed.includes(active) ? completed.filter(index => index !== active) : [...completed, active].sort((a, b) => a - b);
    setCompleted(next);
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); setStorageAvailable(true); }
    catch { setStorageAvailable(false); }
  }

  function selectStage(index: number) {
    setPlaying(false);
    setActive(Math.max(0, Math.min(stages.length - 1, index)));
  }

  function togglePlay() {
    if (reducedMotion) {
      selectStage(active === stages.length - 1 ? 0 : active + 1);
      return;
    }
    if (!playing && active === stages.length - 1) setActive(0);
    setPlaying(value => !value);
  }

  const current = stages[active];
  const evidence = evidenceScreens.find(item => item.stage === active);
  return <section className="hardware-review-journey" id="order-walkthrough" aria-labelledby="hardware-review-journey-title" dir={lang === "ar" ? "rtl" : "ltr"}>
    <div className="hrj-heading">
      <div>
        <p className="eyebrow">{tr("HARDWARE IDEA REVIEW · THE CLIENT JOURNEY")}</p>
        <h2 id="hardware-review-journey-title">{tr("A clear route from first question to next step")}</h2>
        <p>{tr("Play the story or choose a step. You can explore without placing an order.")}</p>
      </div>
      <div className="hrj-controls" aria-label={tr("Walkthrough playback controls")}>
        <button type="button" className="hrj-play" onClick={togglePlay} aria-pressed={playing}>
          {reducedMotion ? tr("Next scene") : playing ? tr("Pause story") : tr("Play the story")}
        </button>
        <button type="button" className="hrj-step-control" onClick={() => selectStage(active - 1)} disabled={active === 0} aria-label={tr("Previous scene")}>‹</button>
        <button type="button" className="hrj-step-control" onClick={() => selectStage(active + 1)} disabled={active === stages.length - 1} aria-label={tr("Next scene")}>›</button>
      </div>
    </div>

    <div className="hrj-stage" aria-live="polite" aria-atomic="true">
      <div className={`hrj-scene hrj-scene-${active}`} key={active}>
        <div className="hrj-scene-top"><span>{tr("ENGINEERING JOURNEY · CONCEPTUAL ILLUSTRATION")}</span><span>{String(active + 1).padStart(2, "0")} / {String(stages.length).padStart(2, "0")}</span></div>
        <svg className="hrj-artwork" viewBox="0 0 700 520" role="img" aria-label={tr("An engineering concept moves from an initial sketch through review, booking, investigation and a written handoff")}>
          <defs>
            <linearGradient id="hrj-board" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#265b64"/><stop offset="1" stopColor="#142f3d"/></linearGradient>
            <linearGradient id="hrj-metal" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ecf4f4"/><stop offset="1" stopColor="#7b9bab"/></linearGradient>
            <marker id="hrj-arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#83d4b0"/></marker>
          </defs>
          <g className="hrj-board">
            <path className="hrj-board-outline" d="M164 146 475 115l91 72-23 185-316 30-76-85z" fill="url(#hrj-board)" stroke="#6ab7a8" strokeWidth="2"/>
            <path className="hrj-board-trace" d="M192 184h70v-24h46m-114 66h94v35h44m-100 31h85v-27h54m-17-99v48h45v46m48-90v34h47m-36 63h50v-32h55m-257 92v-25h58m116-86v32h43"/>
            <g fill="#a6d8c0"><circle cx="192" cy="184" r="4"/><circle cx="304" cy="160" r="4"/><circle cx="262" cy="226" r="4"/><circle cx="332" cy="261" r="4"/><circle cx="307" cy="292" r="4"/><circle cx="399" cy="231" r="4"/><circle cx="467" cy="194" r="4"/><circle cx="443" cy="257" r="4"/><circle cx="486" cy="225" r="4"/></g>
            <g className="hrj-chip"><path d="m314 206 81-8 20 15-2 63-82 8-20-15z" fill="#101f2b" stroke="#c1d9d7" strokeWidth="2"/><path d="m330 219 49-5v34l-49 5z" fill="#294454" stroke="#729a9f"/><path d="M323 209v-12m18 10v-13m18 11v-13m18 11v-13m18 11v-13m-79 55-12 1m14 15-12 1m91-50 12-1m-12 16 12-1m-12 16 12-1" stroke="#c4d9d5" strokeWidth="3"/></g>
            <g fill="#b7cad0"><rect x="224" y="257" width="21" height="8" rx="2" transform="rotate(-6 224 257)"/><rect x="432" y="163" width="20" height="8" rx="2" transform="rotate(-6 432 163)"/><rect x="462" y="284" width="22" height="8" rx="2" transform="rotate(-6 462 284)"/></g>
            <g fill="none" stroke="#94b7b5" strokeWidth="3"><circle cx="201" cy="305" r="8"/><circle cx="535" cy="218" r="8"/><circle cx="517" cy="337" r="8"/></g>
            <path d="m480 335 34-3-5 24-33 3z" fill="#edbd70"/><circle cx="490" cy="346" r="4" fill="#fff0b1" className="hrj-led"/>
          </g>
          <g className="hrj-sketch" fill="none" stroke="#d7e3ec" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m93 180 62-11 23 18-5 53-62 9-22-20z"/><path d="m109 191 28-5 12 9-2 21-29 5-10-8zM86 273l112-20m-96 35 77-14m-75 28 52-9" strokeDasharray="4 7"/><path d="m198 155 16-23 7 17-16 23z" fill="#d8ac72"/><path d="m200 171 5-7" stroke="#283d4c"/></g>
          <g className="hrj-branches" fill="none" stroke="#83d4b0" strokeWidth="2"><path d="M117 390h72l25-24h55m-80 24 24 27h57m-56-27 26-53h51"/><circle cx="117" cy="390" r="7" fill="#83d4b0"/><circle cx="269" cy="366" r="6" fill="#172c3e"/><circle cx="270" cy="417" r="6" fill="#172c3e"/><circle cx="265" cy="337" r="6" fill="#172c3e"/></g>
          <g className="hrj-payment"><rect x="476" y="360" width="137" height="83" rx="11" fill="#f4f7fa" stroke="#b4c9d6"/><path d="M476 381h137" stroke="#d2dde5"/><rect x="490" y="396" width="29" height="20" rx="4" fill="#dce8e9"/><path d="M529 403h48m-48 9h31" stroke="#859eaa" strokeWidth="3" strokeLinecap="round"/><path d="m552 354 23-8 16 5" fill="none" stroke="#d6ae7e" strokeWidth="8" strokeLinecap="round"/><circle cx="588" cy="348" r="6" fill="#efd3a3"/></g>
          <g className="hrj-calendar"><rect x="489" y="85" width="125" height="112" rx="12" fill="#eff5f7" stroke="#b7d2d7"/><path d="M489 111h125" stroke="#c9d9dc" strokeWidth="2"/><path d="M514 75v20m73-20v20" stroke="#b7d2d7" strokeWidth="5" strokeLinecap="round"/><g fill="#748e99"><circle cx="514" cy="132" r="4"/><circle cx="538" cy="132" r="4"/><circle cx="562" cy="132" r="4"/><circle cx="586" cy="132" r="4"/></g><circle cx="538" cy="156" r="12" fill="#70c59d"/><path d="m533 156 4 4 7-8" fill="none" stroke="#123d37" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></g>
          <g className="hrj-engineer"><circle cx="105" cy="92" r="29" fill="#dcb58b"/><path d="M77 90q5-34 33-30 24 5 24 27-12-11-25-10-16 2-32 13" fill="#172736"/><path d="M59 166q8-41 47-41 40 0 49 41" fill="#4e8190" stroke="#a4c6c8" strokeWidth="2"/><path d="M96 100q10 8 21 0m-22-8h3m20 0h3" stroke="#754e4a" strokeWidth="2" fill="none" strokeLinecap="round"/><path d="M151 145q19-5 29 5" stroke="#dcb58b" strokeWidth="9" strokeLinecap="round"/><path d="M186 150q18-25 41-30" stroke="#dcb58b" strokeWidth="7" strokeLinecap="round"/></g>
          <g className="hrj-wave" fill="none" stroke="#80cdb0" strokeWidth="3" strokeLinecap="round"><path d="M219 111h11l8-17 12 37 11-26 10 6h11"/><path d="M230 146h46" stroke="#a7bac8" strokeWidth="1.5"/></g>
          <g className="hrj-report"><path d="m362 354 90-9 13 14-6 91-91 9-12-13z" fill="#f1f5f7" stroke="#bfd2d7" strokeWidth="2"/><path d="m452 346 2 17 14-4" fill="#d7e4e7"/><path d="m379 378 55-5m-54 16 39-4" stroke="#8da5ad" strokeWidth="3" strokeLinecap="round"/><path d="M382 425v-15h14v15m8 0v-25h14v25m8 0v-32h14v32" fill="#74c3a1" opacity=".85"/><path d="M378 431h65" stroke="#8099a4" strokeWidth="2"/></g>
          <g className="hrj-handoff" fill="none" stroke="#83d4b0" strokeWidth="2.5" markerEnd="url(#hrj-arrow)"><path d="M446 143q49-28 75-12"/><path d="M504 325q23 5 41 27"/><path d="M353 391q-33 28-65 27"/></g>
        </svg>
        <div className="hrj-scene-foot"><span>{tr("Illustrative engineering journey · not a product schematic")}</span><span>{tr("Concept · review · handoff")}</span></div>
      </div>

      <div className="hrj-story-copy">
        <p className="eyebrow">{`${tr("Checkpoint")} ${active + 1}`}</p>
        <h3>{tr(current.title)}</h3>
        <p>{tr(current.detail)}</p>
        <div className="hrj-progress-row">
          <span>{tr("Preparation checkpoints")} · {completed.length}/{stages.length}</span>
          <span className="hrj-storage-note">{loaded ? tr(storageAvailable ? "Saved on this device" : "Progress is for this visit only") : ""}</span>
        </div>
        <div className="hrj-progress" role="progressbar" aria-label={tr("Preparation checkpoints")} aria-valuemin={0} aria-valuemax={stages.length} aria-valuenow={completed.length}><span style={{ transform: `scaleX(${progress})` }} /></div>
        <div className="hrj-actions">
          <button type="button" className="hrj-complete" aria-pressed={completed.includes(active)} onClick={toggleCheckpoint}>
            <span aria-hidden="true">{completed.includes(active) ? "✓" : "+"}</span>{tr(completed.includes(active) ? "Checkpoint complete" : "Mark this checkpoint complete")}
          </button>
          {evidence && <details className="hrj-evidence">
            <summary>{tr("See a sample order")}</summary>
            <figure><a href={evidence.src} target="_blank" rel="noreferrer"><img src={evidence.src} loading="lazy" alt={tr(evidence.alt)} /></a><figcaption>{tr("Actual interface · fictional order data")}</figcaption></figure>
          </details>}
        </div>
      </div>
    </div>

    <div className="hrj-route-wrap">
      <div className="hrj-route-heading"><strong>{tr("The route")}</strong><span>{tr("Select any point to explore it")}</span></div>
      <div className="hrj-route" style={{ "--hrj-route-offset": String(1800 - (1800 * active) / (stages.length - 1)) } as CSSProperties}>
        <svg className="hrj-route-line" viewBox="0 0 1000 260" preserveAspectRatio="none" aria-hidden="true">
          <path className="hrj-route-base" d="M125 54H855Q915 54 915 84V176Q915 206 855 206H125" />
          <path className="hrj-route-fill" d="M125 54H855Q915 54 915 84V176Q915 206 855 206H125" />
        </svg>
        <ol>{stages.map((stage, index) => <li key={stage.title} className={`hrj-stop hrj-stop-${index + 1}${active === index ? " is-active" : ""}${completed.includes(index) ? " is-complete" : ""}`}>
          <button type="button" aria-current={active === index ? "step" : undefined} aria-pressed={active === index} onClick={() => selectStage(index)}>
            <span className="hrj-stop-number">{completed.includes(index) ? "✓" : String(index + 1).padStart(2, "0")}</span><span className="hrj-stop-label">{tr(stage.title)}</span>
          </button>
        </li>)}</ol>
      </div>
    </div>
    <div className="hrj-bottom">
      <p><strong>{tr("What the review includes")}</strong><span>{tr("A 45-minute consultation, written feasibility and next-steps summary, and one follow-up round. Several related questions can be sent together in one order message.")}</span></p>
      <Link className="hrj-guide-link" to="/journal/hardware-idea-review-guide">{tr("Read the detailed preparation guide")} <Arrow /></Link>
    </div>
    <p className="hrj-separation-note">{tr("This guided journey is for the public Hardware Idea Review. Bespoke PCB work follows its own proposal, scope and project-specific checkpoints.")}</p>
  </section>;
}
