import {WorkerMailer} from 'worker-mailer';
vi.mock('worker-mailer',()=>({LogLevel:{NONE:4},WorkerMailer:{connect:vi.fn()}}));
import {afterEach, describe, expect, it, vi} from 'vitest';
import {ConnectionFailure, emailReadiness, sendZoho} from '../server/zoho.js';

const id='00000000-0000-4000-8000-000000000001';
const message={subject:'Checkpoint completed',text:'Review progress',to:['client@example.com']};
afterEach(()=>{vi.unstubAllEnvs();vi.resetAllMocks()});
describe('Zoho Mail safeguards',()=>{
  it('never falls back to another provider',async()=>{
    vi.stubEnv('RESEND_API_KEY','legacy');
    vi.stubEnv('ZOHO_SMTP_PASSWORD','');
    expect(emailReadiness().configured).toBe(false);
    await expect(sendZoho(id,message)).rejects.toBeInstanceOf(ConnectionFailure);
    expect(WorkerMailer.connect).not.toHaveBeenCalled();
  });
  it('rejects header injection and additional recipients',async()=>{
    await expect(sendZoho(id,{...message,subject:'Notice\r\nBcc: other@example.com'})).rejects.toThrow();
    await expect(sendZoho(id,{...message,to:[...message.to,'other@example.com']})).rejects.toThrow();
    expect(WorkerMailer.connect).not.toHaveBeenCalled();
  });
  it('pins the TLS endpoint and hides SMTP sign-in errors',async()=>{
    vi.stubEnv('STRIPE_MODE','test');
    vi.stubEnv('ALLOW_SANDBOX_EMAIL','true');
    vi.stubEnv('ZOHO_SMTP_PASSWORD','placeholder');
    vi.mocked(WorkerMailer.connect).mockRejectedValue(new Error('secret'));
    await expect(sendZoho(id,message)).rejects.toEqual(new ConnectionFailure());
    expect(WorkerMailer.connect).toHaveBeenCalledWith(expect.objectContaining({
      host:'smtp.zoho.com',port:465,secure:true,credentials:{username:'shoaib@capistortechnologies.com',password:'placeholder'},
    }));
  });
});

it('selects Zoho transactional SMTP over the legacy mailbox without retrying another sender',async()=>{
  vi.stubEnv('STRIPE_MODE','test');
  vi.stubEnv('ALLOW_SANDBOX_EMAIL','true');
  vi.stubEnv('ZOHO_SMTP_PASSWORD','old');
  vi.stubEnv('ZOHO_CPAAS_SMTP_PASSWORD','candidate');
  vi.mocked(WorkerMailer.connect).mockRejectedValue(new Error('credential'));
  await expect(sendZoho(id,message)).rejects.toEqual(new ConnectionFailure());
  expect(WorkerMailer.connect).toHaveBeenCalledTimes(1);
  expect(WorkerMailer.connect).toHaveBeenCalledWith(expect.objectContaining({
    host:'smtp.zeptomail.com',port:465,secure:true,credentials:{username:'emailapikey',password:'candidate'},
  }));
});
