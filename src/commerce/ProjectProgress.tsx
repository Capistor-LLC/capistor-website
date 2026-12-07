import {useCopy,displayLocale} from "../i18n/locale";
import { useEffect, useState } from "react";
import { api } from "./api";
import type { OrderDetail, ProjectFile, ProjectPlan, ProjectStep } from "./types";

type Props = {
  data: OrderDetail;
  plan: ProjectPlan;
  busy: boolean;
  visible: boolean;
  userId?: string;
  run: (work: () => Promise<unknown>) => Promise<void>;
  open: (panel: string) => void;
};
function day(value: string) {
  return new Date(value + "T12:00:00Z").toLocaleDateString(displayLocale()??"en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}
function stamp(value: string) {
  return new Date(value).toLocaleString(displayLocale(), {dateStyle:"medium",timeStyle:"short"});
}

export function MediaPreview({file}: {file: ProjectFile}) {
  const tr=useCopy();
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
      {busy ? tr("Loading…") : url ? tr("Close preview") : video ? tr("Watch video") : tr("View photo")}
    </button>
    {url && (video ? <video controls playsInline src={url} onError={failed} aria-label={file.filename} /> :
      <img src={url} alt={file.version_label || file.filename} onError={failed} />)}
    {error && <p role="alert">{tr(error)}</p>}
  </div>;
}

function PlanEditor({data, plan, busy, run, close}: Props & {close: () => void}) {
  const tr=useCopy();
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
    <h2>{plan.revision ? tr("Edit upcoming checkpoints") : tr("Plan this project")}</h2>
    <p>{tr("Set a target date for each step. The client will see the schedule as soon as you publish it.")}</p>
    {!plan.revision && <label>{tr("Start from an editable plan")}
      <select defaultValue="" onChange={e=>{
        if(!e.target.value)return;
        if(rows.some(r=>r.title||r.due) && !confirm("Replace your unsaved draft steps?"))return;
        const steps=e.target.value.split("|");
        setRows(steps.map(title=>({title,due:""})));
        e.target.value="";
      }}>
        <option value="">{tr("Choose a template")}</option>
        <option value="Confirm requirements|Review schematic|Approve PCB layout|Release fabrication package">{tr("Custom PCB design")}</option>
        <option value="Agree on test criteria|Review design and parts|Build prototype|Demonstrate and test|Handover">{tr("Working prototype")}</option>
        <option value="Confirm inputs|Review design|Deliver findings">{tr("Design review")}</option>
        <option value="Kickoff and parts check|First weekly meeting|Integration and testing|Second weekly meeting and handover">{tr("Two-week project")}</option>
      </select>
    </label>}
    {rows.map((row,i) => <div key={i} className="plan-line">
      <label>{tr("Checkpoint")}
        <input required maxLength={100} value={row.title} onChange={e => change(i,{title:e.target.value})}
          placeholder={["Design review","Prototype assembly","Testing and handover"][i] || tr("Checkpoint name")}/>
      </label>
      <label>{tr("Target date")}<input type="date" required value={row.due}
        min={i ? rows[i-1].due : last?.due} onInput={e=>change(i,{due:e.currentTarget.value})}/></label>
      <button type="button" className="small-button" aria-label={tr("Remove checkpoint ") + (i+1)} disabled={rows.length===1}
        onClick={()=>setRows(rows.filter((_,j)=>i!==j))}>{tr("Remove")}</button>
    </div>)}
    <div className="actions">
      <button className="small-button" type="button" disabled={rows.length>=24}
        onClick={()=>setRows([...rows,{title:"",due:""}])}>{tr("Add checkpoint")}</button>
      <button disabled={busy} className="button">{tr("Publish timeline")}</button>
      {!!plan.revision && <button type="button" className="small-button" onClick={close}>{tr("Cancel")}</button>}
    </div>
  </form>;
}

function ReachCheckpoint({data,plan,busy,run,open}: Props) {
  const tr=useCopy();
  const files = data.files.filter(f => f.status === "approved");
  return <form className="panel stack-form" onSubmit={e=>{
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(()=>api("checkpoint",{order_id:data.order.id, revision:plan.revision,
      change:{action:"reach",note:form.get("note"),files:form.getAll("file")}}));
  }}>
    <h2>{tr("Complete “")}{plan.remaining[0].title}”</h2>
    <label>{tr("Update for the client")}
      <textarea name="note" required maxLength={4000} placeholder={tr("What did you finish? What comes next?")} />
    </label>
    {files.length>0 && <fieldset>
      <legend>{tr("Include released files")}</legend>
      {files.map(f=><label className="plan-file" key={f.id}>
        <input type="checkbox" name="file" value={f.id}/>{f.filename} · {f.version_label}
      </label>)}
    </fieldset>}
    <p className="micro">{tr("Publishing marks this checkpoint complete and prepares an email for approval.")}</p>
    <div className="actions">
      <button className="button" disabled={busy}>{tr("Publish checkpoint")}</button>
      <button type="button" className="small-button" onClick={()=>open("files")}>{tr("Upload or review files")}</button>
    </div>
  </form>;
}

function CheckpointTrack({plan, data, run, busy, open, userId}: Props) {
  const tr=useCopy();
  const { completed, remaining } = plan;
  const steps = [...completed, ...remaining];
  const [selection, select] = useState<number | null>(null);
  const index = selection ?? Math.max(0, completed.length - 1);
  const current = steps[index];
  const columns = Math.ceil(steps.length / Math.ceil(steps.length / 4));
  return <>
    <ol className="checkpoint-path" style={{gridTemplateColumns:"repeat("+columns+",minmax(0,1fr))"}} aria-label={tr("Project checkpoints")}>
      {steps.map((step,i)=>{
        const row=Math.floor(i/columns);
        const col=i%columns;
        const reverse=row%2===1;
        const turn=col===columns-1 && i<steps.length-1;
        const next=i===completed.length;
        return <li key={step.eventId || i} aria-current={next?"step":undefined}
          className={[step.reached?"done":"",turn?"turn":"",reverse?"reverse":""].join(" ")}
          style={{gridColumn:reverse?columns-col:col+1,gridRow:row+1}}>
          <button type="button" aria-pressed={i===index} onClick={()=>select(i)}>
            <span className="checkpoint-name" title={step.title}>{step.title}</span>
            <span className="checkpoint-marker" aria-hidden="true">{step.reached?"✓":""}</span>
            <span className="checkpoint-date">{next && tr("Next · ")}{step.reached ? new Date(step.reached).toLocaleDateString(displayLocale()??"en-GB",{day:"numeric",month:"short"}) : day(step.due)}</span>
            {step.reached && <span className="sr-only">{tr("Completed")}</span>}
          </button>
        </li>;
      })}
    </ol>
    <div className="checkpoint-detail" aria-live="polite">
      <div className="plan-heading">
        <strong>{current.title}</strong>
        <span>{current.reached ? tr("Completed ")+stamp(current.reached) : tr("Target ")+day(current.due)}</span>
      </div>
      {current.note && <p className="project-note">{current.note}</p>}
      {current.files?.map(id=>{
        const file = data.files.find(f=>f.id===id && f.status==="approved");
        return file && <div className="plan-attachment" key={id}>
          <button className="text-link" onClick={()=>open("files")}>{file.filename}</button>
          <MediaPreview file={file}/>
        </div>;
      })}
      {current.feedback ? <div><strong>{current.feedback.decision}</strong>
        <p className="project-note">{current.feedback.note}</p><small>{stamp(current.feedback.date)}</small></div> :
        current.reached && userId===data.order.client_id && data.order.status!=="completed" &&
        <details className="plan-draft" key={current.eventId}>
          <summary>{tr("Approve or request changes")}</summary>
          <form className="stack-form" onSubmit={event=>{
            event.preventDefault();
            const decision=((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value;
            const note=String(new FormData(event.currentTarget).get("note")||"").trim();
            if(decision==="revise" && !note) return window.alert(tr("Describe what you would like changed."));
            if(!decision || !window.confirm(tr("Record this feedback in the project history?"))) return;
            void run(()=>api("checkpoint-feedback",{order_id:data.order.id,event_id:current.eventId,decision,note}));
          }}>
            <label>{tr("Feedback")}<textarea name="note" maxLength={2000} placeholder={tr("What would you like changed?")}/></label>
            <div className="actions">
              <button className="button" value="approve" disabled={busy}>{tr("Approve checkpoint")}</button>
              <button className="small-button" value="revise" disabled={busy}>{tr("Request changes")}</button>
            </div>
          </form>
        </details>}
      {current.email && (current.email.status==="sent" ? <p className="micro">{tr("Accepted by Zoho Mail")}</p> :
        <details key={current.eventId} className="plan-draft">
          <summary>{current.email.status==="draft" ? tr("Review checkpoint email") : tr("Email status · ")+current.email.status}</summary>
          <p>{tr("From")} {current.email.from}<br/>{tr("To")} {data.order.client_name} {tr("· verified order email")}</p>
          <strong>{current.email.subject}</strong>
          <p className="project-note">{current.email.text}</p>
          {data.mailReady && current.email.status==="draft" ?
            <button className="button" disabled={busy} onClick={()=>void run(()=>api("approve-checkpoint-email",
              {order_id:data.order.id,event_id:current.eventId}))}>{tr("Approve and send via Zoho")}</button> :
            <p>{!data.mailReady ? tr("This draft is saved. Zoho Mail needs to be connected before sending.") : tr("Check the staff notification queue for details.")}</p>}
        </details>)}
    </div>
  </>;
}

export function ProjectProgress(props: Props) {
  const tr=useCopy();
  const {data,plan,open,run,busy} = props;
  const [editing,setEditing] = useState(false);
  const {completed,remaining} = plan;
  const next = remaining[0];
  const total = completed.length + remaining.length;
  const editable = data.canPlan && data.order.status !== "completed";
  const latest = data.events.filter(e=>["message","update","checkpoint_feedback","project_meeting"].includes(e.kind)).reverse().slice(0,5);
  const {userId}=props;
  const [read,setRead]=useState("");
  const incoming=data.events.filter(e=>data.isAdmin ?
      ["message","checkpoint_feedback"].includes(e.kind) && e.actor_id===data.order.client_id :
      ["message","update","checkpoint","project_meeting"].includes(e.kind) && e.actor_id!==userId);
    const last=incoming[incoming.length-1];
  useEffect(()=>{
    if(!userId)return;
    try {setRead(localStorage.getItem("project-read/"+userId+"/"+data.order.id)||"")}catch{/* browser storage unavailable */}
  },[userId,data.order.id]);
  return <>
    {editable && (editing || !total) && <PlanEditor {...props} close={()=>setEditing(false)} />}
    {total > 0 ? <section className="panel plan-overview">
      <div className="plan-heading">
        <h2>{data.order.status==="completed" ? tr("Project complete") : data.order.status==="client_review" ? tr("Ready for your review") : tr("Project progress")}</h2>
        <span>{completed.length} {tr("of")} {total} {tr("complete")}</span>
      </div>
      <CheckpointTrack key={plan.revision} {...props}/>
      {editable && !editing && <button className="small-button" onClick={()=>setEditing(true)}>{tr("Edit timeline")}</button>}
    </section> : !editable && <section className="panel">
      <h2>{data.order.status==="completed" ? tr("Project complete") : tr("Project in progress")}</h2>
      <p>{data.order.outcome || (data.order.status==="completed" ? tr("Your project record and files are available here.") :
        tr("Your engineer will post the timeline here. You can share files and ask questions now."))}</p>
    </section>}
    {data.meetings?.length ? <button className="panel meeting-shortcut" onClick={()=>open("meetings")}>
      {tr("Next meeting ·")} {stamp(data.meetings[0].starts_at)} →</button> : null}
    {editable && next && !editing && <ReachCheckpoint key={plan.revision} {...props}/>}
    <section className="panel">
      <div className="plan-heading"><h2>{tr("Updates and messages")}</h2><button className="text-link" onClick={()=>open("history")}>{tr("Full history")}</button></div>
      {userId && last && last.id!==read && <button className="small-button" onClick={()=>{
        try{localStorage.setItem("project-read/"+userId+"/"+data.order.id,last.id)}catch{/* session only */}
        setRead(last.id);
      }}>{tr("Mark updates as read")}</button>}
      {latest.map(e=><article key={e.id} className="project-message">
        <strong>{e.title}</strong><time>{stamp(e.created_at)}</time>
        <p className="project-note">{e.detail}</p>
        {e.findings && <p>{tr("Findings ·")} {e.findings}</p>}{e.outcome && <p>{tr("Next ·")} {e.outcome}</p>}
      </article>)}
      <form className="stack-form" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const message=new FormData(form).get("message");
        void run(async()=>{await api("message",{order_id:data.order.id,message});form.reset();});
      }}>
        <label>{tr("Message")}<textarea required name="message" maxLength={10000} placeholder={tr("Share an update, ask a question or suggest a meeting time.")} /></label>
        <div className="actions"><button disabled={busy} className="button">{tr("Post message")}</button>
          <button type="button" className="small-button" onClick={()=>open("files")}>{tr("Share files")}</button></div>
      </form>
    </section>
  </>;
}
