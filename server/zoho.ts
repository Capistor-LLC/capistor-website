import {z} from "zod";
import {paymentMode} from "./environment.js";

export const mailbox = "shoaib@capistortechnologies.com";
export const sender = "Shoaib Mustafa <"+mailbox+">";
export function emailReadiness() {
  return {
    configured: !!process.env.ZOHO_SMTP_PASSWORD,
    sendingEnabled: paymentMode()==="live" || process.env.ALLOW_SANDBOX_EMAIL==="true",
  };
}

export class ConnectionFailure extends Error {}

// Pin the envelope and header sender, including on retries of older outbox entries.
export async function sendZoho(id:string, message:{subject:string; text:string; to:string[]}) {
  const recipient = z.tuple([z.email()]).parse(message.to)[0];
  const subject = z.string().min(1).max(400).regex(/^[^\r\n]+$/).parse(message.subject);
  const mailer = await connectZoho();
  try {
    await mailer.send({from:{name:"Shoaib Mustafa",email:mailbox},to:recipient,
      subject,text:message.text,headers:{"Message-ID":"<"+z.uuid().parse(id)+"@capistortechnologies.com>"}});
  } finally {
    await mailer.close().catch(()=>undefined);
  }
}

export async function connectZoho() {
  const password = process.env.ZOHO_SMTP_PASSWORD;
  if (!password || !emailReadiness().sendingEnabled) throw new ConnectionFailure();
  const { WorkerMailer,LogLevel } = await import("worker-mailer");
  return WorkerMailer.connect({
    host:"smtp.zoho.com",port:465,secure:true,name:"capistortechnologies.com",
    credentials:{username:mailbox,password}, authType:["login","plain"],
    socketTimeoutMs:10000,responseTimeoutMs:12000,logLevel:LogLevel.NONE,
  }).catch(()=>{ throw new ConnectionFailure(); });
}
