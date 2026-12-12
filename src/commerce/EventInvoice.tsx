import {
  type Statement,
  totals,
  moneyAED,
  hours,
  duration,
} from "./eventLedger";
export default function EventInvoice({ doc }: { doc: Statement }) {
  const t = totals(doc.rows);
  return (
    <article className="ev-paper" dir="ltr" lang="en">
      <header>
        <div>
          <img src="/event-logo.png" alt="" /> CAPISTOR
        </div>
        <div>
          <b>{doc.draft ? "DRAFT INVOICE" : "SERVICE INVOICE"}</b>
          <br />
          {doc.number} · {doc.date}
        </div>
      </header>
      <div className="ev-parties">
        <div>
          <small>ISSUED BY</small>
          <b>Capistor Technologies - FZCO</b>
          <br />
          IFZA Business Park, Dubai Silicon Oasis, UAE
          <br />
          shoaib@capistortechnologies.com
        </div>
        <div>
          <small>BILL TO</small>
          <b>{doc.client}</b>
          <br />
          {doc.project}
          <br />
          {doc.ref}
        </div>
      </div>
      <div className="ev-summary">
        Service record · Dubai time &nbsp; / &nbsp; {hours(t.time)} engaged
        &nbsp; / &nbsp; {hours(t.site)} on site &nbsp; / &nbsp; {t.visits}{" "}
        call-outs
      </div>
      <table>
        <thead>
          <tr>
            <th>Date / GST</th>
            <th>Work and payments</th>
            <th>Duration</th>
            <th>Amount · AED</th>
          </tr>
        </thead>
        <tbody>
          {doc.rows.map((e) => (
            <tr key={e.id}>
              <td>
                {e.date}
                {e.start && (
                  <>
                    <br />
                    {e.start}
                    {e.end ? "–" + e.end : ""}
                  </>
                )}
              </td>
              <td>
                <b>{e.kind}</b> · {e.text}
              </td>
              <td>{duration(e) ? hours(duration(e)) : "—"}</td>
              <td>
                {e.amount ? moneyAED(e.amount).slice(4) : "—"}
                {e.state === "Proposed" && <small>For approval</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ev-bottom">
        <div>
          Approved charges less credits <b>{moneyAED(t.approved)}</b>
        </div>
        <div>
          Payments less refunds <b>{moneyAED(t.received)}</b>
        </div>
        {doc.draft && (
          <div>
            Proposed extras · excluded from balance{" "}
            <b>{moneyAED(t.proposed)}</b>
          </div>
        )}
        <div className="ev-total">
          {t.balance < 0 ? "CLIENT CREDIT" : "BALANCE DUE"}{" "}
          <b>{moneyAED(Math.abs(t.balance))}</b>
        </div>
        <p>
          {doc.draft
            ? "For reconciliation only. Additional charges require approval."
            : "Cumulative invoice. This revision replaces earlier versions for this account."}
        </p>
        <footer>
          <div>
            <small>BANK TRANSFER</small>
            {doc.bank}
          </div>
          <div>
            <b>Shoaib Mustafa</b>
            <br />
            Founder &amp; Embedded Systems Engineer
            <br />
            capistortechnologies.com
          </div>
        </footer>
      </div>
    </article>
  );
}
