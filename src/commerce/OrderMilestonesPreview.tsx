import { useCopy } from "../i18n/locale";
import "./order-milestones-preview.css";

const emails = [
  {
    time: "After booking",
    subject: "Your Capistor consultation",
    text: "Your consultation is booked. Open your order workspace to review the date, time and joining link, or download the calendar event.",
  },
  {
    time: "After a project update is approved for email",
    subject: "Project checkpoint reached",
    text: "A checkpoint has been reached. Sign in to read the update and any files shared at this stage.",
  },
  {
    time: "After order completion",
    subject: "How was your Capistor order?",
    text: "Your files, updates and conversation are in your order. If you have a moment, rate your experience from 1 to 5 stars and share optional feedback.",
  },
];

export default function OrderMilestonesPreview() {
  const tr = useCopy();
  return <section className="order-milestones-preview" aria-labelledby="order-milestones-title">
    <div>
      <h2 id="order-milestones-title">{tr("How a custom project stays on track")}</h2>
      <p>{tr("For a custom PCB project, your proposal sets the milestones and target dates. Each published checkpoint shows what was completed, what comes next and which files you can review. Files and History keep earlier releases and decisions together.")}</p>
      <figure>
        <a href="/walkthrough/pcb-project-progress.webp" target="_blank" rel="noopener noreferrer">
          <img src="/walkthrough/pcb-project-progress.webp" loading="lazy" decoding="async"
            alt={tr("Example project progress in the client portal, showing completed and upcoming checkpoints")} />
        </a>
        <figcaption>{tr("Example portal screenshot with fictional project data")}</figcaption>
      </figure>
    </div>
    <div className="order-email-preview">
      <h3>{tr("Emails you can expect")}</h3>
      <p>{tr("Examples from Capistor. Each email links back to your private order.")}</p>
      <ul>
        {emails.map(email => <li key={email.subject}>
          <small>{tr(email.time)}</small>
          <strong>{tr(email.subject)}</strong>
          <p>{tr(email.text)}</p>
        </li>)}
      </ul>
    </div>
  </section>;
}
