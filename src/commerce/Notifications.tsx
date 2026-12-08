import {useCopy,displayLocale} from "../i18n/locale";
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api';
import { Notice } from './Shell';
type Queue = {
  transactional: boolean; canVerify: boolean; configured: boolean; sendingEnabled: boolean;
  items: {id:string;order_id:string|null;channel:string;template_key:string;status:string;attempts:number;last_error:string;created_at:string;sent_at:string|null}[];
};
export default function NotificationQueue() {
  const tr=useCopy();
  const [data,setData]=useState<Queue|null>(null);
  const [error,setError]=useState('');
  const [verified,setVerified]=useState(false);
  const [busy,setBusy]=useState(false);
  const load=useCallback(async () => {
    setError('');
    try {setData(await api<Queue>('notifications'));} catch(e){setError((e as Error).message);}
  },[]);
  useEffect(()=>{void load();},[load]);
  async function send(id:string) {
    setBusy(true);setError('');
    try {await api('send-notification',{id});await load();}
    catch(e){setError((e as Error).message);}
    finally {setBusy(false);}
  }
  return <section className="panel"><h2>{tr("Notification queue")}</h2>
    {data && !data.transactional && <Notice>{tr("Zoho CPaaS is not connected. Verify transactional delivery before launching campaigns.")}</Notice>}
    <p>{tr("Zoho · shoaib@capistortechnologies.com. Booking, download and completion feedback emails send automatically when connected. Approve checkpoint drafts in each project.")}</p>
    <button className="small-button" disabled={busy} onClick={()=>void load()}>{tr("Refresh status")}</button>
    {data?.canVerify && data.configured && data.sendingEnabled && <button className="small-button" disabled={busy} onClick={async()=>{
      setBusy(true);setError("");setVerified(false);
      try { await api("verify-mailbox",{});setVerified(true); }
      catch(e){setError((e as Error).message);}
      finally {setBusy(false);}
    }}>{tr("Check Zoho connection")}</button>}
    {verified && <Notice>{tr("Zoho accepted the mailbox sign-in. No message was sent.")}</Notice>}
    {error && <Notice error>{tr(error)}</Notice>}
    {!data ? <p>{tr("Loading notification status…")}</p> : <>
      {!data.configured && <Notice>{tr("Delivery is paused. Connect shoaib@capistortechnologies.com using the Zoho setup helper.")}</Notice>}
      {!data.sendingEnabled && <Notice>{tr("External email is disabled in this sandbox. No QA customer messages will be sent unless ALLOW_SANDBOX_EMAIL is explicitly enabled.")}</Notice>}
      {!data.items.length ? <p>{tr("No notifications queued yet.")}</p> : <div className="orders-list">{data.items.map(item=><article className="panel" key={item.id}>
        <p className="eyebrow">{tr(item.channel)} · {tr(item.template_key.replace(/_/g,' '))}</p>
        <h3>{item.channel==='workspace' ? tr('Recorded in order workspace') : item.status==='sent' ? tr('Accepted by email provider') : tr(item.status)}</h3>
        <p>{new Date(item.created_at).toLocaleString(displayLocale())} · {item.attempts} {tr("send attempts")}</p>
        {item.last_error && <p role="status">{item.last_error}</p>}
        <div className="actions">{item.order_id && <Link className="small-button" to={`/portal/orders/${item.order_id}`}>{tr("Open order")}</Link>}
        {item.channel==='email' && ['appointment_booked','digital_delivery','appointment_rescheduled','staff_appointment_booked','checkpoint_reached','order_completed_feedback'].includes(item.template_key) && ['queued','failed'].includes(item.status) && <button className="small-button" disabled={busy || !data.configured || !data.sendingEnabled || item.attempts>=3} onClick={()=>void send(item.id)}>{item.attempts ? tr('Retry same email') : tr('Send queued email')}</button>}</div>
      </article>)}</div>}
    </>}
  </section>;
}
