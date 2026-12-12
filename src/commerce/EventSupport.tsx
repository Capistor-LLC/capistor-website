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
            "Engineering support for events",
            "الدعم الهندسي للفعاليات",
          )}
        </h2>
        <p>
          {t(
            "Bring an electronics engineer and tools to your next exhibition, pop-up or live event in the UAE. Tell us your venue, dates and opening hours so we can confirm availability.",
            "نوفّر مهندس إلكترونيات مع أدواته لمعرضك أو فعاليتك في الإمارات. أرسل لنا الموقع والتواريخ وساعات العمل لنتحقق من التوافر.",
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
        <p className="event-kicker">{t("Before opening", "قبل الافتتاح")}</p>
        <h3>{t("Installation and testing", "التركيب والاختبار")}</h3>
        <p>{t("We check connections, test equipment and run through the visitor experience with your team.", "نفحص التوصيلات ونختبر المعدات ونجرّب مسار الزائر مع فريقك.")}</p>
        <p className="event-kicker">{t("During the event", "أثناء الفعالية")}</p>
        <h3>{t("On-site technical support", "دعم تقني في الموقع")}</h3>
        <p>{t("Arrange standby cover or a call-out for troubleshooting and repairs.", "احجز مهندساً على أهبة الاستعداد أو اطلب زيارة لتشخيص الأعطال وإصلاحها.")}</p>
      </aside>
    </section>
  );
}
