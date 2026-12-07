import { useState } from "react";
import { api } from "./api";
import type { OrderDetail, ProjectFile, ProjectPlan, ProjectStep } from "./types";

type Props = {
  data: OrderDetail;
  plan: ProjectPlan;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  open: (panel: string) => void;
};
function day(value: string) {
  return new Date(value + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}
function stamp(value: string) {
  return new Date(value).toLocaleString(undefined, {dateStyle:"medium",timeStyle:"short"});
}

export function MediaPreview({file}: {file: ProjectFile}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (file.status !== "approved" || !/\.(jpe?g|png|webp|mp4|webm|mov)$/i.test(file.filename)) return null;
  const video = /\.(mp4|webm|mov)$/i.test(file.filename);
  async function preview() {
    if (url) { setUrl(""); return; }
    setBusy(true);
    setError("");
    try {
      const result = await api<{url:string}>("download", {file_id:file.id, preview:true});
      setUrl(result.url);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function failed() {
    setUrl("");
    setError("Preview unavailable. Reopen it or download the file from Files.");
  }
  return <div className="project-preview">
    <button className="small-button" disabled={busy} onClick={() => void preview()}>
      {busy ? "Loading…" : url ? "Close preview" : video ? "Watch video" : "View photo"}
    </button>
    {url && (video ? <video controls playsInline src={url} onError={failed} aria-label={file.filename} /> :
      <img src={url} alt={file.version_label || file.filename} onError={failed} />)}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function PlanEditor({data, plan, busy, run, close}: Props & {close: () => void}) {
  const [rows, setRows] = useState<ProjectStep[]>(() => plan.remaining.length ? plan.remaining :
    Array.from({length:3}, () => ({title:"", due:""})));
  const last = plan.completed[plan.completed.length - 1];
  function change(index: number, values: Partial<ProjectStep>) {
    setRows(old => old.map((row,i) => i === index ? {...row, ...values} : row));
  }
  return <form className="panel stack-form plan-editor" onSubmit={e => {
    e.preventDefault();
    void run(async () => {
      await api("checkpoint", {order_id:data.order.id, revision:plan.revision, change:{action:"plan",steps:rows}});
      close();
    });
  }}>
    <h2>{plan.revision ? "Edit upcoming checkpoints" : "Plan this project"}</h2>
    <p>Set a target date for each step. The client will see the schedule as soon as you publish it.</p>
    {rows.map((row,i) => <div key={i} className="plan-line">
      <label>Checkpoint
        <input required maxLength={100} value={row.title} onChange={e => change(i,{title:e.target.value})}
          placeholder={["Design review","Prototype assembly","Testing and handover"][i] || "Checkpoint name"}/>
      </label>
      <label>Target date<input type="date" required value={row.due}
        min={i ? rows[i-1].due : last?.due} onInput={e=>change(i,{due:e.currentTarget.value})}/></label>
      <button type="button" className="small-button" aria-label={"Remove checkpoint " + (i+1)} disabled={rows.length===1}
        onClick={()=>setRows(rows.filter((_,j)=>i!==j))}>Remove</button>
    </div>)}
    <div className="actions">
      <button className="small-button" type="button" disabled={rows.length>=24}
        onClick={()=>setRows([...rows,{title:"",due:""}])}>Add checkpoint</button>
      <button disabled={busy} className="button">Publish timeline</button>
      {!!plan.revision && <button type="button" className="small-button" onClick={close}>Cancel</button>}
    </div>
  </form>;
}

function ReachCheckpoint({data,plan,busy,run,open}: Props) {
  const files = data.files.filter(f => f.status === "approved");
  return <form className="panel stack-form" onSubmit={e=>{
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(()=>api("checkpoint",{order_id:data.order.id, revision:plan.revision,
      change:{action:"reach",note:form.get("note"),files:form.getAll("file")}}));
  }}>
    <h2>Complete “{plan.remaining[0].title}”</h2>
    <label>Update for the client
      <textarea name="note" required maxLength={4000} placeholder="What did you finish? What comes next?" />
    </label>
    {files.length>0 && <fieldset>
      <legend>Include released files</legend>
      {files.map(f=><label className="plan-file" key={f.id}>
        <input type="checkbox" name="file" value={f.id}/>{f.filename} · {f.version_label}
      </label>)}
    </fieldset>}
    <p className="micro">Publishing marks this checkpoint complete and prepares an email for approval.</p>
    <div className="actions">
      <button className="button" disabled={busy}>Publish checkpoint</button>
      <button type="button" className="small-button" onClick={()=>open("files")}>Upload or review files</button>
    </div>
  </form>;
}

export function ProjectProgress(props: Props) {
  const {data,plan,open,run,busy} = props;
  const [editing,setEditing] = useState(false);
  const {completed,remaining} = plan;
  const next = remaining[0];
  const total = completed.length + remaining.length;
  const editable = data.canPlan && data.order.status !== "completed";
  const latest = data.events.filter(e=>["message","update"].includes(e.kind)).reverse().slice(0,5);
  return <>
    {editable && (editing || !total) && <PlanEditor {...props} close={()=>setEditing(false)} />}
    {total > 0 ? <section className="panel plan-overview">
      <div className="plan-heading">
        <h2>{data.order.status==="completed" ? "Project complete" : data.order.status==="client_review" ? "Ready for your review" : "Project progress"}</h2>
        <span>{completed.length} of {total} complete</span>
      </div>
      <progress value={completed.length} max={total} aria-label="Completed checkpoints"/>
      <ol className="plan-track">
        {[...completed,...remaining].map((s,i)=><li key={s.eventId || i} aria-current={s===next?"step":undefined}
          className={s.reached?"reached":""}>
          <div className="plan-heading"><strong>{s.title}</strong>
            <time dateTime={s.due}>{s===next && "Next · "}{day(s.due)}</time>
          </div>
          {s.reached && <p className="micro">Completed {stamp(s.reached)}</p>}
          {s.note && <p className="project-note">{s.note}</p>}
          {s.files?.map(id=>{
            const file = data.files.find(f=>f.id===id && f.status==="approved");
            return file && <div className="plan-attachment" key={id}>
              <button className="text-link" onClick={()=>open("files")}>{file.filename}</button>
              <MediaPreview file={file}/>
            </div>;
          })}
          {s.email && (s.email.status==="sent" ? <p className="micro">Email accepted by provider</p> :
            <details className="plan-draft">
              <summary>{s.email.status==="draft" ? "Review checkpoint email" : "Check email delivery · "+s.email.status}</summary>
              <p>From {s.email.from}<br/>To {data.order.client_name} · verified order email</p>
              <strong>{s.email.subject}</strong>
              <p className="project-note">{s.email.text}</p>
              <button className="button" disabled={busy} onClick={()=>void run(()=>api("approve-checkpoint-email",
                {order_id:data.order.id,event_id:s.eventId}))}>{s.email.status==="draft"?"Approve and send":"Retry approved email"}</button>
            </details>)}
        </li>)}
      </ol>
      {editable && !editing && <button className="small-button" onClick={()=>setEditing(true)}>Edit timeline</button>}
    </section> : !editable && <section className="panel">
      <h2>{data.order.status==="completed" ? "Project complete" : "Project in progress"}</h2>
      <p>{data.order.outcome || (data.order.status==="completed" ? "Your project record and files are available here." :
        "Your engineer will post the timeline here. You can share files and ask questions now.")}</p>
    </section>}
    {editable && next && !editing && <ReachCheckpoint key={plan.revision} {...props}/>}
    <section className="panel">
      <div className="plan-heading"><h2>Updates and messages</h2><button className="text-link" onClick={()=>open("history")}>Full history</button></div>
      {latest.map(e=><article key={e.id} className="project-message">
        <strong>{e.title}</strong><time>{stamp(e.created_at)}</time>
        <p className="project-note">{e.detail}</p>
        {e.findings && <p>Findings · {e.findings}</p>}{e.outcome && <p>Next · {e.outcome}</p>}
      </article>)}
      <form className="stack-form" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const message=new FormData(form).get("message");
        void run(async()=>{await api("message",{order_id:data.order.id,message});form.reset();});
      }}>
        <label>Message<textarea required name="message" maxLength={10000} placeholder="Share an update, ask a question or suggest a meeting time." /></label>
        <div className="actions"><button disabled={busy} className="button">Post message</button>
          <button type="button" className="small-button" onClick={()=>open("files")}>Share files</button></div>
      </form>
    </section>
  </>;
}
