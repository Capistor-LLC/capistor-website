import { serviceVisual } from "./serviceVisuals";
import {useCopy} from "../i18n/locale";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCatalog } from "./context";
import { Arrow } from "./Shell";
import { money } from "./types";

const paths = {
  existing: {
    label: "I have a design or product",
    question: "What would help you move forward?",
    options: [
      ["Debug or revise my board", "hourly-engineering"],
      ["Check my PCB before fabrication", "pcb-pre-order-review"],
      ["Prepare files for manufacturing", "pcb-manufacturing-handoff"],
      ["Design an enclosure for my board", "prototype-enclosure-design"],
    ],
  },
  new: {
    label: "I’m starting from scratch",
    question: "How far along is your idea?",
    options: [
      ["I need help deciding what to build", "hardware-idea-review"],
      ["I have requirements and need a PCB", "custom-pcb-design"],
      ["I need a working prototype", "electronics-prototype-development"],
    ],
  },
};

export default function ServiceFinder() {
  const tr=useCopy();
  const { items } = useCatalog();
  const [path, setPath] = useState<keyof typeof paths | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const item = items.find((entry) => entry.slug === slug);
  const example = item ? serviceVisual(item) : undefined;
  function move(nextPath: typeof path, nextSlug: typeof slug = null) {
    setPath(nextPath);
    setSlug(nextSlug);
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  }

  return (
    <section className="service-finder" aria-labelledby="finder-title">
      <h2 id="finder-title" tabIndex={-1} ref={title}>
        {slug ? tr(item?.title ?? "Explore your options") : path ? tr(paths[path].question) : tr("How can we help?")}
      </h2>
      {slug ? (
        <>
          {item && <p>{tr(item.summary)} {item.requires_quote ? tr("Final price agreed in your quote.") : money(item.price_minor, item.currency)}</p>}
          {example && <Link className="finder-example" to="/work">
            <img src={example.thumbnail} alt="" width={64} height={48} />
            <span>{tr("Related work")}<br /><strong>{tr(example.caption)}</strong></span>
          </Link>}
          <Link className="button" to={item ? `/services/${item.slug}` : "/services"}>
            {item?.requires_quote ? tr("View service and request a quote") : item ? tr("View service and order") : tr("Browse services")} <Arrow />
          </Link>
        </>
      ) : (
        <div className="finder-options">
          {path ? paths[path].options.map(([label, choice]) => (
            <button key={choice} type="button" onClick={() => move(path, choice)}>{tr(label)} <Arrow /></button>
          )) : (Object.keys(paths) as (keyof typeof paths)[]).map((key) => (
            <button key={key} type="button" onClick={() => move(key)}>{tr(paths[key].label)} <Arrow /></button>
          ))}
        </div>
      )}
      <div className="finder-navigation">
        {path && <button type="button" onClick={() => move(slug ? path : null)}>{tr("Back")}</button>}
        {slug && <button type="button" onClick={() => move(null)}>{tr("Start over")}</button>}
        <Link to="/services/3d-printing">{tr("3D printing")}</Link>
        <a href="#event-support">{tr("On-site event support")}</a>
        <Link to="/services">{tr("Compare all services →")}</Link>
      </div>
    </section>
  );
}
