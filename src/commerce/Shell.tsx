import {useCopy} from "../i18n/locale";
import LanguageSwitch from "../i18n/Switch";
import { useEffect, useState, ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useCatalog } from "./context";
import "./commerce.css";
import "./launch.css";
import "./studio.css";
import Analytics from "./Analytics";
export function Arrow() {
  return null;
}
export default function Shell({ children }: { children: ReactNode }) {
  const tr=useCopy();
  const { business, items } = useCatalog();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        document.querySelector<HTMLButtonElement>(".menu-toggle")?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);
  return (
    <div className="commerce">
      <a className="skip" href="#main">
        {tr("Skip to content")}
      </a>
      <header className="site-header">
        <Link to="/" className="wordmark" aria-label={tr("Capistor home")}>
          <svg
            viewBox="0 0 28 28"
            width="28"
            height="28"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 9h8v10H4M24 9h-8v10h8M14 2v5m0 14v5"
              stroke="currentColor"
              strokeWidth="2.5"
            />
          </svg>
          capistor
        </Link>
        <LanguageSwitch/>
        <Link className="mobile-projects" to="/portal">{tr("My projects")}</Link>
        <button
          className="menu-toggle"
          aria-expanded={open}
          aria-controls="navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? tr("Close") : tr("Menu")}
        </button>
        <nav
          id="navigation"
          className={open ? "nav open" : "nav"}
          aria-label={tr("Main navigation")}
        >
          <NavLink to="/services" end>{tr("Services")}</NavLink>
          <NavLink to="/services/3d-printing">{tr("3D printing")}</NavLink>
          {items.some(i=>i.kind==="digital" && i.checkout_enabled) && <NavLink to="/shop">{tr("Digital shop")}</NavLink>}
          <NavLink to="/work">{tr("Selected work")}</NavLink>
          <NavLink to="/journal">{tr("Journal")}</NavLink>
          <NavLink to="/about">{tr("About")}</NavLink>
          <Link to="/portal" className="nav-portal">
            {tr("Client portal")} <Arrow />
          </Link>
        </nav>
      </header>
      <main id="main">{children}</main>
      <Analytics />
      <footer className="site-footer">
        <nav className="studio-links" aria-label={tr("Explore services")}>
          <Link to="/brief">{tr("Start a project")}</Link>
          <Link to="/services/engineering-consultation">{tr("Book a call")}</Link>
          <Link to="/services/3d-printing">{tr("3D printing")}</Link>
          <Link to="/services#event-support">{tr("On-site event support")}</Link>
          <Link to="/cv">{tr("Meet the engineer")}</Link>
          <Link to="/portal">{tr("My projects")}</Link>
        </nav>
        <div className="footer-top">
          <div>
            <p className="eyebrow">{tr("LET’S MAKE SOMETHING USEFUL")}</p>
            <Link to="/services" className="footer-invite">
              {tr("Start with a clear next step.")} <Arrow />
            </Link>
          </div>
          <a href={`mailto:${business.contact_email}`}>
            {business.contact_email}
          </a>
        </div>
        <div className="footer-bottom">
          <span>
            {business.legal_name}
            <br />
            {tr(business.address)}
          </span>
          <div>
            <Link to="/legal/terms">{tr("Terms")}</Link>
            <Link to="/legal/privacy">{tr("Privacy")}</Link>
            <Link to="/legal/refunds">{tr("Refunds")}</Link>
            <Link to="/about">{tr("Company details")}</Link>
            <Link to="/shop">{tr("Digital shop")}</Link>
            <Link to="/staff">{tr("Staff portal")}</Link>
                <button
                  onClick={() =>
                    window.dispatchEvent(new Event("analytics:preferences"))
                  }
                >
                  {tr("Analytics preferences")}
                </button>
          </div>
          <span>© {new Date().getFullYear()} {tr("Capistor")}</span>
        </div>
      </footer>
    </div>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  const tr=useCopy();
  return (
    <div
      className={`notice ${error ? "error" : ""}`}
      role={error ? "alert" : "status"}
    >
      {typeof children==="string"?tr(children):children}
    </div>
  );
}
export function PageIntro({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children?: ReactNode;
}) {
  const tr=useCopy();
  return (
    <header className="page-intro">
      <p className="eyebrow">{tr(label)}</p>
      <h1>{tr(title)}</h1>
      {children && <div className="intro-text">{children}</div>}
    </header>
  );
}
export function ButtonLink({
  to,
  children,
  secondary = false,
}: {
  to: string;
  children: ReactNode;
  secondary?: boolean;
}) {
  return (
    <Link className={`button ${secondary ? "secondary" : ""}`} to={to}>
      {children}
      <Arrow />
    </Link>
  );
}
