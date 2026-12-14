import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/useAuth";
import { supabase } from "../lib/supabase";
import { useLocale } from "../i18n/locale";
import Seo from "../components/ui/Seo";
import { api } from "./api";
import { money } from "./types";
import {
  printer,
  goldPackAED,
  estimate,
  limits,
  maxTriangles,
  durationText,
  dubaiTime,
  type PrintQuote,
  type Spec,
  type Selection,
} from "./printModel";
import "./printing.css";
const Viewer = lazy(() => import("./PrintView"));
type Part = Spec & { name: string; bytes: Uint8Array; points: Float32Array };
const aed = (v: number) => money(v, "AED");
export default function PrintPage() {
  const ar = useLocale().lang === "ar",
    t = (a: string, b: string) => (ar ? b : a);
  const { user } = useAuth(),
    navigate = useNavigate();
  const [parts, setParts] = useState<Part[]>([]),
    [index, pick] = useState(0);
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [refresh, reload] = useState(0);
  const [result, set] = useState<{
    quote: PrintQuote;
    enabled: boolean;
    source: Part[];
  }>();
  const [problem, warn] = useState(""),
    key = useRef("");
  const q = result?.source === parts ? result.quote : undefined;
  const p = parts[index];
  function adjust(patch: Partial<Selection>) {
    setParts(parts.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    fail("");
  }
  function reason(e: unknown) {
    switch ((e as Error).message) {
      case "shift":
        return t(
          "One copy takes more than a nine-hour shift. Choose a coarser layer or split the model.",
          "تتجاوز طباعة قطعة واحدة تسع ساعات. زد ارتفاع الطبقة أو قسّم النموذج.",
        );
      case "material":
        return t(
          "Only gold PETG is available.",
          "يتوفر حالياً PETG باللون الذهبي فقط.",
        );
      case "size":
        return t(
          "Check units and orientation. The maximum size is 250 × 210 × 210 mm (X, Y, Z). Each dimension must be at least 0.4 mm and volume at least 5 mm³.",
          "تحقق من الوحدات والاتجاه. الحد الأقصى ٢٥٠ × ٢١٠ × ٢١٠ مم على المحاور X وY وZ بالترتيب. الحد الأدنى لكل بُعد ٠٫٤ مم وللحجم ٥ مم³.",
        );
      case "count":
        return t(
          "Up to eight files and 50 copies in one order.",
          "الحد ثمانية ملفات و٥٠ قطعة لكل طلب.",
        );
      case "large":
        return t(
          "Use smaller files or simplify the mesh.",
          "استخدم ملفات أصغر أو بسّط النموذج.",
        );
      default:
        return t(
          "Use one watertight solid per file. Repair open or overlapping faces and export a simpler STL in millimetres.",
          "استخدم مجسماً واحداً مغلقاً لكل ملف. أصلح السطوح المفتوحة وصدّر ملف STL مبسّطاً بالملليمتر.",
        );
    }
  }
  async function load(files: File[]) {
    if (busy || !files.length) return;
    fail("");
    wait(true);
    let current = "";
    try {
      if (files.length + parts.length > limits.parts) throw Error("count");
      const next = parts.slice();
      const { importPart } = await import("./printImport");
      for (const file of files) {
        current = file.name;
        const data = await importPart(file);
        next.push({
          ...data,
          name: file.name,
          material: "PETG",
          colours: ["Gold"],
          layer: 0.2,
          infill: 15,
          qty: 1,
        });
        if (next.reduce((n, m) => n + m.points.length / 9, 0) > maxTriangles)
          throw Error("large");
      }
      setParts(next);
      pick(parts.length);
    } catch (e) {
      fail((current ? current + " · " : "") + reason(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    key.current = crypto.randomUUID();
    set(undefined);
    warn("");
    if (!parts.length) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        if (parts.reduce((n, v) => n + v.qty, 0) > limits.copies)
          throw Error("count");
        for (const part of parts) estimate(part);
      } catch (e) {
        warn(reason(e));
        return;
      }
      try {
        const data = await api<{ quote: PrintQuote; enabled: boolean }>(
          "print-estimate",
          parts.map(({ material, shape, layer, infill, colours, qty }) => ({
            material,
            shape,
            layer,
            infill,
            colours,
            qty,
          })),
        );
        if (active) set({ ...data, source: parts });
      } catch {
        if (active)
          warn(
            ar
              ? "تعذر التحقق من الجدول. أعد المحاولة."
              : "Could not check the print queue. Try again.",
          );
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // Errors are localized when inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, ar, refresh]);
  async function order(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!q || busy || !user) return;
    fail("");
    wait(true);
    try {
      const form = new FormData(e.currentTarget);
      const { data } = await supabase.auth.getSession();
      if (!data.session || data.session.user.id !== user.id)
        throw Error(t("Sign in again.", "سجّل الدخول من جديد."));
      const header = new TextEncoder().encode(
        JSON.stringify({
          parts: parts.map(
            ({ qty, layer, material, infill, colours, bytes }) => ({
              qty,
              layer,
              material,
              infill,
              colours,
              length: bytes.length,
            }),
          ),
          expected: q.total,
          readyDay: new Date(q.ready + 14400000).toISOString().slice(0, 10),
          key: key.current,
          customer: {
            ...Object.fromEntries(form),
            accept_terms: form.has("accept_terms"),
          },
        }),
      );
      const size = new DataView(new ArrayBuffer(4));
      size.setUint32(0, header.length, true);
      const res = await fetch("/api/commerce?action=print-order", {
        method: "POST",
        headers: { Authorization: "Bearer " + data.session.access_token },
        body: new Blob(
          [size, header, ...parts.map((m) => m.bytes.buffer as ArrayBuffer)],
          { type: "application/octet-stream" },
        ),
      });
      const body = await res.json();
      if (!res.ok) throw Error(body.error);
      navigate("/portal/orders/" + body.id + "?tab=payment");
    } catch (e) {
      fail((e as Error).message);
      wait(false);
    }
  }
  return (
    <div className="page-wrap fab">
      <Seo
        title={t(
          "3D printing in Dubai · Gold PETG on Prusa MK3S",
          "طباعة ثلاثية الأبعاد في دبي · PETG ذهبي على Prusa MK3S",
        )}
        url="/services/3d-printing"
      />
      <header className="fab-intro">
        <div>
          <p dir="ltr">
            {printer} &nbsp; / &nbsp; {t("Gold PETG", "PETG ذهبي")}
          </p>
          <h1>{t("Print a part or a batch.", "اطبع قطعة أو مجموعة.")}</h1>
          <p>
            {t(
              "Upload your model, choose the layer height and infill, then see your price and estimated pickup time in Dubai.",
              "ارفع النموذج واختر ارتفاع الطبقة ونسبة الحشو لمعرفة السعر وموعد الاستلام المتوقع في دبي.",
            )}
          </p>
        </div>
        <svg viewBox="0 0 240 180" aria-hidden="true">
          {Array.from({ length: 19 }, (_, i) => (
            <path
              key={i}
              d="M16 61 124 12 224 59 115 111Z M73 60 116 80 165 58 123 39Z"
              fillRule="evenodd"
              transform={"translate(0 " + (62 - i * 3.1) + ")"}
              stroke="#0a2435"
              strokeWidth="1.5"
              fill={
                i === 18
                  ? "#ffe5a0"
                  : i > 13
                    ? "#e9bb52"
                    : i > 7
                      ? "#d49a38"
                      : "#b77d26"
              }
            />
          ))}
        </svg>
      </header>
      <div className="fab-grid">
        <div>
          <fieldset disabled={busy}>
            <label
              className="fab-drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void load(Array.from(e.dataTransfer.files));
              }}
            >
              <input
                type="file"
                accept=".stl,.step,.stp,.iges,.igs,.brep,.obj,.ply,.3mf"
                multiple
                onChange={(e) => {
                  void load(Array.from(e.target.files || []));
                  e.target.value = "";
                }}
              />
              <strong>
                {busy
                  ? t("Processing…", "جارٍ التحليل…")
                  : t(
                      "+ Choose files or drop them here",
                      "+ اختر ملفات أو اسحبها هنا",
                    )}
              </strong>
              <span dir="ltr">
                STL · STEP / STP · IGES / IGS · BREP · OBJ · PLY · 3MF
              </span>
              <small>
                {t(
                  "One solid per file · 12 MB each · 8 files · 100,000 triangles total",
                  "مجسم واحد لكل ملف · ١٢ م.ب لكل ملف · ٨ ملفات · ١٠٠ ألف مثلث إجمالاً",
                )}
              </small>
            </label>
            {p && (
              <>
                <div className="fab-parts">
                  {parts.map((part, i) => (
                    <button
                      type="button"
                      key={i}
                      aria-pressed={i === index}
                      onClick={() => pick(i)}
                    >
                      <bdi>{part.name}</bdi> × {part.qty}
                    </button>
                  ))}
                </div>
                <div className="fab-preview">
                  <Suspense fallback={null}>
                    <Viewer points={p.points} colours={p.colours} ar={ar} />
                  </Suspense>
                  <span>
                    {t(
                      "Drag to inspect · Scroll to zoom",
                      "اسحب للتدوير ومرّر للتكبير",
                    )}
                  </span>
                </div>
                <div className="fab-row">
                  <strong dir="ltr">
                    {p.shape.mm.map((d) => +d.toFixed(2)).join(" × ")} mm
                  </strong>
                  <button
                    type="button"
                    onClick={() => {
                      pick(0);
                      setParts(parts.filter((_, i) => i !== index));
                      fail("");
                    }}
                  >
                    {t("Remove", "إزالة")}
                  </button>
                </div>
                <div className="fab-fields">
                  <label>
                    {t("Copies", "الكمية")}
                    <select
                      value={p.qty}
                      onChange={(e) => adjust({ qty: +e.target.value })}
                    >
                      {Array.from({ length: 50 }, (_, i) => (
                        <option key={i}>{i + 1}</option>
                      ))}
                    </select>
                  </label>
                  <div className="fab-material">
                    {t("Material", "المادة")}
                    <strong>{t("Gold PETG", "PETG ذهبي")}</strong>
                  </div>
                  <label>
                    {t("Layer height", "ارتفاع الطبقة")}
                    <select
                      value={p.layer}
                      onChange={(e) => adjust({ layer: +e.target.value })}
                    >
                      {[0.12, 0.2, 0.28].map((v, i) => (
                        <option value={v} key={v}>
                          {t(
                            ["Fine", "Standard", "Draft"][i],
                            ["دقيق", "قياسي", "سريع"][i],
                          )}{" "}
                          · {v} mm
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Infill", "الحشو الداخلي")}
                    <select
                      value={p.infill}
                      onChange={(e) => adjust({ infill: +e.target.value })}
                    >
                      {[15, 25, 50, 100].map((v) => (
                        <option value={v} key={v}>
                          {v}%
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p>
                  {t(
                    "All parts print in gold PETG. The preview approximates the colour. Colours in the file are ignored.",
                    "نطبع كل القطع بخيوط PETG الذهبية. اللون المعروض تقريبي ولا نستخدم ألوان الملف.",
                  )}
                </p>
              </>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
          <details open={!p}>
            <summary>{t("Preparing your files", "تجهيز الملفات")}</summary>
            <p>
              {t(
                "Export a closed solid in millimetres, with the base facing down on Z. The MK3S fits up to 250 × 210 × 210 mm (X × Y × Z). Use a single object without transforms for 3MF. Each copy must fit one 9-hour shift.",
                "صدّر مجسماً مغلقاً بالملليمتر وقاعدته للأسفل على محور Z. الحد الأقصى ٢٥٠ × ٢١٠ × ٢١٠ مم على المحاور X وY وZ بالترتيب. استخدم عنصراً واحداً دون تحويلات في 3MF. يجب أن تناسب كل قطعة وردية من ٩ ساعات.",
              )}
            </p>
            <p>
              {t(
                "Only dimensions and geometry statistics are sent for an estimate. Your order uploads the converted STL privately, without source CAD, textures or printer commands.",
                "للتقدير نرسل الأبعاد والإحصاءات الهندسية فقط. عند الطلب نرفع ملف STL المحوّل بشكل خاص دون ملفات التصميم الأصلية أو الصور أو تعليمات الطابعة.",
              )}
            </p>
          </details>
        </div>
        <aside>
          <h2>{t("Your print quote", "عرض سعر الطباعة")}</h2>
          <div aria-live="polite">
            {problem ? (
              <p role="alert">{problem}</p>
            ) : !p ? (
              <p>
                {t(
                  "Add a file to calculate print time, material and pickup.",
                  "أضف ملفاً لحساب الوقت والمواد وموعد الاستلام.",
                )}
              </p>
            ) : !q ? (
              <p>{t("Checking available time…", "جارٍ التحقق من المواعيد…")}</p>
            ) : (
              <>
                {q.lines.map((l, i) => (
                  <div className="fab-row" key={i}>
                    <span>
                      <bdi>{parts[i].name}</bdi> × {l.qty}
                    </span>
                    <strong>
                      {durationText(l.minutes * l.qty, ar)} · {l.grams * l.qty}{" "}
                      g
                    </strong>
                  </div>
                ))}
                <div className="fab-row">
                  <span>{t("Setup", "التجهيز")}</span>
                  <b>{aed(q.setup)}</b>
                </div>
                <div className="fab-row">
                  <span>
                    {t("Printing", "الطباعة")} · {durationText(q.minutes, ar)}
                  </span>
                  <b>{aed(q.printing)}</b>
                </div>
                {q.supplies.map((r) => (
                  <div key={r.key} className="fab-row">
                    <span>
                      <bdi>{t("Gold PETG", "PETG ذهبي")}</bdi> · ~{r.grams} g
                      <br />
                      {r.packs > 0 && <>{r.packs} × 1 kg </>}
                      {r.stock > 0 && (
                        <>
                          {t("from stock", "من المخزون")} {r.stock} g
                        </>
                      )}
                    </span>
                    <b>{aed(r.cost)}</b>
                  </div>
                ))}
                <div className="fab-total">
                  {t("Total", "الإجمالي")} <b>{aed(q.total)}</b>
                </div>
                <div className="fab-date">
                  {t("Estimated Dubai pickup", "الاستلام المتوقع في دبي")}
                  <strong>{dubaiTime(q.ready, ar)}</strong>
                  <p>
                    {t(
                      "Pickup location shared in your order messages.",
                      "نعرض موقع الاستلام في رسائل طلبك.",
                    )}
                  </p>
                  {q.needsRoll &&
                    t(
                      "Pickup assumes the new roll is available for the first open print slot.",
                      "يفترض الموعد توفر البكرة الجديدة عند بدء أول فترة طباعة متاحة.",
                    )}
                </div>
              </>
            )}
          </div>
          {p && (
            <button
              className="text-link"
              disabled={busy}
              onClick={() => reload((v) => v + 1)}
            >
              {t("Refresh estimate", "تحديث التقدير")}
            </button>
          )}
          <p>
            {t(
              `AED 30 setup + AED 15 per estimated print hour. Gold PETG costs AED ${goldPackAED} per 1 kg roll. Parts in the same order share rolls. We use any available stock that saves you a full roll and charge it by weight.`,
              `٣٠ درهماً للتجهيز و١٥ درهماً لكل ساعة طباعة مقدّرة. سعر بكرة PETG الذهبية بوزن كيلوغرام واحد ${goldPackAED} درهماً. تتشارك القطع في الطلب نفسه البكرات. إذا وفّر المخزون شراء بكرة كاملة فنحسب الكمية المستخدمة منه بالوزن.`,
            )}
          </p>
          <p>
            {t(
              "Pickup only · Mon–Sat, 09:00–18:00 Dubai time. The price is fixed at checkout. Time and weight are estimates, subject to material availability and printability.",
              "الاستلام فقط من الاثنين إلى السبت، ٩ صباحاً حتى ٦ مساءً بتوقيت دبي. السعر ثابت عند الدفع. الوقت والوزن تقديريان بحسب توفر المواد وقابلية الطباعة.",
            )}
          </p>
          {q &&
            (!result?.enabled ? (
              <p>
                {t("Orders are temporarily paused.", "الطلبات متوقفة مؤقتاً.")}
              </p>
            ) : !user ? (
              <>
                <Link
                  className="button full"
                  to="/login"
                  target="_blank"
                  rel="noopener"
                >
                  {t("Sign in to order", "سجّل الدخول للطلب")}
                </Link>
                <p>
                  {t(
                    "Sign in in the new tab, then return here to keep your models.",
                    "سجّل الدخول في التبويب الجديد ثم ارجع هنا للاحتفاظ بنماذجك.",
                  )}
                </p>
              </>
            ) : (
              <form onSubmit={order}>
                <label>
                  {t("Full name", "الاسم الكامل")}
                  <input
                    required
                    name="client_name"
                    autoComplete="name"
                    maxLength={150}
                  />
                </label>
                <label>
                  {t("Company (optional)", "الشركة (اختياري)")}
                  <input name="company" maxLength={200} />
                </label>
                <label>
                  {t("Phone with country code", "الهاتف مع رمز الدولة")}
                  <input
                    name="phone_e164"
                    required
                    autoComplete="tel"
                    placeholder="+971501234567"
                    dir="ltr"
                    pattern="[+][1-9][0-9]{7,14}"
                  />
                </label>
                <label>
                  {t("Billing address", "عنوان الفاتورة")}
                  <input
                    required
                    name="billing_address"
                    autoComplete="street-address"
                    maxLength={300}
                  />
                </label>
                <label className="fab-check">
                  <input required type="checkbox" name="accept_terms" />{" "}
                  {t(
                    "I can authorise printing of these models, confirm the sizes and gold PETG finish, and accept the",
                    "أملك صلاحية طباعة هذه النماذج وأؤكد المقاسات واختيار PETG الذهبي وأوافق على",
                  )}{" "}
                  <Link target="_blank" to="/legal/terms">
                    {t("terms", "الشروط")}
                  </Link>
                  ,{" "}
                  <Link target="_blank" to="/legal/privacy">
                    {t("privacy policy", "الخصوصية")}
                  </Link>{" "}
                  {t("and", "و")}{" "}
                  <Link target="_blank" to="/legal/refunds">
                    {t("refund policy", "سياسة الاسترداد")}
                  </Link>
                  .
                </label>
                <button className="button full" disabled={busy}>
                  {busy
                    ? t("Saving…", "جارٍ الحفظ…")
                    : t("Review order & pay", "مراجعة الطلب والدفع")}
                </button>
                <small>
                  {t(
                    "Start Stripe checkout within 29 minutes. Your slot is confirmed after payment.",
                    "ابدأ الدفع عبر Stripe خلال ٢٩ دقيقة. يتم تأكيد الحجز بعد الدفع.",
                  )}
                </small>
                {error && <p role="alert">{error}</p>}
              </form>
            ))}
        </aside>
      </div>
    </div>
  );
}
