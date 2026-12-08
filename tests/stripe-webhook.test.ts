import { afterEach, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import * as runtime from '../server/runtime.js';
import { stripeWebhook } from '../server/payments.js';
import type { Context } from '../server/auth.js';

vi.mock('../server/notifications.js', async (original) => ({
  ...await original<typeof import('../server/notifications.js')>(), dispatchDigitalDeliveryEmail: vi.fn(),
}));
vi.mock('../server/scheduling.js', async (original) => ({
  ...await original<typeof import('../server/scheduling.js')>(), prepareConfirmedCall: vi.fn(),
}));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it('verifies raw webhook signatures with asynchronous Web Crypto and rejects tampering', async () => {
  const secret = 'whsec_unit_test_only';
  vi.stubEnv('STRIPE_MODE', 'test');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret);
  const client = new Stripe('sk_test_unit_test_only');
  const provider = Stripe.createSubtleCryptoProvider();
  const verify = client.webhooks.constructEventAsync.bind(client.webhooks);
  vi.spyOn(client.webhooks, 'constructEventAsync').mockImplementation((raw, signature, key) =>
    verify(raw, signature, key, undefined, provider));
  vi.spyOn(client.webhooks, 'constructEvent').mockImplementation(() => { throw Error('Synchronous crypto unavailable'); });
  vi.spyOn(runtime, 'stripe').mockReturnValue(client);
  const raw = JSON.stringify({id:'evt_signature_test', type:'unhandled.event', livemode:false, data:{object:{}}});
  const signature = await client.webhooks.generateTestHeaderStringAsync({payload:raw, secret, cryptoProvider:provider});
  const db = {} as Context['db'];
  await expect(stripeWebhook(db, Buffer.from(raw), signature)).resolves.toBeUndefined();
  await expect(stripeWebhook(db, Buffer.from(raw + ' '), signature)).rejects.toThrow('Invalid webhook signature');
  await expect(stripeWebhook(db, Buffer.from(raw), undefined)).rejects.toThrow('Missing signature');
});

it('passes the signed AED charge and refund amounts directly to the database', async () => {
  const secret='whsec_aed_fixture_only';
  vi.stubEnv('STRIPE_MODE','test');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET',secret);
  const client=new Stripe('sk_test_aed_fixture_only');
  vi.spyOn(runtime,'stripe').mockReturnValue(client);
  const rpc=vi.fn().mockResolvedValue({data:true,error:null});
  const db={rpc} as unknown as Context['db'];
  const provider=Stripe.createSubtleCryptoProvider();
  const metadata={order_id:'order_fixture',attempt_id:'attempt_fixture',presentment_currency:'AED'};
  async function webhook(type:string,object:object) {
    const payload=JSON.stringify({id:'evt_'+type,type,livemode:false,data:{object}});
    const signature=await client.webhooks.generateTestHeaderStringAsync({payload,secret,cryptoProvider:provider});
    return stripeWebhook(db,Buffer.from(payload),signature);
  }
  const paid={id:'cs_fixture',client_reference_id:metadata.order_id,payment_intent:'pi_fixture',
    amount_total:22035,currency:'aed',payment_status:'paid',metadata,total_details:{amount_tax:0},
    invoice:{id:'inv_fixture',currency:'aed',total:22035,hosted_invoice_url:'https://example.test/invoice'}};
  const checkout=vi.spyOn(client.checkout.sessions,'retrieve')
    .mockResolvedValueOnce({...paid,invoice:{...paid.invoice,currency:'usd'}} as unknown as Stripe.Response<Stripe.Checkout.Session>)
    .mockResolvedValueOnce(paid as unknown as Stripe.Response<Stripe.Checkout.Session>);
  await expect(webhook('checkout.session.completed',{id:paid.id})).rejects.toThrow('Stripe invoice amount or currency mismatch');
  expect(rpc).not.toHaveBeenCalled();
  await webhook('checkout.session.completed',{id:paid.id});
  expect(checkout).toHaveBeenCalledWith(paid.id,{expand:['invoice']});
  expect(rpc).toHaveBeenLastCalledWith('settle_order',expect.objectContaining({
    p_order:metadata.order_id,p_attempt:metadata.attempt_id,p_amount:22035,p_currency:'AED',p_external_id:paid.id,
    p_invoice:expect.objectContaining({id:'inv_fixture',currency:'aed',tax_minor:0}),
  }));
  vi.spyOn(client.charges,'retrieve').mockResolvedValue({id:'ch_fixture',payment_intent:'pi_fixture',
    amount:22035,amount_refunded:5000,currency:'aed'} as unknown as Stripe.Response<Stripe.Charge>);
  vi.spyOn(client.paymentIntents,'retrieve').mockResolvedValue({id:'pi_fixture',currency:'aed',metadata} as unknown as Stripe.Response<Stripe.PaymentIntent>);
  await webhook('charge.refunded',{id:'ch_fixture'});
  expect(rpc).toHaveBeenLastCalledWith('record_stripe_reversal',expect.objectContaining({
    p_order:metadata.order_id,p_attempt:metadata.attempt_id,p_charge_minor:22035,p_currency:'AED',p_refunded_minor:5000,p_disputed:false,
  }));
  await webhook('checkout.session.expired',{...paid,status:'expired',payment_status:'unpaid'});
  expect(rpc).toHaveBeenLastCalledWith('expire_stripe_checkout',expect.objectContaining({
    p_order:metadata.order_id,p_attempt:metadata.attempt_id,p_amount:22035,p_currency:'aed',p_external_id:paid.id,
  }));
});
