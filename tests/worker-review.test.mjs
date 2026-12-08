import {it, expect, vi} from 'vitest';

const mock = vi.hoisted(() => ({handle: vi.fn(), assess: vi.fn(async()=>{}), db:{}}));
vi.mock('node:http', () => ({createServer:()=>({ listen:()=>{} })}));
vi.mock('cloudflare:node', () => ({handleAsNodeRequest:mock.handle}));
vi.mock('../server/handler.ts', () => ({default:vi.fn()}));
vi.mock('../server/session-review.ts', () => ({assessSessions:mock.assess}));
vi.mock('../server/runtime.ts', () => ({database:()=>mock.db}));
vi.mock('../server/payments.ts', () => ({}));
vi.mock('../server/scheduling.ts', () => ({}));
vi.mock('../server/hourly.ts', () => ({}));
vi.mock('../server/notifications.ts', () => ({}));
vi.mock('../server/analytics.ts', () => ({}));
vi.mock('../server/intake.ts', () => ({}));
import worker from '../workers/index.mjs';

it('returns a session-end acknowledgement while the worker processes its private assessment',async()=>{
 const env={AI:{}}, waitUntil=vi.fn();
 const req=new Request('https://capistortechnologies.com/api/commerce?action=hourly-time',{method:'POST'});
 mock.handle.mockResolvedValueOnce(new Response('ok',{headers:{'X-Capistor-Review':'1'}}));
 const res=await worker.fetch(req,env,{waitUntil});
 expect(res.status).toBe(200);
 expect(await res.text()).toBe('ok');
 expect(res.headers.has('X-Capistor-Review')).toBe(false);
 expect(waitUntil).toHaveBeenCalledOnce();
 expect(mock.assess).toHaveBeenCalledWith(mock.db,env.AI);
 mock.handle.mockResolvedValueOnce(new Response('ok'));
 await worker.fetch(req,env,{waitUntil});
 expect(waitUntil).toHaveBeenCalledOnce();
});
