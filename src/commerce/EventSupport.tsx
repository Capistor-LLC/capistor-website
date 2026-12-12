import { useLocale } from "../i18n/locale";
import "./event-support.css";

export default function EventSupport() {
  const ar = useLocale().lang === "ar";
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const subject = t(
    "Event technical support in Dubai",
    "دعم تقني لفعالية في دبي",
  );
  const body = t(
    "Venue and dates\n\nOpening hours\n\nWhat visitors will interact with\n\nHelp needed",
    "الموقع والتواريخ\n\nساعات العمل\n\nالتجربة التفاعلية للزوار\n\nالدعم المطلوب",
  );
  return (
    <section className="event-support" id="event-support">
      <div>
        <p className="event-kicker">
          {t("Dubai · Live events", "دبي · الفعاليات")}
        </p>
        <h2>
          {t(
            "Engineering support for interactive events",
            "دعم هندسي للفعاليات التفاعلية",
          )}
        </h2>
        <p>
          {t(
            "Building a game box or setting up a pop-up? We design custom PCBs, test the installation and bring tools and an engineer on site. Book standby cover for opening hours or ask about a short-notice visit.",
            "هل تجهّز صندوق ألغاز أو فعالية مؤقتة؟ نصمّم لوحات إلكترونية مخصّصة ونختبر التجهيزات ونوفّر مهندساً مع أدواته في الموقع. احجز دعماً خلال ساعات الفعالية أو استفسر عن زيارة عاجلة.",
          )}
        </p>
        <a
          className="button"
          href={
            "mailto:inquiry@capistortechnologies.com?subject=" +
            encodeURIComponent(subject) +
            "&body=" +
            encodeURIComponent(body)
          }
        >
          {t("Check event availability", "استفسر عن التوافر")}
        </a>
      </div>
      <aside>
        <svg viewBox="0 0 440 134" aria-hidden="true">
          <defs>
            <linearGradient id="brass">
              <stop stopColor="#f8e6b9" />
              <stop offset=".5" stopColor="#9c7444" />
              <stop offset="1" stopColor="#f8e3a9" />
            </linearGradient>
            <linearGradient id="dial" x2="1" y2="1">
              <stop stopColor="#34556b" />
              <stop offset=".55" stopColor="#142838" />
              <stop offset="1" stopColor="#081523" />
            </linearGradient>
          </defs>
          <rect
            x="5"
            y="7"
            width="430"
            height="120"
            rx="15"
            fill="#081725"
            stroke="#496070"
          />
          <rect
            x="12"
            y="14"
            width="416"
            height="106"
            rx="10"
            fill="url(#dial)"
            stroke="#284355"
          />
          {[70, 170, 270, 370].map((x, i) => (
            <g key={x} transform={"translate(" + x + " 67)"}>
              <circle r="43" fill="#071727" stroke="#617283" />
              <circle r="37" fill="url(#brass)" />
              <circle r="33" fill="url(#dial)" />
              {Array.from({ length: 36 }, (_, j) => (
                <path
                  key={j}
                  transform={"rotate(" + j * 10 + ")"}
                  d={j % 3 ? "M0 -29v2" : "M0 -29v5"}
                  stroke="#efddb4"
                  strokeWidth={j % 3 ? 1 : 2}
                />
              ))}
              <g transform={"rotate(" + [45, 250, 130, 330][i] + ")"}>
                <circle r="18" fill="url(#brass)" />
                <circle r="14" fill="url(#dial)" />
                <path
                  d="M0 -5V-21"
                  stroke="#9df7da"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </g>
            </g>
          ))}
        </svg>
        <p className="event-kicker">
          {t("In the field · Dubai Mall", "من أعمالنا · دبي مول")}
        </p>
        <h3 dir="ltr">ELUDICE × Jaeger-LeCoultre</h3>
        <p>
          {t(
            "ELUDICE hired Capistor to support an interactive Jaeger-LeCoultre exhibit. We coordinated access with the venue, diagnosed faults and sourced replacement parts with the French team. On a repeat call-out we were on site within an hour.",
            "كلّفتنا ELUDICE بدعم تجربة تفاعلية لعلامة Jaeger-LeCoultre. نسّقنا الدخول مع إدارة الموقع، وشخّصنا الأعطال ووفّرنا قطع الغيار بالتعاون مع الفريق الفرنسي. وفي إحدى زيارات المتابعة وصلنا خلال ساعة من طلب الدعم.",
          )}
        </p>
      </aside>
    </section>
  );
}
