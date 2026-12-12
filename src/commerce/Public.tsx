import EventSupport from './EventSupport';
import CallCalendar from "./CallCalendar";
import { useCalendarLanguage } from "./calendarLanguage";
import { consultationSlug, dubaiDay, type CalendarTime } from "./consultation";
import CompanyLicence from "./CompanyLicence";
import OrderMilestonesPreview from "./OrderMilestonesPreview";
import HardwareReviewJourney from "./HardwareReviewJourney";
import { serviceVisual } from "./serviceVisuals";
import {useCopy} from "../i18n/locale";
import {useLocale} from "../i18n/locale";
import { prototypeSlug } from "./prototype";
import { Availability, BriefInput } from "./Brief";
import {clearBrief} from "./draft";
import { CaseLinks } from "./CaseStudies";
import ServiceFinder from "./ServiceFinder";
import { useEffect, useRef, useState, FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import Seo from "../components/ui/Seo";
import { useAuth } from "../lib/useAuth";
import { useCatalog } from "./context";
import { money, ShopItem } from "./types";
import { FIVERR_URL } from "./catalog";
import { api, trackJourney } from "./api";
import { Arrow, ButtonLink, Notice, PageIntro } from "./Shell";

function EngineeringTime(){
  const {items}=useCatalog();
  const tr=useCopy();
  const options=["hourly-engineering",consultationSlug].map(slug=>items.find(i=>i.slug===slug&&i.published));
  if(!options.some(Boolean))return null;
  return <div className="time-options">{options.map((item,index)=>item&&<article key={item.slug}>
    <div className="time-title">
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {index===0?<><circle cx="16" cy="18" r="11"/><path d="M16 7V3m-4 0h8m4 7 3-3M16 11v7l5 3"/></>:<><rect x="3" y="6" width="26" height="23" rx="4"/><path d="M3 13h26M10 3v6m12-6v6m-11 12 3 3 7-7"/></>}
      </svg>
      <h3>{tr(item.title)}</h3>
    </div>
    <p>{index===0?tr("Need a board change or help debugging? Get an estimate, set a time limit and follow the work in your project."):tr("Talk through a design decision with Shoaib. Pick a free slot and send your question before the call.")}</p>
    <div className="time-action"><strong>{money(item.price_minor,item.currency)}{index===0?tr(" / hour"):tr(" · 60 minutes")}</strong>
      <ButtonLink to={"/services/"+item.slug+(index===1?"#call-calendar":"")}>{index===0?tr("Get an hourly estimate"):tr("Choose a date")}</ButtonLink>
    </div>
  </article>)}</div>;
}

function ServiceComparison({featured=false}:{featured?:boolean}) {
  const tr=useCopy();
  const { items, available } = useCatalog();
  return (
    <div className="service-comparison">
      {items.filter((item) => item.kind === "service" && (!featured || ["custom-pcb-design","hardware-idea-review","pcb-pre-order-review"].includes(item.slug))).map((item) => (
        <article className="service-plan" key={item.slug}>
          <header>
            <p className="eyebrow">{tr(item.category.replace(/^\d+ \/ /, ""))}</p>
            <h3>{tr(item.title)}</h3>
          </header>
          <p className="service-plan-price">
            <small>{item.slug==="hourly-engineering" ? tr("Hourly rate") : item.slug===prototypeSlug ? tr("Project pricing") : item.requires_quote ? tr("Starting from") : available ? tr("Fixed price") : tr("Guide price")}</small>
            <strong>{item.slug===prototypeSlug ? tr("By quote") : money(item.price_minor, item.currency)}{item.slug==="hourly-engineering"&&tr(" / hour")}</strong>
          </p>
          <p>{tr(item.summary)}</p>
          <ul aria-label={tr("Deliverables")}>
            {item.scope.split(/\n|;/).map((entry) => entry.trim()).filter(Boolean).map((entry) => <li key={entry}>{tr(entry)}</li>)}
          </ul>
          <div className="service-plan-footer">
            <small>{item.slug===consultationSlug ? tr("60-minute live consultation") : item.requires_quote ? tr("Final scope and price agreed before payment") : item.delivery_days+" "+tr("business days after kickoff")}</small>
            <ButtonLink to={`/services/${item.slug}`}>{item.requires_quote ? tr("View quote details") : tr("View service")}</ButtonLink>
          </div>
        </article>
      ))}
    </div>
  );
}

const projectStages = [
  { title: "Scope the idea", text: "Share a short brief. We agree on the deliverables, price and timeline before you pay." },
  { title: "Design the hardware", text: "We design the PCB or enclosure and coordinate with suppliers when included in your scope. Review drawings and updates in your order." },
  { title: "Build and test a prototype", text: "For projects that include prototyping, we check the sample against the agreed test plan and document what needs changing." },
  { title: "Prepare for manufacture", text: "We hand over the agreed files and assembly notes, and can coordinate production when it’s part of your quote." },
];

const clientReviews: {
  project: string;
  quote?: string;
  country: string;
  rating: string;
  context: string;
  image?: string;
}[] = [
  { project: "Basketball shot tracker", quote: "Shoaib delivered an exceptional PCB design for my basketball shot tracker project.", country: "United States", rating: "5", context: "The client highlighted schematic improvements and a Gerber check before delivery.", image: "/products/basketball-shot-timer-pcb.webp" },
  { project: "EMC engineering support", quote: "His documentation was thorough, his recommendations were well reasoned", country: "Iceland", rating: "5", context: "The client valued the explanation behind each recommendation." },
  { project: "PCB architecture review", quote: "clean, well-organized, and fully documented", country: "United States", rating: "4.7", context: "The client appreciated the review of potential edge cases and practical design recommendations." },
  { project: "PCB engineering guidance", country: "Germany", rating: "4.7", context: "The client found Shoaib’s technical expertise helpful and recommended working with him." },
  { project: "Repeat PCB collaboration", country: "Mauritius", rating: "5", context: "After a second collaboration, the client said they would return for future work." },
];

function ClientTestimonials() {
  const {t:tr,lang}=useLocale();
  const reviews = useRef<HTMLDivElement>(null);
  function step(direction:number) {
    const el=reviews.current;
    if(!el || el.children.length<2)return;
    const distance=el.children[1].getBoundingClientRect().left-el.children[0].getBoundingClientRect().left;
    el.scrollBy({left:distance*direction,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  }
  return (
    <section className="section client-testimonials" id="testimonials" aria-labelledby="testimonials-title">
      <div className="section-heading">
        <h2 id="testimonials-title">{tr("Client testimonials")}</h2>
        <a className="text-link" href={FIVERR_URL} target="_blank" rel="noreferrer">{tr("Read the original reviews")} <Arrow /></a>
      </div>
      <div className="review-controls">
        <button aria-label={tr("Previous review")} onClick={()=>step(-1)}>{lang==="ar"?"→":"←"}</button>
        <button aria-label={tr("Next review")} onClick={()=>step(1)}>{lang==="ar"?"←":"→"}</button>
      </div>
      <div className="client-review-grid" ref={reviews}>
        {clientReviews.map((review) => (
          <article className="client-review" key={review.project}>
            <div className="client-review-media">
              {review.image ? <img src={review.image} alt={tr("Basketball shot timer board render")} loading="lazy" /> : (
                <span>{tr("Project image not shared publicly")}</span>
              )}
            </div>
            <div>
              <h3>{tr(review.project)}</h3>
              {review.quote ? <blockquote>“{tr(review.quote)}”</blockquote> : <p className="client-review-summary">{tr("Review summary")}</p>}
              <p>{tr(review.context)}</p>
              <p className="micro">{tr("Client in")} {tr(review.country)} · {review.rating}/5</p>
            </div>
          </article>
        ))}
      </div>
      <p className="micro">{tr("Selected excerpts and summaries from reviews of Shoaib’s freelance engineering work.")}</p>
    </section>
  );
}

function EventLabel(){return useLocale().lang==="ar"?"دعم الفعاليات ↓":"Event support ↓"}
export function Home() {
  const tr=useCopy();
  return (
    <>
      <Seo
        title={tr("Custom PCB design & electronics prototypes in Dubai")}
        url="/"
        description={tr("Make your next hardware decision with confidence. PCB design, engineering consultations and clear, scoped reviews from Capistor in Dubai.")}
        image="/redesign/race-timing-board-angle.webp"
      />
      <section className="hero hero-full-bleed">
        <img className="hero-backdrop" src="/redesign/race-timing-board-angle.webp" alt="" {...{fetchpriority:"high"}} />
        <div className="hero-copy">
          <h1>{tr("Custom PCB design")} <em>{tr("and electronics prototypes")}</em></h1>
          <p className="hero-description">{tr("Work directly with Shoaib in Dubai, from a first sketch to a working board.")}</p>
          <div className="actions"><ButtonLink to="/brief">{tr("Describe my project")}</ButtonLink><a className="text-link" href="#start-here">{tr("Compare services ↓")}</a><a className="text-link" href="#event-support"><EventLabel /></a></div>
          <details className="quick-finder"><summary>{tr("Help me choose a service")}</summary><ServiceFinder /></details>
        </div>
      </section>
      <section className="proof-band" aria-label={tr("Engineer and client review")}>
        <Link to="/cv"><img src="/cv_assets/my_picture.png" alt="" width="60" height="60" /><span><strong>{tr("Shoaib Mustafa")}</strong><br/>{tr("Hardware engineer · Dubai")}</span></Link>
        <div><blockquote>“{tr(clientReviews[0].quote??"")}”</blockquote><a href="#testimonials">{tr("US client · 5/5 · See more reviews")}</a></div>
      </section>
      <section className="section" id="start-here">
        <div className="section-heading"><h2>{tr("Compare services")}</h2><Link className="text-link" to="/services">{tr("All engineering services →")}</Link></div>
        <ServiceComparison featured />
        <EngineeringTime />
        <div className="prototype-band"><div><h3>{tr("Need a complete working prototype?")}</h3><p>{tr("Plan the electronics, firmware, enclosure and testing together.")}</p></div><ButtonLink to={"/services/"+prototypeSlug}>{tr("Explore prototype development")}</ButtonLink></div>
      </section>
      <EventSupport />
      <section className="section review-preview" aria-labelledby="review-preview-title">
        <div>
          <p className="eyebrow">{tr("NOT SURE WHAT TO BUILD FIRST?")}</p>
          <h2 id="review-preview-title">{tr("Start with a structured hardware conversation.")}</h2>
          <p>{tr("See how a 45-minute idea review moves from a short brief to a written next-step plan, with time to prepare before you book.")}</p>
        </div>
        <ButtonLink to="/services/hardware-idea-review#order-walkthrough">{tr("Preview the review journey")} <Arrow /></ButtonLink>
      </section>
      <section className="section project-story" aria-labelledby="project-story-title">
        <div className="section-heading"><h2 id="project-story-title">{tr("How a hardware project unfolds")}</h2></div>
        <ol className="project-story-grid">
          {projectStages.map((stage, index) => (
            <li key={stage.title}>
              <img src={`/redesign/workflow-${index + 1}.webp`} alt="" width={520} height={693} loading="lazy" />
              <h3>{tr(stage.title)}</h3>
              <p>{tr(stage.text)}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="guarantee-strip">
        <div>
          <p className="eyebrow">{tr("ENGINEERING INTEGRITY GUARANTEE")}</p>
          <h2>{tr("We take responsibility for the work.")}</h2>
        </div>
        <p>
          {tr("A verified engineering flaw introduced by Capistor is corrected, remade or replaced without charge. If it cannot be corrected, the affected design fee is refunded in full. Physical PCBs supplied by Capistor pass the quality-control steps recorded for the order before dispatch.")}
        </p>
        <Link className="text-link" to="/legal/refunds">{tr("Read the guarantee")} <Arrow /></Link>
      </section>
      <ClientTestimonials />
      <section className="section">
        <div className="section-heading">
          <div>
            <h2>{tr("Ready to discuss your design?")}</h2><ButtonLink to="/brief">{tr("Describe my project")}</ButtonLink>
            <p>{tr("Our guides help you write a useful brief, prepare PCB files for review and know what to expect before fabrication.")}</p>
          </div>
          <Link className="text-link" to="/journal">{tr("Read the project guides")} <Arrow /></Link>
        </div>
      </section>
    </>
  );
}
export function Services() {
  const tr=useCopy();
  return (
    <div className="page-wrap">
      <Seo title={tr("PCB design & engineering services")} url="/services" />
      <PageIntro
        label={tr("ENGINEERING SERVICES")}
        title={tr("A useful next step. A defined scope.")}
      >
        <p>
          {tr("Start with a consultation, get your design reviewed, or commission a custom board. Every service has clear inclusions and limits.")}
        </p>
      </PageIntro>
      <ServiceComparison />
      <EventSupport />
      <section className="two-col section">
        <div>
          <h2>{tr("Before the clock starts.")}</h2>
          <p>
            {tr("Delivery windows start after scope is agreed, required files are received, both parties sign, and payment is confirmed. Requested changes and missing information can affect the schedule; updates belong in your project record.")}
          </p>
        </div>
        <div>
          <h3>{tr("Have something different in mind?")}</h3>
          <p>
            {tr("CAD, enclosure work, firmware or a larger development project can be scoped separately. Explain the outcome you need and we’ll establish what fits.")}
          </p>
          <a className="text-link" href="mailto:inquiry@capistortechnologies.com">
            {tr("Discuss a custom project")} <Arrow />
          </a>
        </div>
      </section>
      <section className="faq">
        <h2>{tr("A few things to know.")}</h2>
        {[
          [
            "Can I share confidential files?",
            "Start with a non-confidential brief. Project uploads open only after the current NDA is signed by both parties. Do not put secrets in the initial brief.",
          ],
          [
            "Is a design review a certification?",
            "No. A review identifies issues within the agreed scope. It is not a safety certification, compliance assessment, physical test or guarantee of production readiness.",
          ],
          [
            "What if I prefer Fiverr?",
            "You can discuss a separately scoped order on Fiverr. Its payment process, terms and fees apply there. Please do not pay twice for the same work.",
          ],
          [
            "Can I buy a downloadable design?",
            "Published releases in the digital shop include a file list, version and usage licence. Access is released after payment confirmation.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{tr(q)}</summary>
            <p>{tr(a)}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
export function Shop() {
  const tr=useCopy();
  const { items } = useCatalog();
  const products = items.filter((i) => i.kind === "digital");
  return (
    <div className="page-wrap">
      <Seo
        title={tr("Digital PCB designs, CAD files & 3D print files")}
        url="/shop"
      />
      <PageIntro
        label={tr("THE DIGITAL WORKBENCH")}
        title={tr("Digital design library")}
      >
        <p>
          {products.some(i=>i.checkout_enabled) ? tr("Check the file list, version, compatibility and licence for each design.") : tr("Browse project previews. These designs are not yet available for download.")}
        </p>
      </PageIntro>
      {products.length ? (
        <div className="product-grid">
          {products.map((i) => (
            <Link
              to={`/shop/${i.slug}`}
              className="product-tile"
              key={i.id}
              onClick={() => void trackJourney("product_click")}
            >
              {i.image_url ? (
                <img src={i.image_url} alt={tr(i.title)} loading="lazy" decoding="async" />
              ) : (
                <div className="file-cover" aria-hidden="true">
                  {tr(i.category)}
                  <span>↗</span>
                </div>
              )}
              <p className="eyebrow">
                {tr(i.category)} {tr("· V")}{tr(i.version??"")}
              </p>
              <h2>{tr(i.title)}</h2>
              <p>{tr(i.summary)}</p>
              <div className="product-price-row"><strong>{i.checkout_enabled ? money(i.price_minor, i.currency) : tr("Preview only")}</strong><span>{tr("View design")}</span></div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-shop">
          <div className="empty-glyph" aria-hidden="true">
            [ + ]
          </div>
          <p className="eyebrow">{tr("FIRST RELEASES IN PREPARATION")}</p>
          <h2>{tr("The workbench is taking shape.")}</h2>
          <p>
            {tr("No downloadable products are on sale yet. Looking for a particular PCB, design file or printable part? Tell me what would be useful.")}
          </p>
          <a
            className="button"
            href="mailto:inquiry@capistortechnologies.com?subject=Digital%20product%20request"
          >
            {tr("Suggest a useful design")} <Arrow />
          </a>
        </div>
      )}
    </div>
  );
}
const serviceOutcomes: Record<string, string> = {
  "custom-pcb-design": "Agree on the board requirements, layout files and manufacturing handoff before work begins.",
  "hardware-idea-review": "Leave with a written next-step plan covering feasibility, key risks and what to prototype first.",
  "pcb-pre-order-review": "Get a prioritised list of findings you can act on before submitting your files to a fabricator.",
};

function ConsultationBookingIntro({ enabled }: { enabled: boolean }) {
  const [time,setTime] = useState<CalendarTime|null>(null);
  const { text } = useCalendarLanguage();
  const query = time ? new URLSearchParams({slot:time.id,date:dubaiDay(time.starts_at)}) : null;
  return <div className="stack-form">
    <CallCalendar id="call-calendar" value={time} onSelect={setTime} />
    {query && enabled && <ButtonLink to={`/checkout/${consultationSlug}?${query}`}>{text("Continue with this time","المتابعة بهذا الموعد")}</ButtonLink>}
    <p className="micro">{text(
      "Choose a time, describe your question, then pay securely through Stripe. The time is held when you save the order and confirmed after payment.",
      "اختر الوقت، ثم اشرح سؤالك وادفع بأمان عبر Stripe. يُحجز الوقت مؤقتًا عند حفظ الطلب ويُؤكّد بعد الدفع.",
    )}</p>
  </div>;
}

export function ItemPage() {
  const tr=useCopy();
  const { slug } = useParams();
  const { items, available, business, loading } = useCatalog();
  const item = items.find((i) => i.slug === slug);
  useEffect(() => {
    if (item) void trackJourney("product_view");
  }, [item]);
  if (!item)
    return (
      <div className="page-wrap">
        <PageIntro
          label={tr("CATALOGUE")}
          title={loading ? tr("Loading…") : tr("Item not found")}
        />
        <ButtonLink to="/services">{tr("See available services")}</ButtonLink>
      </div>
    );
  const visual = serviceVisual(item);
  return (
    <div className="page-wrap">
      <Seo
        title={tr(item.title)}
        description={tr(item.summary)}
        image={visual?.image}
        url={`/${item.kind === "service" ? "services" : "shop"}/${item.slug}`}
      />
      <Link
        className="back-link"
        to={item.kind === "service" ? "/services" : "/shop"}
      >
        ← {item.kind === "service" ? tr("All services") : tr("Digital shop")}
      </Link>
      <div className="item-layout">
        <article>
          <p className="eyebrow">{tr(item.category)}</p>
          <h1>{tr(item.title)}</h1>
          <p className="large-copy">{tr(item.summary)}</p>
          {item.kind==="service" && available && business.legal_approved && (item.checkout_enabled || item.requires_quote) &&
            <div className="service-action"><strong>{item.slug===prototypeSlug?tr("Priced by proposal"):(item.slug==="hourly-engineering"?"":item.requires_quote?tr("From "):"")+money(item.price_minor,item.currency)+(item.slug==="hourly-engineering"?tr(" / hour"):"")}</strong>
              {item.slug===consultationSlug
                ? business.stripe_enabled && <a className="button" href="#call-calendar">{tr("Choose a date")}</a>
                : <ButtonLink to={"/checkout/"+item.slug}>{item.requires_quote?tr("Request a quote"):tr("Continue to checkout")}</ButtonLink>}
            </div>}
          {item.slug===consultationSlug
            ? <ConsultationBookingIntro enabled={available && business.legal_approved && business.stripe_enabled && item.checkout_enabled} />
            : item.booking_required && <Availability />}
          {visual && (
            <figure className="service-example">
              <img className="item-image" src={visual.image}
                alt={tr(visual.caption)} />
              {item.kind === "service" && <figcaption>
                {tr(visual.caption)}
                {visual.full && <a className="text-link" href={visual.full} target="_blank" rel="noopener noreferrer">{tr("View original photo")}</a>}
              </figcaption>}
            </figure>
          )}
          {serviceOutcomes[item.slug] && <p className="large-copy">{tr(serviceOutcomes[item.slug])}</p>}
          <div className="prose-text">{tr(item.description)}</div>
          {item.slug==="hourly-engineering"&&<section className="time-example">
            <h2>{tr("How the time limit works")}</h2>
            <p>{tr("For example, if we estimate two to four hours at $60 an hour and you choose three, you authorise up to $180 before any discount. The timer stops at three hours. More time requires a new agreement.")}</p>
            <div dir="ltr" className="time-stops" aria-hidden="true">{[50,80,90,100].map(n=><b key={n}>{n}%</b>)}</div>
            <p>{tr("At 50%, 80%, 90% and 100% you’ll get an email with the latest findings and a link to any shared files. Your order shows the time log and the unused balance.")}</p>
          </section>}
          {item.slug==="hardware-idea-review" && <HardwareReviewJourney />}
          {item.slug==="custom-pcb-design" && <OrderMilestonesPreview />}
          <section>
            <h2>{tr("What’s included")}</h2>
            <ul className="deliverables-list">{item.scope.split(/\n|;/).map((entry) => entry.trim()).filter(Boolean).map((entry) => <li key={entry}><span aria-hidden="true">✓</span>{tr(entry)}</li>)}</ul>
          </section>
          <section>
            <h2>{tr("What’s outside the scope")}</h2>
            <p className="prose-text">{tr(item.exclusions)}</p>
          </section>
          {item.kind === "digital" ? (
            <section>
              <h2>{tr("Usage licence · version")} {tr(item.version??"")}</h2>
              <p>{tr("Use and modify the files for your own personal or internal company projects. Ownership stays with Capistor; resale and redistribution are not permitted.")}</p>
              <details><summary>{tr("Read the full product licence")}</summary><p className="prose-text">{tr(item.license_text??"")}</p></details>
            </section>
          ) : item.slug===consultationSlug ? (
            <section>
              <h2>{tr("Bring a focused question")}</h2>
              <p>{tr("Tell us the decision you need to make and what you’ve tried. After payment your joining link and calendar download appear in the order workspace.")}</p>
            </section>
          ) : item.booking_required ? (
            <section>
              <h2>{tr("Book without back-and-forth")}</h2>
              <p>
                {tr("Create the order, pay securely, then choose an available call time in your workspace. Your workspace includes a joining link and a calendar download.")}
              </p>
            </section>
          ) : (
            <section>
              <h2>{tr("How your project starts")}</h2>
              <p>
                {tr("Share a non-confidential brief. We’ll review the fit and prepare your project-specific NDA and agreement. You can review and sign them in your workspace before paying. Confidential uploads open after both NDA signatures.")}
              </p>
            </section>
          )}
        </article>
        <aside className="order-card">
          <p className="eyebrow">
            {item.kind==="digital" && !item.checkout_enabled ? tr("DESIGN LIBRARY") : item.slug==="hourly-engineering"?tr("Hourly rate"):item.slug===prototypeSlug?tr("CUSTOM PROJECT"):item.requires_quote
              ? tr("STARTING FROM")
              : available
                ? item.kind === "digital" ? tr("DIGITAL DOWNLOAD") : tr("YOUR SERVICE")
                : tr("GUIDE PRICE")}
          </p>
          <div className="big-price">
            {item.kind==="digital" && !item.checkout_enabled ? tr("Preview only") : item.slug===prototypeSlug?tr("By quote"):money(item.price_minor, item.currency)+(item.slug==="hourly-engineering"?tr(" / hour"):"")}
          </div>
          <p className="price-note">
            {item.kind==="digital" && !item.checkout_enabled ? tr("No downloads or payments are available for this preview.") : item.slug==="hourly-engineering" ? tr("Agree the estimate, then choose your authorized hours and maximum prepaid amount. Extra time requires separate approval.") : item.requires_quote ? tr("Final scope and price are agreed before payment.") : item.tax_mode === "automatic"
              ? tr("Includes applicable tax, calculated at checkout.")
              : item.tax_bps
                ? `Plus ${item.tax_bps / 100}% tax · total ${money(item.price_minor + Math.round((item.price_minor * item.tax_bps) / 10000), item.currency)}`
                : tr("The total shown is payable; no additional tax is added.")}
          </p>
          <dl>
            <dt>{tr("Delivery")}</dt>
            <dd>
              {item.kind === "digital"
                ? tr("After confirmed payment")
                : item.requires_quote
                  ? tr("Agreed in your proposal")
                  : item.slug===consultationSlug ? tr("60-minute live consultation")
                  : item.delivery_days+" "+tr("business days after kickoff")}
            </dd>
            {item.slug!==consultationSlug && <>
              <dt>{item.kind === "digital" ? tr("Release") : tr("Revisions")}</dt>
              <dd>
                {item.kind === "digital"
                  ? tr("Version")+" "+tr(item.version??"")
                  : item.revision_limit+" "+tr("included round(s)")}
              </dd>
            </>}
          </dl>
          <div className="order-trust">
            <strong>{tr("100% engineering-flaw guarantee")}</strong>
            <span>{tr("Secure payment verification")}</span>
            <span>{tr("Versioned files and order history")}</span>
            {item.kind === "digital" && <span>{tr("Files release only after confirmed payment")}</span>}
          </div>
          {available &&
          business.legal_approved &&
          (item.slug!==consultationSlug || business.stripe_enabled) &&
          (item.checkout_enabled || item.requires_quote) ? (
            item.slug===consultationSlug
              ? <a className="button" href="#call-calendar">{tr("Choose a date")}</a>
              : <ButtonLink to={`/checkout/${item.slug}`}>{item.requires_quote ? tr("Request a quote") : tr("Continue to checkout")}</ButtonLink>
          ) : (
            <>
              <Notice>
                {item.kind === "digital" ? tr("This design is not released for sale yet. Contact us for release updates or a custom design with an agreed scope.") : tr("Contact us to confirm price, scope and availability for this service.")}
              </Notice>
              <a
                className="button full"
                href={`mailto:${business.contact_email}?subject=${encodeURIComponent(item.title)}`}
              >
                {tr("Request a proposal")} <Arrow />
              </a>
            </>
          )}
          {business.fiverr_enabled && (
            <a
              className="alternative"
              href={FIVERR_URL}
              target="_blank"
              rel="noreferrer"
            >
              {tr("Prefer Fiverr? Discuss an order there")} <Arrow />
            </a>
          )}
          <p className="micro">
            {tr("Questions before committing?")}{" "}
            <a href={`mailto:${business.contact_email}`}>{tr("Contact Shoaib.")}</a>
          </p>
        </aside>
      </div>
    </div>
  );
}
export function CheckoutPage() {
  const tr=useCopy();
  const { slug } = useParams();
  const { items, available, business, loading } = useCatalog();
  const item = items.find((entry) => entry.slug === slug);
  const checkoutVisual = item ? serviceVisual(item) : undefined;
  return <div className="page-wrap">
    <PageIntro label={item?.requires_quote ? tr("QUOTE REQUEST") : tr("CHECKOUT")} title={item?.requires_quote ? tr("Tell us about your project") : tr("Review your order")}><p>{item?.requires_quote?tr("Describe the work first. You won’t be charged for requesting a quote."):tr("Check the details and review the terms before payment.")}</p></PageIntro>
    <ol className="checkout-steps" aria-label={tr("Checkout progress")}>
      {item?.slug===consultationSlug ? <>
        <li aria-current="step">{tr("Time and question")}</li>
        <li>{tr("Reservation")}</li>
        <li>{tr("Payment")}</li>
        <li>{tr("Confirmed call")}</li>
      </> : <>
        <li aria-current="step">{item?.requires_quote?tr("Project brief"):tr("Your details")}</li>
        <li>{item?.kind === "digital" ? tr("Licence & policies") : tr("Agreements")}</li>
        <li>{tr("Payment")}</li><li>{item?.kind === "digital" ? tr("Downloads") : tr("Project or booking")}</li>
      </>}
    </ol>
    {loading ? <p role="status">{tr("Loading your order…")}</p> : item && available && business.legal_approved &&
      (item.slug!==consultationSlug || business.stripe_enabled) && (item.checkout_enabled || item.requires_quote) ?
      <div className="checkout-layout">
        <section className="checkout-form-panel"><h2>{item.kind==="service"?tr("Your project"):tr("Your contact details")}</h2><OrderForm key={item.slug} item={item} /></section>
        <aside className="order-card checkout-summary" aria-label={tr("Order summary")}>
          {checkoutVisual && <img src={checkoutVisual.thumbnail} alt={tr(checkoutVisual.caption)} />}
          <p className="eyebrow">{item.requires_quote?tr("QUOTE REQUEST"):tr("ORDER SUMMARY")}</p><h2>{tr(item.title)}</h2>
          <div className="big-price">{item.kind==="digital" && !item.checkout_enabled ? tr("Preview only") : item.slug===prototypeSlug?tr("By quote"):money(item.price_minor, item.currency)+(item.slug==="hourly-engineering"?tr(" / hour"):"")}</div>
          <p className="price-note">{item.slug===prototypeSlug ? tr("Scope, price and timing are agreed in your proposal.") : item.slug==="hourly-engineering" ? tr("Hourly rate. Choose authorized hours within the staff estimate before any payment.") : item.requires_quote ? tr("Starting price. Your final quote is agreed before payment.") : item.tax_mode === "automatic" ? tr("Includes applicable tax, calculated at checkout.") : item.tax_bps ? `Plus ${item.tax_bps / 100}% tax.` : tr("No additional tax is added.")}</p>
          <div className="order-trust"><span>{item.kind === "digital" ? tr("Files unlock after payment verification") : tr("Scope and terms reviewed before payment")}</span><span>{tr("Order history in your account")}</span></div>
          <Link className="text-link" to={`/${item.kind === "digital" ? "shop" : "services"}/${item.slug}`}>{tr("Review full details")}</Link>
        </aside>
      </div> : <Notice>{tr("This item is not available for checkout yet.")}</Notice>}
  </div>;
}
function OrderForm({ item }: { item: ShopItem }) {
  const tr=useCopy();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const scheduledCall = item.slug === consultationSlug;
  const [callTime,setCallTime] = useState<CalendarTime|null>(null);
  const checkoutPath = `/checkout/${item.slug}${scheduledCall && query.size ? "?" + query.toString() : ""}`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  const started = useRef(false);
  useEffect(() => {
    if (!started.current && user) {
      started.current = true;
      void trackJourney("checkout_start");
    }
  }, [item.id, item.kind, user]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (scheduledCall && !callTime) {
      setError(tr("Choose an available call time first."));
      return;
    }
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const r = await api<{ id: string }>("create-order", {
        item_id: item.id,
        ...(scheduledCall && callTime ? {call_slot_id:callTime.id} : {}),
        prototype: item.slug===prototypeSlug,
        request_key: requestKey,
        client_name: f.get("name"),
        company: f.get("company") || "",
        billing_address: f.get("address"),
        brief: f.get("brief"),
        phone_e164: f.get("phone"),
        marketing_phone_consent: f.get("marketing_phone") === "on",
        accept_terms: f.get("terms") === "on",
        accept_license:
          item.kind === "digital" ? f.get("license") === "on" : false,
      });
      void trackJourney("checkout_details");
      clearBrief(item.slug);
      navigate(`/portal/orders/${r.id}?tab=${item.kind === "digital" || item.agreement_required === false ? "payment" : "agreements"}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <p>{tr("Checking your account…")}</p>;
  if (!user)
    return (
      <div className="stack-form">
      {item.kind==="service" && <BriefInput slug={item.slug} />}
      <p>{tr("Sign in to save this request to your private workspace and review the terms.")}</p>
      <ButtonLink
        to={`/login?next=${encodeURIComponent(checkoutPath)}`}
      >
        {tr("Sign in to continue")}
      </ButtonLink></div>
    );
  return (
    <form onSubmit={submit} className="stack-form">
      {scheduledCall && <CallCalendar value={callTime} onSelect={setCallTime} initialSlot={query.get("slot")}
        initialDay={query.get("date")} disabled={busy} />}
      {item.kind==="service" && <BriefInput slug={item.slug} />}
      <label>
        {tr("Your full name")}
        <input name="name" required maxLength={150} autoComplete="name" />
      </label>
      <label>
        {tr("Company (optional)")}
        <input name="company" maxLength={200} autoComplete="organization" />
      </label>
      <label>
        {tr("Billing address")}
        <textarea
          name="address"
          required
          maxLength={2000}
          autoComplete="street-address"
        />
      </label>
      <label>
        {tr("Active phone number")}
        <input
          type="tel"
          name="phone"
          required
          pattern="\+[1-9][0-9]{7,14}"
          placeholder="+971501234567"
          autoComplete="tel"
        />
        <span className="micro">
          {tr("Use international format. We use this for appointments, delivery and urgent order updates.")}
        </span>
      </label>
      {item.kind==="digital" && <label>{tr("Intended use")}<textarea name="brief" required maxLength={10000} /></label>}
      <label className="checkbox">
        <input type="checkbox" name="terms" required />
        <span>
          {tr("I accept the")}{" "}
          <Link to="/legal/terms" target="_blank">
            {tr("terms")}
          </Link>{" "}
          {tr("and")}{" "}
          <Link to="/legal/refunds" target="_blank">
            {tr("refund policy")}
          </Link>
          {tr(". I’ve read the")}{" "}
          <Link to="/legal/privacy" target="_blank">
            {tr("privacy policy")}
          </Link>
          .
        </span>
      </label>
      {item.kind === "digital" && (
        <label className="checkbox">
          <input name="license" type="checkbox" required />
          <span>{tr("I accept the product licence: personal or internal company use and modification only; no resale or redistribution.")}<details><summary>{tr("Full licence terms")}</summary><p className="prose-text">{tr(item.license_text??"")}</p></details></span>
        </label>
      )}
      <label className="checkbox">
        <input name="marketing_phone" type="checkbox" />
        <span>
          {tr("Optional: I agree to occasional Capistor offers by phone or message. I can withdraw this at any time. This is not required to order.")}
        </span>
      </label>
      {error && <Notice error>{tr(error)}</Notice>}
      <button disabled={busy || (scheduledCall && !callTime)} className="button full">
        {busy
          ? tr("Creating your workspace…")
          : scheduledCall
            ? tr("Reserve time and review payment")
          : item.kind === "digital"
            ? tr("Review order & pay")
            : item.booking_required
              ? tr("Continue to checkout")
              : tr("Create project request")}{" "}
        <Arrow />
      </button>
      <p className="micro">
        {scheduledCall
          ? tr("Saving your order holds the selected time for 15 minutes. Start Stripe checkout within that window to keep your reservation while paying.")
          : item.kind === "digital"
          ? tr("You will see payment options before paying.")
          : item.booking_required
            ? tr("After payment, choose an available call time in your workspace.")
            : tr("No payment yet. Review your agreements first.")}
      </p>
    </form>
  );
}
export function About() {
  const tr=useCopy();
  const { business } = useCatalog();
  return (
    <div className="page-wrap">
      <Seo title={tr("Meet Shoaib Mustafa & Capistor")} url="/about" />
      <PageIntro
        label={tr("THE ENGINEER BEHIND CAPISTOR")}
        title={tr("Real work starts with a real conversation.")}
      />
      <div className="about-layout">
        <img
          src={business.portrait_url || "/cv_assets/my_picture.png"}
          alt={tr("Shoaib Mustafa")}
        />
        <article>
          <h2>{tr("I’m Shoaib Mustafa.")}</h2>
          <p>
            {tr("I work on PCB design, embedded electronics and the practical decisions involved in developing a product. Capistor is my business, based in the United Arab Emirates.")}
          </p>
          <p>
            {tr("You can start with a specific technical question. I’ll help clarify the requirements, identify what needs investigating, and agree on a useful piece of work.")}
          </p>
          <div className="text-links">
            <Link to="/cv">
              {tr("Experience & background")} <Arrow />
            </Link>
            <a href={FIVERR_URL} target="_blank" rel="noreferrer">
              {tr("See my Fiverr profile & reviews")} <Arrow />
            </a>
          </div>
          <p className="micro">
            {tr("Fiverr reviews describe work completed through my Fiverr profile. Read the original reviews and project context on Fiverr.")}
          </p>
          <hr />
          <h3>{tr("Company details")}</h3>
          <dl className="details-list">
            <dt>{tr("Legal name")}</dt>
            <dd>{business.legal_name}</dd>
            <dt>{tr("Location")}</dt>
            <dd>{tr(business.address)}</dd>
            <dt>{tr("Email")}</dt>
            <dd>
              <a href={`mailto:${business.contact_email}`}>
                {business.contact_email}
              </a>
            </dd>
            {business.registration_number && (
              <>
                <dt>{tr("Registration")}</dt>
                <dd>{business.registration_number}</dd>
              </>
            )}
          </dl>
          {business.verification_url && (
            <a
              className="text-link"
              href={business.verification_url}
              target="_blank"
              rel="noreferrer"
            >
              {tr("Verify the business registration")} <Arrow />
            </a>
          )}
          <CompanyLicence />
        </article>
      </div>
      <section className="section two-col">
        <div>
          <h2>
            {tr("Choose a payment route")}
            <br />
            {tr("you’re comfortable with.")}
          </h2>
        </div>
        <div>
          <p>
            {tr("Eligible wallets and cards are processed on Stripe’s checkout. Bank transfer is available when enabled for your order. Prefer an established marketplace? Discuss a separately scoped order through Fiverr, where Fiverr’s terms and fees apply.")}
          </p>
          <p>
            {tr("Capistor does not hold escrow. Never pay twice for one order; confirm the payment route before sending funds.")}
          </p>
        </div>
      </section>
    </div>
  );
}
export function Legal() {
  const tr=useCopy();
  const language=useLocale().lang;
  const { kind } = useParams();
  const { business } = useCatalog();
  useEffect(() => {
    if (kind) void trackJourney("policy_view");
  }, [kind]);
  const value =
    kind === "privacy"
      ? business.privacy
      : kind === "refunds"
        ? business.refund_policy
        : business.terms;
  const title =
    kind === "privacy"
      ? "Privacy policy"
      : kind === "refunds"
        ? "Refund policy"
        : "Customer terms";
  return (
    <div className="page-wrap narrow">
      <Seo title={tr(title)} url={`/legal/${kind}`} />
      <PageIntro label={tr("CUSTOMER INFORMATION")} title={tr(title)} />
      {kind==="privacy" && <p className="panel">{tr("The optional AI service selector sends your short idea to Cloudflare Workers AI only when you choose it. Leave out personal and confidential information. You can use the ordinary form instead. Brief drafts stay in this tab for up to an hour before submission.")}</p>}
      {business.legal_approved && value ? (
        <>
          {language==="ar" && <p className="micro">هذه ترجمة للاطّلاع. يمكنك مراجعة النص الإنجليزي الأصلي أسفل الصفحة.</p>}
          <PolicyText value={value} />
          {language==="ar" && <details className="panel"><summary>عرض النص الإنجليزي الأصلي</summary><article dir="ltr" lang="en" style={{whiteSpace:"pre-wrap"}}>{value}</article></details>}
        </>
      ) : (
        <Notice>
          {tr("These policies are being finalised. Online ordering stays closed until they are published. For a project proposal and applicable terms, contact")}{" "}
          <a href={`mailto:${business.contact_email}`}>
            {business.contact_email}
          </a>
          .
        </Notice>
      )}
    </div>
  );
}
function PolicyText({ value }: { value: string }) {
  const tr=useCopy();
  return (
    <article className="policy-document">
      {value.split(/\n\n+/).map((block, index) => {
        const text = block.trim();
        if (!text) return null;
        if (index === 0) return <h2 key={index}>{tr(text)}</h2>;
        if (/^Effective date:/i.test(text))
          return <p className="policy-date" key={index}>{tr(text)}</p>;
        if (/^(\d+\.\s+)?[A-Z][A-Z0-9, &/’'-]+$/.test(text) && text.length < 120)
          return <h3 key={index}>{tr(text)}</h3>;
        const lines = text.split("\n");
        if (lines.every((line) => line.trim().startsWith("•")))
          return <ul key={index}>{lines.map((line) => <li key={line}>{tr(line.replace(/^\s*•\s*/, ""))}</li>)}</ul>;
        return <p key={index}>{tr(text)}</p>;
      })}
    </article>
  );
}
export function Work() {
  const tr=useCopy();
  return (
    <div className="page-wrap">
      <Seo title={tr("Selected PCB & electronics work")} url="/work" />
      <PageIntro
        label={tr("SELECTED WORK")}
        title={tr("From a design file to a physical board.")}
      >
        <p>
          {tr("A look at the electronics work shown in Capistor’s portfolio. Explore the engineering background or discuss the requirements for your own project.")}
        </p>
      </PageIntro>
      <CaseLinks />
      <div className="work-grid">
        {[
          [
            "/redesign/pager.jpeg",
            "A compact electronics assembly",
            "Circuit layout and component integration.",
          ],
          [
            "/redesign/heater-produced.jpeg",
            "A manufactured control board",
            "From PCB design to a physical assembly.",
          ],
          [
            "/redesign/macro-render.webp",
            "The detail in a board design",
            "Component placement, routing and mechanical constraints.",
          ],
        ].map(([src, title, desc]) => (
          <figure key={src}>
            <img src={src} alt={tr(title)} loading="lazy" />
            <figcaption>
              <h2>{tr(title)}</h2>
              <p>{tr(desc)}</p>
            </figcaption>
          </figure>
        ))}
      </div>
      <section className="section two-col">
        <h2>
          {tr("Every project has")}
          <br />
          {tr("different constraints.")}
        </h2>
        <div>
          <p>
            {tr("Images show examples of past work; they do not imply that every design is certified or ready for your application. We’ll agree on the appropriate review and testing scope for your project.")}
          </p>
          <ButtonLink to="/services">{tr("Find the right service")}</ButtonLink>
        </div>
      </section>
    </div>
  );
}
