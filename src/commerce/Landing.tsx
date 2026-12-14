import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useLocale } from "../i18n/locale";
import { useCatalog } from "./context";
import { money } from "./types";
import { consultationSlug } from "./consultation";
import { prototypeSlug } from "./prototype";
import EventSupport from "./EventSupport";
import ServiceFinder from "./ServiceFinder";
import "./landing.css";

const lanes = [
  {
    id: "build",
    en: "Build a product",
    ar: "تطوير منتج",
    icon: "M3 7 12 2 21 7 12 12Z M3 7v10l9 5 9-5V7M12 12v10",
    items: [
      [
        prototypeSlug,
        "A working prototype",
        "نموذج أولي يعمل",
        "Electronics, firmware and enclosure tested together.",
        "إلكترونيات وبرمجيات مضمّنة وهيكل نختبرها معاً.",
      ],
      [
        "custom-pcb-design",
        "Custom PCB design",
        "تصميم لوحة إلكترونية",
        "Schematics, board layout and production files.",
        "مخططات الدائرة وتصميم اللوحة وملفات التصنيع.",
      ],
      [
        "prototype-enclosure-design",
        "An enclosure for my board",
        "هيكل للوحة الإلكترونية",
        "A housing designed around your board, controls and connectors.",
        "هيكل يناسب اللوحة وأزرار التحكم والموصلات.",
      ],
    ],
  },
  {
    id: "improve",
    en: "Improve a design",
    ar: "تحسين تصميم",
    icon: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6M6 10h2l2-3 2 6 1-3h1",
    items: [
      [
        "hourly-engineering",
        "Debug or revise a design",
        "إصلاح الأعطال أو تعديل التصميم",
        "Set a spending limit and follow the hours worked in your portal.",
        "حدّد سقف التكلفة وتابع ساعات العمل في بوابتك.",
      ],
      [
        "pcb-pre-order-review",
        "Check my PCB before fabrication",
        "مراجعة اللوحة قبل التصنيع",
        "Get a prioritised list of risks and fixes before ordering boards.",
        "قائمة بالمخاطر والإصلاحات مرتبة حسب الأولوية قبل طلب اللوحات.",
      ],
      [
        "pcb-manufacturing-handoff",
        "Prepare my production files",
        "تجهيز ملفات التصنيع",
        "Organise the board files, parts list and assembly data for a supplier.",
        "تنظيم ملفات اللوحة وقائمة القطع وبيانات التجميع للمورّد.",
      ],
    ],
  },
  {
    id: "event-support",
    en: "Support an event",
    ar: "دعم فعالية",
    icon: "M3 5h18v16H3ZM7 3v4M17 3v4M3 10h18M9 15l2 2 4-4",
    items: [],
  },
];
export default function Landing() {
  const { lang, t: tr } = useLocale();
  const ar = lang === "ar",
    t = (en: string, arabic: string) => (ar ? arabic : en);
  const { items, available } = useCatalog();
  const [tab, select] = useState(0);
  const active = lanes[tab];
  useEffect(() => {
    const sync = () => {
      const i = lanes.findIndex((l) => location.hash === "#" + l.id);
      if (i >= 0 || location.hash === "#start-here") {
        select(Math.max(i, 0));
        requestAnimationFrame(() =>
          document.getElementById("start-here")?.scrollIntoView(),
        );
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const offer = (slug: string) =>
    items.find((i) => i.slug === slug && i.published);
  function price(slug: string) {
    const i = offer(slug);
    if (!i || slug === prototypeSlug) return t("By quote", "حسب العرض");
    const prefix = !available
      ? t("Guide ", "تقريباً ")
      : i.requires_quote && slug !== "hourly-engineering"
        ? t("From ", "من ")
        : "";
    return (
      <>
        {prefix}
        <bdi>{money(i.price_minor, i.currency).replace(/\.00$/, "")}</bdi>
        {slug === "hourly-engineering" && t("/h", " للساعة")}
      </>
    );
  }
  const call = offer(consultationSlug);
  const review = offer("hardware-idea-review");
  const arrow = <span aria-hidden="true">{ar ? "←" : "→"}</span>;
  return (
    <>
      <section className="studio-hero">
        <div className="studio-photo">
          <img
            src="/redesign/race-timing-board-angle.webp"
            alt={t(
              "A race timing PCB designed by Capistor",
              "لوحة إلكترونية لتوقيت السباقات من تصميم كابيستور",
            )}
            {...{ fetchpriority: "high" }}
          />
          <Link to="/work/race-timing-pcb">
            {tr("Race timing electronics")} {arrow}
          </Link>
        </div>
        <div className="studio-intro">
          <h1>
            {t("Custom electronics,", "إلكترونيات مخصّصة")}{" "}
            <em>
              {t("from idea to prototype.", "من الفكرة إلى النموذج الأولي.")}
            </em>
          </h1>
          <p>
            {t(
              "Design a PCB, test a prototype or fix existing hardware with an engineer in Dubai.",
              "تعاون مباشرةً مع مهندس في دبي لتصميم لوحة إلكترونية أو اختبار نموذج أولي أو إصلاح جهازك الحالي.",
            )}
          </p>
          <div>
            <Link className="studio-primary" to="/brief">
              {t("Start a project", "ابدأ مشروعك")} {arrow}
            </Link>
            <a href="#start-here">
              {t("Explore services", "استكشف الخدمات")} ↓
            </a>
          </div>
          <a className="studio-event-link" href="#event-support">
            {t(
              "Planning an event in the UAE? Get on-site support",
              "تنظّم فعالية في الإمارات؟ اطلب دعماً في الموقع",
            )}{" "}
            {arrow}
          </a>
        </div>
      </section>
      <section className="studio-choices" id="start-here">
        <div className="studio-heading">
          <h2>{t("What do you need?", "ما الذي تحتاجه؟")}</h2>
          <Link to="/services">
            {t("Compare all services", "قارن كل الخدمات")} {arrow}
          </Link>
        </div>
        <div
          className="studio-tabs"
          role="group"
          aria-label={t("Choose a project goal", "اختر هدف المشروع")}
        >
          {lanes.map((l, i) => (
            <button
              type="button"
              key={l.id}
              aria-pressed={tab === i}
              aria-controls="studio-list"
              onClick={() => {
                select(i);
                history.replaceState(history.state, "", "#" + l.id);
              }}
            >
              <svg
                aria-hidden="true"
                width="26"
                height="26"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.6"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={l.icon} />
              </svg>
              {ar ? l.ar : l.en}
            </button>
          ))}
        </div>
        <div id="studio-list" aria-live="polite">
          {tab === 2 ? (
            <EventSupport />
          ) : (
            <div className="studio-list">
              {active.items.map(
                ([slug, en, arabic, desc, descAr]) =>
                  offer(slug) && (
                    <Link key={slug} to={"/services/" + slug}>
                      <div>
                        <h3>{t(en, arabic)}</h3>
                        <p>{t(desc, descAr)}</p>
                      </div>
                      <b>{price(slug)}</b>
                      {arrow}
                    </Link>
                  ),
              )}
              {!active.items.some(([slug]) => offer(slug)) && (
                <Link to="/brief">
                  {tr("Describe my project")} {arrow}
                </Link>
              )}
            </div>
          )}
        </div>
        <Link className="studio-print" to="/services/3d-printing">
          <svg
            width="34"
            height="34"
            viewBox="0 0 32 32"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
            fill="none"
            aria-hidden="true"
          >
            <path d="m2 10 14-7 14 7-14 7zM2 16l14 7 14-7M2 22l14 7 14-7" />
          </svg>
          <span>
            <strong>
              {t("3D printing in Dubai", "طباعة ثلاثية الأبعاد في دبي")}
            </strong>
            {t(
              "One part or a batch in gold PETG on the Prusa MK3S.",
              "قطعة أو دفعة كاملة بخيوط PETG الذهبية على طابعة Prusa MK3S.",
            )}
          </span>
          <b>
            {t("Calculate a price", "احسب السعر")} {arrow}
          </b>
        </Link>
        <details className="studio-finder">
          <summary>
            {t(
              "Not sure which service fits? Answer two questions",
              "محتار في اختيار الخدمة؟ أجب عن سؤالين",
            )}
          </summary>
          <ServiceFinder />
        </details>
      </section>
      {(call || review) && (
        <section className="studio-advice">
          <div className="studio-heading">
            <h2>{t("Talk through a decision", "ناقش قرارك مع مهندس")}</h2>
            <Link to="/cv">
              <img
                src="/cv_assets/my_picture.png"
                loading="lazy"
                width="42"
                height="42"
                alt=""
              />
              {t("Meet Shoaib Mustafa", "تعرّف على شعيب مصطفى")} {arrow}
            </Link>
          </div>
          <div className="time-options">
            {call && (
              <article>
                <div className="studio-rate">
                  <b>{t("60 minutes", "٦٠ دقيقة")}</b>
                  <strong>{price(call.slug)}</strong>
                </div>
                <h3>{t("A live engineering call", "استشارة هندسية مباشرة")}</h3>
                <p>
                  {t(
                    "Bring a specific question about a circuit, component or design choice. Pick a time and work through it together.",
                    "اطرح سؤالاً محدداً عن دائرة أو قطعة أو قرار تصميم. اختر موعداً وناقشه مباشرةً مع المهندس.",
                  )}
                </p>
                <Link to={"/services/" + call.slug + "#call-calendar"}>
                  {t("See available times", "شاهد المواعيد المتاحة")} {arrow}
                </Link>
              </article>
            )}
            {review && (
              <article>
                <div className="studio-rate">
                  <b>
                    {t(
                      "45 minutes + written review",
                      "٤٥ دقيقة ومراجعة مكتوبة",
                    )}
                  </b>
                  <strong>{price(review.slug)}</strong>
                </div>
                <h3>
                  {t("A plan for your hardware idea", "خطة لفكرتك الإلكترونية")}
                </h3>
                <p>
                  {t(
                    "Get a written assessment of feasibility, risks and next steps. Read it before your call so you can focus on the decisions ahead.",
                    "احصل على تقرير بالجدوى والمخاطر والخطوات التالية. اقرأه قبل المكالمة للتركيز على القرارات المهمة.",
                  )}
                </p>
                <Link to={"/services/" + review.slug + "#order-walkthrough"}>
                  {t("See how the review works", "كيف تتم المراجعة؟")} {arrow}
                </Link>
              </article>
            )}
          </div>
        </section>
      )}
      <section
        className="studio-steps"
        aria-label={t("How it works", "كيف نعمل")}
      >
        {[
          [
            "Share your goal",
            "حدّد هدفك",
            "Start with a short description. Keep sensitive files for the secure portal.",
            "ابدأ بوصف موجز واحتفظ بالملفات الحساسة للبوابة الآمنة.",
          ],
          [
            "Agree on the work",
            "اتفق على العمل",
            "Check the scope, price and schedule before you approve the order.",
            "راجع النطاق والسعر والجدول قبل اعتماد الطلب.",
          ],
          [
            "Follow the project",
            "تابع المشروع",
            "Review milestones, ask questions and find your deliverables in one place.",
            "تابع المراحل واطرح أسئلتك واستلم الملفات في مكان واحد.",
          ],
        ].map(([en, arabic, detail, detailAr]) => (
          <div key={en}>
            <h3>{t(en, arabic)}</h3>
            <p>{t(detail, detailAr)}</p>
          </div>
        ))}
      </section>
      <section className="studio-proof">
        <div className="studio-heading">
          <h2>{t("Inside our designs", "من داخل تصاميمنا")}</h2>
          <Link to="/work">
            {t("See all work", "جميع الأعمال")} {arrow}
          </Link>
        </div>
        <div className="studio-projects">
          <Link to="/work/smart-cube-ble">
            <div>
              <img
                loading="lazy"
                src="/cv_assets/smart-cube-portfolio.webp"
                alt={tr("A 17 mm Bluetooth assembly")}
              />
            </div>
            <h3>
              {t("Bluetooth in just 17 mm", "بلوتوث في مساحة ١٧ مم فقط")}{" "}
              {arrow}
            </h3>
            <p>
              {t(
                "How several boards fit inside one small connected product.",
                "كيف جمعنا عدة لوحات داخل منتج ذكي صغير.",
              )}
            </p>
          </Link>
          <Link to="/work/race-timing-pcb">
            <div>
              <img
                loading="lazy"
                src="/redesign/race-timing-board-angle.webp"
                alt={tr("Race timing electronics")}
              />
            </div>
            <h3>
              {t(
                "Two radios, one timing board",
                "نظاما اتصال في لوحة توقيت واحدة",
              )}{" "}
              {arrow}
            </h3>
            <p>
              {t(
                "Fitting radio, display and power circuits into a race timer.",
                "دمج دوائر الاتصال والشاشة والطاقة داخل مؤقت للسباقات.",
              )}
            </p>
          </Link>
        </div>
      </section>
      <section
        className="studio-teams"
        id="teams"
        aria-labelledby="teams-title"
      >
        <h2 id="teams-title">
          {t("Teams we’ve worked with", "فرق عملنا معها")}
        </h2>
        <div className="studio-names" lang="en" dir="ltr">
          <b>ELUDICE</b>
          <span>Jaeger-LeCoultre</span>
        </div>
        <p>
          {t("Venues we’ve worked at", "أماكن عملنا فيها")}
          <span aria-hidden="true"> · </span>
          <strong>{t("Dubai Mall", "دبي مول")}</strong>
        </p>
      </section>
    </>
  );
}
