import { prototypeSlug } from "./prototype";
import { Availability, BriefInput } from "./Brief";
import {clearBrief} from "./draft";
import { CaseLinks } from "./CaseStudies";
import ServiceFinder from "./ServiceFinder";
import { useEffect, useRef, useState, FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Seo from "../components/ui/Seo";
import { useAuth } from "../lib/useAuth";
import { useCatalog } from "./context";
import { money, ShopItem } from "./types";
import { FIVERR_URL } from "./catalog";
import { api, trackJourney } from "./api";
import { Arrow, ButtonLink, Notice, PageIntro } from "./Shell";

function ServiceComparison({featured=false}:{featured?:boolean}) {
  const { items, available } = useCatalog();
  return (
    <div className="service-comparison">
      {items.filter((item) => item.kind === "service" && (!featured || ["custom-pcb-design","hardware-idea-review","pcb-pre-order-review"].includes(item.slug))).map((item) => (
        <article className="service-plan" key={item.slug}>
          <header>
            <p className="eyebrow">{item.category.replace(/^\d+ \/ /, "")}</p>
            <h3>{item.title}</h3>
          </header>
          <p className="service-plan-price">
            <small>{item.slug===prototypeSlug ? "Project pricing" : item.requires_quote ? "Starting from" : available ? "Fixed price" : "Guide price"}</small>
            <strong>{item.slug===prototypeSlug ? "By quote" : money(item.price_minor, item.currency)}</strong>
          </p>
          <p>{item.summary}</p>
          <ul aria-label="Deliverables">
            {item.scope.split(/\n|;/).map((entry) => entry.trim()).filter(Boolean).map((entry) => <li key={entry}>{entry}</li>)}
          </ul>
          <div className="service-plan-footer">
            <small>{item.requires_quote ? "Final scope and price agreed before payment" : `${item.delivery_days} business days after kickoff`}</small>
            <ButtonLink to={`/services/${item.slug}`}>{item.requires_quote ? "View quote details" : "View service"}</ButtonLink>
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
        <h2 id="testimonials-title">Client testimonials</h2>
        <a className="text-link" href={FIVERR_URL} target="_blank" rel="noreferrer">Read the original reviews <Arrow /></a>
      </div>
      <div className="review-controls">
        <button aria-label="Previous review" onClick={()=>step(-1)}>←</button>
        <button aria-label="Next review" onClick={()=>step(1)}>→</button>
      </div>
      <div className="client-review-grid" ref={reviews}>
        {clientReviews.map((review) => (
          <article className="client-review" key={review.project}>
            <div className="client-review-media">
              {review.image ? <img src={review.image} alt="Basketball shot timer board render" loading="lazy" /> : (
                <span>Project image not shared publicly</span>
              )}
            </div>
            <div>
              <h3>{review.project}</h3>
              {review.quote ? <blockquote>“{review.quote}”</blockquote> : <p className="client-review-summary">Review summary</p>}
              <p>{review.context}</p>
              <p className="micro">Client in {review.country} · {review.rating}/5</p>
            </div>
          </article>
        ))}
      </div>
      <p className="micro">Selected excerpts and summaries from reviews of Shoaib’s freelance engineering work.</p>
    </section>
  );
}

export function Home() {
  return (
    <>
      <Seo
        title="Custom PCB design & electronics prototypes in Dubai"
        url="/"
        description="Make your next hardware decision with confidence. PCB design, engineering consultations and clear, scoped reviews from Capistor in Dubai."
        image="/redesign/race-timing-board-angle.webp"
      />
      <section className="hero hero-full-bleed">
        <img className="hero-backdrop" src="/redesign/race-timing-board-angle.webp" alt="" {...{fetchpriority:"high"}} />
        <div className="hero-copy">
          <h1>Custom PCB design <em>and electronics prototypes</em></h1>
          <p className="hero-description">Work directly with Shoaib in Dubai, from a first sketch to a working board.</p>
          <div className="actions"><ButtonLink to="/brief">Describe my project</ButtonLink><a className="text-link" href="#start-here">Compare services ↓</a></div>
          <details className="quick-finder"><summary>Help me choose a service</summary><ServiceFinder /></details>
        </div>
      </section>
      <section className="proof-band" aria-label="Engineer and client review">
        <Link to="/cv"><img src="/cv_assets/my_picture.png" alt="" width="60" height="60" /><span><strong>Shoaib Mustafa</strong><br/>Hardware engineer · Dubai</span></Link>
        <div><blockquote>“{clientReviews[0].quote}”</blockquote><a href="#testimonials">US client · 5/5 · See more reviews</a></div>
      </section>
      <section className="section" id="start-here">
        <div className="section-heading"><h2>Compare services</h2><Link className="text-link" to="/services">All engineering services →</Link></div>
        <ServiceComparison featured />
        <div className="prototype-band"><div><h3>Need a complete working prototype?</h3><p>Plan the electronics, firmware, enclosure and testing together.</p></div><ButtonLink to={"/services/"+prototypeSlug}>Explore prototype development</ButtonLink></div>
      </section>
      <section className="section project-story" aria-labelledby="project-story-title">
        <div className="section-heading"><h2 id="project-story-title">How a hardware project unfolds</h2></div>
        <ol className="project-story-grid">
          {projectStages.map((stage, index) => (
            <li key={stage.title}>
              <img src={`/redesign/workflow-${index + 1}.webp`} alt="" width={520} height={693} loading="lazy" />
              <h3>{stage.title}</h3>
              <p>{stage.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="guarantee-strip">
        <div>
          <p className="eyebrow">ENGINEERING INTEGRITY GUARANTEE</p>
          <h2>We take responsibility for the work.</h2>
        </div>
        <p>
          A verified engineering flaw introduced by Capistor is corrected,
          remade or replaced without charge. If it cannot be corrected, the
          affected design fee is refunded in full. Physical PCBs supplied by
          Capistor pass the quality-control steps recorded for the order before
          dispatch.
        </p>
        <Link className="text-link" to="/legal/refunds">Read the guarantee <Arrow /></Link>
      </section>
      <ClientTestimonials />
      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Ready to discuss your design?</h2><ButtonLink to="/brief">Describe my project</ButtonLink>
            <p>Our guides help you write a useful brief, prepare PCB files for review and know what to expect before fabrication.</p>
          </div>
          <Link className="text-link" to="/journal">Read the project guides <Arrow /></Link>
        </div>
      </section>
    </>
  );
}
export function Services() {
  return (
    <div className="page-wrap">
      <Seo title="PCB design & engineering services" url="/services" />
      <PageIntro
        label="ENGINEERING SERVICES"
        title="A useful next step. A defined scope."
      >
        <p>
          Start with a consultation, get your design reviewed, or commission a
          custom board. Every service has clear inclusions and limits.
        </p>
      </PageIntro>
      <ServiceComparison />
      <section className="two-col section">
        <div>
          <h2>Before the clock starts.</h2>
          <p>
            Delivery windows start after scope is agreed, required files are
            received, both parties sign, and payment is confirmed. Requested
            changes and missing information can affect the schedule; updates
            belong in your project record.
          </p>
        </div>
        <div>
          <h3>Have something different in mind?</h3>
          <p>
            CAD, enclosure work, firmware or a larger development project can be
            scoped separately. Explain the outcome you need and we’ll establish
            what fits.
          </p>
          <a className="text-link" href="mailto:inquiry@capistortechnologies.com">
            Discuss a custom project <Arrow />
          </a>
        </div>
      </section>
      <section className="faq">
        <h2>A few things to know.</h2>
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
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
export function Shop() {
  const { items } = useCatalog();
  const products = items.filter((i) => i.kind === "digital");
  return (
    <div className="page-wrap">
      <Seo
        title="Digital PCB designs, CAD files & 3D print files"
        url="/shop"
      />
      <PageIntro
        label="THE DIGITAL WORKBENCH"
        title="Digital design library"
      >
        <p>
          {products.some(i=>i.checkout_enabled) ? "Check the file list, version, compatibility and licence for each design." : "Browse project previews. These designs are not yet available for download."}
        </p>
      </PageIntro>
      {products.length ? (
        <div className="product-grid">
          {products.map((i) => (
            <Link
              to={`/shop/${i.slug}`}
              className="product-tile"
              key={i.id}
              onClick={() => void trackJourney("product_click", i.id, { source: "shop_grid" })}
            >
              {i.image_url ? (
                <img src={i.image_url} alt={i.title} loading="lazy" decoding="async" />
              ) : (
                <div className="file-cover" aria-hidden="true">
                  {i.category}
                  <span>↗</span>
                </div>
              )}
              <p className="eyebrow">
                {i.category} · V{i.version}
              </p>
              <h2>{i.title}</h2>
              <p>{i.summary}</p>
              <div className="product-price-row"><strong>{i.checkout_enabled ? money(i.price_minor, i.currency) : "Preview only"}</strong><span>View design</span></div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-shop">
          <div className="empty-glyph" aria-hidden="true">
            [ + ]
          </div>
          <p className="eyebrow">FIRST RELEASES IN PREPARATION</p>
          <h2>The workbench is taking shape.</h2>
          <p>
            No downloadable products are on sale yet. Looking for a particular
            PCB, design file or printable part? Tell me what would be useful.
          </p>
          <a
            className="button"
            href="mailto:inquiry@capistortechnologies.com?subject=Digital%20product%20request"
          >
            Suggest a useful design <Arrow />
          </a>
        </div>
      )}
    </div>
  );
}
const serviceExamples: Record<string, { image?: string; caption: string; outcome?: string }> = {
  "custom-pcb-design": {image:"/redesign/race-timing-board-angle.webp",caption:"Race timing PCB · design render",outcome:"Agree on the board requirements, layout files and manufacturing handoff before work begins."},
  [prototypeSlug]:{caption:"Restaurant call pager · exploded assembly render"},
  "hardware-idea-review": {
    image: "/cv_assets/incubator_PCB_Product_pcb_i_made_while_freelancing.png",
    caption: "Example project: incubator controller PCB.",
    outcome: "Leave with a written next-step plan covering feasibility, key risks and what to prototype first.",
  },
  "pcb-pre-order-review": {
    image: "/product_images/Heater_Controller/HEATER CONTROLLER REV_A_Checked_prototype_v1.0_front_copper_plane.png",
    caption: "Example project: heater controller layout and copper view.",
    outcome: "Get a prioritised list of findings you can act on before submitting your files to a fabricator.",
  },
  "pcb-manufacturing-handoff": { caption: "Example project: heater controller board render." },
  "prototype-enclosure-design": { caption: "Example project: exploded view of the restaurant pager enclosure." },
};

export function ItemPage() {
  const { slug } = useParams();
  const { items, available, business, loading } = useCatalog();
  const item = items.find((i) => i.slug === slug);
  useEffect(() => {
    if (item) void trackJourney("product_view", item.id, { kind: item.kind });
  }, [item]);
  if (!item)
    return (
      <div className="page-wrap">
        <PageIntro
          label="CATALOGUE"
          title={loading ? "Loading…" : "Item not found"}
        />
        <ButtonLink to="/services">See available services</ButtonLink>
      </div>
    );
  return (
    <div className="page-wrap">
      <Seo
        title={item.title}
        description={item.summary}
        image={item.image_url || serviceExamples[item.slug]?.image}
        url={`/${item.kind === "service" ? "services" : "shop"}/${item.slug}`}
      />
      <Link
        className="back-link"
        to={item.kind === "service" ? "/services" : "/shop"}
      >
        ← {item.kind === "service" ? "All services" : "Digital shop"}
      </Link>
      <div className="item-layout">
        <article>
          <p className="eyebrow">{item.category}</p>
          <h1>{item.title}</h1>
          <p className="large-copy">{item.summary}</p>
          {item.kind==="service" && available && business.legal_approved && (item.checkout_enabled || item.requires_quote) &&
            <div className="service-action"><strong>{item.slug===prototypeSlug?"Priced by proposal":(item.requires_quote?"From ":"")+money(item.price_minor,item.currency)}</strong>
              <ButtonLink to={"/checkout/"+item.slug}>{item.requires_quote?"Request a quote":"Continue to checkout"}</ButtonLink>
            </div>}
          {item.booking_required && <Availability />}
          {(item.image_url || serviceExamples[item.slug]) && (
            <figure className="service-example">
              <img className="item-image" src={item.image_url || serviceExamples[item.slug]?.image} alt={serviceExamples[item.slug]?.caption || item.title} />
              {serviceExamples[item.slug] && <figcaption>{serviceExamples[item.slug].caption}</figcaption>}
            </figure>
          )}
          {serviceExamples[item.slug]?.outcome && <p className="large-copy">{serviceExamples[item.slug].outcome}</p>}
          <div className="prose-text">{item.description}</div>
          <section>
            <h2>What’s included</h2>
            <ul className="deliverables-list">{item.scope.split(/\n|;/).map((entry) => entry.trim()).filter(Boolean).map((entry) => <li key={entry}><span aria-hidden="true">✓</span>{entry}</li>)}</ul>
          </section>
          <section>
            <h2>What’s outside the scope</h2>
            <p className="prose-text">{item.exclusions}</p>
          </section>
          {item.kind === "digital" ? (
            <section>
              <h2>Usage licence · version {item.version}</h2>
              <p>Use and modify the files for your own personal or internal company projects. Ownership stays with Capistor; resale and redistribution are not permitted.</p>
              <details><summary>Read the full product licence</summary><p className="prose-text">{item.license_text}</p></details>
            </section>
          ) : item.booking_required ? (
            <section>
              <h2>Book without back-and-forth</h2>
              <p>
                Create the order, pay securely, then choose an available call
                time in your workspace. Your workspace includes a joining link and a calendar download.
              </p>
            </section>
          ) : (
            <section>
              <h2>How your project starts</h2>
              <p>
                Share a non-confidential brief. We’ll review the fit and prepare
                your project-specific NDA and agreement. You can review and sign
                them in your workspace before paying. Confidential uploads open
                after both NDA signatures.
              </p>
            </section>
          )}
        </article>
        <aside className="order-card">
          <p className="eyebrow">
            {item.kind==="digital" && !item.checkout_enabled ? "DESIGN LIBRARY" : item.slug===prototypeSlug?"CUSTOM PROJECT":item.requires_quote
              ? "STARTING FROM"
              : available
                ? item.kind === "digital" ? "DIGITAL DOWNLOAD" : "YOUR SERVICE"
                : "GUIDE PRICE"}
          </p>
          <div className="big-price">
            {item.kind==="digital" && !item.checkout_enabled ? "Preview only" : item.slug===prototypeSlug?"By quote":money(item.price_minor, item.currency)}
          </div>
          <p className="price-note">
            {item.kind==="digital" && !item.checkout_enabled ? "No downloads or payments are available for this preview." : item.requires_quote ? "Final scope and price are agreed before payment." : item.tax_mode === "automatic"
              ? "Includes applicable tax, calculated at checkout."
              : item.tax_bps
                ? `Plus ${item.tax_bps / 100}% tax · total ${money(item.price_minor + Math.round((item.price_minor * item.tax_bps) / 10000), item.currency)}`
                : "The total shown is payable; no additional tax is added."}
          </p>
          <dl>
            <dt>Delivery</dt>
            <dd>
              {item.kind === "digital"
                ? "After confirmed payment"
                : item.requires_quote
                  ? "Agreed in your proposal"
                  : `${item.delivery_days} business days after kickoff`}
            </dd>
            <dt>{item.kind === "digital" ? "Release" : "Revisions"}</dt>
            <dd>
              {item.kind === "digital"
                ? `Version ${item.version}`
                : `${item.revision_limit} included round(s)`}
            </dd>
          </dl>
          <div className="order-trust">
            <strong>100% engineering-flaw guarantee</strong>
            <span>Secure payment verification</span>
            <span>Versioned files and order history</span>
            {item.kind === "digital" && <span>Files release only after confirmed payment</span>}
          </div>
          {available &&
          business.legal_approved &&
          (item.checkout_enabled || item.requires_quote) ? (
            <ButtonLink to={`/checkout/${item.slug}`}>{item.requires_quote ? "Request a quote" : "Continue to checkout"}</ButtonLink>
          ) : (
            <>
              <Notice>
                {item.kind === "digital" ? "This design is not released for sale yet. Contact us for release updates or a custom design with an agreed scope." : "Contact us to confirm price, scope and availability for this service."}
              </Notice>
              <a
                className="button full"
                href={`mailto:${business.contact_email}?subject=${encodeURIComponent(item.title)}`}
              >
                Request a proposal <Arrow />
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
              Prefer Fiverr? Discuss an order there <Arrow />
            </a>
          )}
          <p className="micro">
            Questions before committing?{" "}
            <a href={`mailto:${business.contact_email}`}>Contact Shoaib.</a>
          </p>
        </aside>
      </div>
    </div>
  );
}
export function CheckoutPage() {
  const { slug } = useParams();
  const { items, available, business, loading } = useCatalog();
  const item = items.find((entry) => entry.slug === slug);
  return <div className="page-wrap">
    <PageIntro label={item?.requires_quote ? "QUOTE REQUEST" : "CHECKOUT"} title={item?.requires_quote ? "Tell us about your project" : "Review your order"}><p>{item?.requires_quote?"Describe the work first. You won’t be charged for requesting a quote.":"Check the details and review the terms before payment."}</p></PageIntro>
    <ol className="checkout-steps" aria-label="Checkout progress">
      <li aria-current="step">{item?.requires_quote?"Project brief":"Your details"}</li>
      <li>{item?.kind === "digital" ? "Licence & policies" : "Agreements"}</li>
      <li>Payment</li><li>{item?.kind === "digital" ? "Downloads" : "Project or booking"}</li>
    </ol>
    {loading ? <p role="status">Loading your order…</p> : item && available && business.legal_approved && (item.checkout_enabled || item.requires_quote) ?
      <div className="checkout-layout">
        <section className="checkout-form-panel"><h2>{item.kind==="service"?"Your project":"Your contact details"}</h2><OrderForm key={item.slug} item={item} /></section>
        <aside className="order-card checkout-summary" aria-label="Order summary">
          {item.image_url && <img src={item.image_url} alt={item.title} />}
          <p className="eyebrow">{item.requires_quote?"QUOTE REQUEST":"ORDER SUMMARY"}</p><h2>{item.title}</h2>
          <div className="big-price">{item.kind==="digital" && !item.checkout_enabled ? "Preview only" : item.slug===prototypeSlug?"By quote":money(item.price_minor, item.currency)}</div>
          <p className="price-note">{item.slug===prototypeSlug ? "Scope, price and timing are agreed in your proposal." : item.requires_quote ? "Starting price. Your final quote is agreed before payment." : item.tax_mode === "automatic" ? "Includes applicable tax, calculated at checkout." : item.tax_bps ? `Plus ${item.tax_bps / 100}% tax.` : "No additional tax is added."}</p>
          <div className="order-trust"><span>{item.kind === "digital" ? "Files unlock after payment verification" : "Scope and terms reviewed before payment"}</span><span>Order history in your account</span></div>
          <Link className="text-link" to={`/${item.kind === "digital" ? "shop" : "services"}/${item.slug}`}>Review full details</Link>
        </aside>
      </div> : <Notice>This item is not available for checkout yet.</Notice>}
  </div>;
}
function OrderForm({ item }: { item: ShopItem }) {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  const started = useRef(false);
  useEffect(() => {
    if (!started.current && user) {
      started.current = true;
      void trackJourney("checkout_start", item.id, { kind: item.kind });
    }
  }, [item.id, item.kind, user]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const r = await api<{ id: string }>("create-order", {
        item_id: item.id,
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
      void trackJourney("checkout_details", item.id, { kind: item.kind, service:item.slug, action:"request_saved", order:r.id });
      clearBrief(item.slug);
      navigate(`/portal/orders/${r.id}?tab=${item.kind === "digital" || item.agreement_required === false ? "payment" : "agreements"}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <p>Checking your account…</p>;
  if (!user)
    return (
      <div className="stack-form">
      {item.kind==="service" && <BriefInput slug={item.slug} />}
      <p>Sign in to save this request to your private workspace and review the terms.</p>
      <ButtonLink
        to={`/login?next=${encodeURIComponent(`/checkout/${item.slug}`)}`}
      >
        Sign in to continue
      </ButtonLink></div>
    );
  return (
    <form onSubmit={submit} className="stack-form">
      {item.kind==="service" && <BriefInput slug={item.slug} />}
      <label>
        Your full name
        <input name="name" required maxLength={150} autoComplete="name" />
      </label>
      <label>
        Company (optional)
        <input name="company" maxLength={200} autoComplete="organization" />
      </label>
      <label>
        Billing address
        <textarea
          name="address"
          required
          maxLength={2000}
          autoComplete="street-address"
        />
      </label>
      <label>
        Active phone number
        <input
          type="tel"
          name="phone"
          required
          pattern="\+[1-9][0-9]{7,14}"
          placeholder="+971501234567"
          autoComplete="tel"
        />
        <span className="micro">
          Use international format. We use this for appointments, delivery and
          urgent order updates.
        </span>
      </label>
      {item.kind==="digital" && <label>Intended use<textarea name="brief" required maxLength={10000} /></label>}
      <label className="checkbox">
        <input type="checkbox" name="terms" required />
        <span>
          I accept the{" "}
          <Link to="/legal/terms" target="_blank">
            terms
          </Link>{" "}
          and{" "}
          <Link to="/legal/refunds" target="_blank">
            refund policy
          </Link>
          . I’ve read the{" "}
          <Link to="/legal/privacy" target="_blank">
            privacy policy
          </Link>
          .
        </span>
      </label>
      {item.kind === "digital" && (
        <label className="checkbox">
          <input name="license" type="checkbox" required />
          <span>I accept the product licence: personal or internal company use and modification only; no resale or redistribution.<details><summary>Full licence terms</summary><p className="prose-text">{item.license_text}</p></details></span>
        </label>
      )}
      <label className="checkbox">
        <input name="marketing_phone" type="checkbox" />
        <span>
          Optional: I agree to occasional Capistor offers by phone or message.
          I can withdraw this at any time. This is not required to order.
        </span>
      </label>
      {error && <Notice error>{error}</Notice>}
      <button disabled={busy} className="button full">
        {busy
          ? "Creating your workspace…"
          : item.kind === "digital"
            ? "Review order & pay"
            : item.booking_required
              ? "Continue to checkout"
              : "Create project request"}{" "}
        <Arrow />
      </button>
      <p className="micro">
        {item.kind === "digital"
          ? "You will see payment options before paying."
          : item.booking_required
            ? "After payment, choose an available call time in your workspace."
            : "No payment yet. Review your agreements first."}
      </p>
    </form>
  );
}
export function About() {
  const { business } = useCatalog();
  return (
    <div className="page-wrap">
      <Seo title="Meet Shoaib Mustafa & Capistor" url="/about" />
      <PageIntro
        label="THE ENGINEER BEHIND CAPISTOR"
        title="Real work starts with a real conversation."
      />
      <div className="about-layout">
        <img
          src={business.portrait_url || "/cv_assets/my_picture.png"}
          alt="Shoaib Mustafa"
        />
        <article>
          <h2>I’m Shoaib Mustafa.</h2>
          <p>
            I work on PCB design, embedded electronics and the practical
            decisions involved in developing a product. Capistor is my business,
            based in the United Arab Emirates.
          </p>
          <p>
            You can start with a specific technical question. I’ll help clarify
            the requirements, identify what needs investigating, and agree on a
            useful piece of work.
          </p>
          <div className="text-links">
            <Link to="/cv">
              Experience & background <Arrow />
            </Link>
            <a href={FIVERR_URL} target="_blank" rel="noreferrer">
              See my Fiverr profile & reviews <Arrow />
            </a>
          </div>
          <p className="micro">
            Fiverr reviews describe work completed through my Fiverr profile.
            Read the original reviews and project context on Fiverr.
          </p>
          <hr />
          <h3>Company details</h3>
          <dl className="details-list">
            <dt>Legal name</dt>
            <dd>{business.legal_name}</dd>
            <dt>Location</dt>
            <dd>{business.address}</dd>
            <dt>Email</dt>
            <dd>
              <a href={`mailto:${business.contact_email}`}>
                {business.contact_email}
              </a>
            </dd>
            {business.registration_number && (
              <>
                <dt>Registration</dt>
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
              Verify the business registration <Arrow />
            </a>
          )}
          {business.license_url && business.license_redacted_confirmed && (
            <a
              className="text-link"
              href={business.license_url}
              target="_blank"
              rel="noreferrer"
            >
              View the redacted business licence <Arrow />
            </a>
          )}
          <p>
            Request company documents before committing to a project. Sensitive
            personal information is withheld from public copies.
          </p>
        </article>
      </div>
      <section className="section two-col">
        <div>
          <h2>
            Choose a payment route
            <br />
            you’re comfortable with.
          </h2>
        </div>
        <div>
          <p>
            Eligible wallets and cards are processed on Stripe’s checkout. Bank
            transfer is available when enabled for your order. Prefer an
            established marketplace? Discuss a separately scoped order through
            Fiverr, where Fiverr’s terms and fees apply.
          </p>
          <p>
            Capistor does not hold escrow. Never pay twice for one order;
            confirm the payment route before sending funds.
          </p>
        </div>
      </section>
    </div>
  );
}
export function Legal() {
  const { kind } = useParams();
  const { business } = useCatalog();
  useEffect(() => {
    if (kind) void trackJourney("policy_view", undefined, { kind });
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
      <Seo title={title} url={`/legal/${kind}`} />
      <PageIntro label="CUSTOMER INFORMATION" title={title} />
      {kind==="privacy" && <p className="panel">The optional AI service selector sends your short idea to Cloudflare Workers AI only when you choose it. Leave out personal and confidential information. You can use the ordinary form instead. Brief drafts stay in this tab for up to an hour before submission.</p>}
      {business.legal_approved && value ? (
        <PolicyText value={value} />
      ) : (
        <Notice>
          These policies are being finalised. Online ordering stays closed until
          they are published. For a project proposal and applicable terms,
          contact{" "}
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
  return (
    <article className="policy-document">
      {value.split(/\n\n+/).map((block, index) => {
        const text = block.trim();
        if (!text) return null;
        if (index === 0) return <h2 key={index}>{text}</h2>;
        if (/^Effective date:/i.test(text))
          return <p className="policy-date" key={index}>{text}</p>;
        if (/^(\d+\.\s+)?[A-Z][A-Z0-9, &/’'-]+$/.test(text) && text.length < 120)
          return <h3 key={index}>{text}</h3>;
        const lines = text.split("\n");
        if (lines.every((line) => line.trim().startsWith("•")))
          return <ul key={index}>{lines.map((line) => <li key={line}>{line.replace(/^\s*•\s*/, "")}</li>)}</ul>;
        return <p key={index}>{text}</p>;
      })}
    </article>
  );
}
export function Work() {
  return (
    <div className="page-wrap">
      <Seo title="Selected PCB & electronics work" url="/work" />
      <PageIntro
        label="SELECTED WORK"
        title="From a design file to a physical board."
      >
        <p>
          A look at the electronics work shown in Capistor’s portfolio. Explore
          the engineering background or discuss the requirements for your own
          project.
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
            <img src={src} alt={title} loading="lazy" />
            <figcaption>
              <h2>{title}</h2>
              <p>{desc}</p>
            </figcaption>
          </figure>
        ))}
      </div>
      <section className="section two-col">
        <h2>
          Every project has
          <br />
          different constraints.
        </h2>
        <div>
          <p>
            Images show examples of past work; they do not imply that every
            design is certified or ready for your application. We’ll agree on
            the appropriate review and testing scope for your project.
          </p>
          <ButtonLink to="/services">Find the right service</ButtonLink>
        </div>
      </section>
    </div>
  );
}
