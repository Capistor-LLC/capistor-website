import { expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { HourlyCompanionSession, type HourlyActivity, type HourlyEvidence } from "../server/hourly-activity.js";

const sessionId = "00000000-0000-4000-8000-000000000001";
const design: HourlyActivity = { active: true, category: "design", reason_code: "design", reason: "Approved design activity", idle_seconds: 0 };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function setup(initial: HourlyActivity = design) {
  let now = 0;
  let state = initial;
  const readActivity = vi.fn(async () => state);
  const sendEvidence = vi.fn<(evidence: HourlyEvidence) => Promise<{ capped?: boolean }>>().mockResolvedValue({});
  const onError = vi.fn();
  const onLimit = vi.fn();
  const session = new HourlyCompanionSession({
    sessionId, note: "Fictional authorized schematic review", billable: true,
    now: () => now, requestId: randomUUID, readActivity, sendEvidence, onError, onLimit,
  });
  return {
    session, readActivity, sendEvidence, onError, onLimit,
    at: (value: number) => { now = value; },
    state: (value: HourlyActivity) => { state = value; },
  };
}

it("emits every category transition immediately and activates only design/research and preserves the session billing policy", async () => {
  const fixture = setup();
  const reasons = ["design", "research", "idle", "outside", "social", "unverified", "unavailable"] as const;
  for (const [index, reason] of reasons.entries()) {
    fixture.at(index * 5000);
    fixture.state({ active: true, reason_code: reason, reason: "Local classification", idle_seconds: 200 });
    await fixture.session.tick();
  }
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(reasons.length);
  const evidence = fixture.sendEvidence.mock.calls.map(([value]) => value);
  expect(evidence.map(value => value.reason_code)).toEqual(reasons);
  expect(evidence.map(value => value.active)).toEqual([true, true, false, false, false, false, false]);
  expect(evidence.map(value => value.billable)).toEqual([true, true, true, true, true, true, true]);
  expect(evidence.every(value => value.session_id === sessionId && value.idle_seconds === 90)).toBe(true);
});

it("continues evidence within 30-second intervals while outside or manually paused", async () => {
  const fixture = setup({ active: false, reason_code: "outside", reason: "Outside project scope" });
  await fixture.session.tick();
  for (let now = 5000; now < 20000; now += 5000) {
    fixture.at(now);
    await fixture.session.tick();
  }
  expect(fixture.sendEvidence).toHaveBeenCalledOnce();
  fixture.at(20000);
  await fixture.session.tick();
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(2);
  fixture.at(25000);
  await fixture.session.pause();
  expect(fixture.sendEvidence.mock.lastCall?.[0]).toMatchObject({ reason_code: "manual", active: false, billable: true });
  const probeCount = fixture.readActivity.mock.calls.length;
  fixture.at(45000);
  await fixture.session.tick();
  expect(fixture.readActivity).toHaveBeenCalledTimes(probeCount);
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(4);
});

it("discards a probe completed after manual pause was requested", async () => {
  const fixture = setup();
  const probe = deferred<HourlyActivity>();
  fixture.readActivity.mockImplementationOnce(() => probe.promise);
  const tick = fixture.session.tick();
  const pause = fixture.session.pause();
  probe.resolve(design);
  await Promise.all([tick, pause]);
  expect(fixture.sendEvidence).toHaveBeenCalledOnce();
  expect(fixture.sendEvidence.mock.calls[0][0]).toMatchObject({ reason_code: "manual", active: false });
  await fixture.session.resume();
  expect(fixture.sendEvidence.mock.lastCall?.[0]).toMatchObject({ reason_code: "design", active: true });
});

it("serializes final end after an in-flight active request and coalesces concurrent stop", async () => {
  const fixture = setup();
  const response = deferred<{ capped?: boolean }>();
  fixture.sendEvidence.mockImplementationOnce(() => response.promise);
  const tick = fixture.session.tick();
  await Promise.resolve();
  expect(fixture.sendEvidence).toHaveBeenCalledOnce();
  const first = fixture.session.stop();
  const second = fixture.session.stop();
  expect(first).toBe(second);
  expect(fixture.sendEvidence).toHaveBeenCalledOnce();
  response.resolve({});
  await tick;
  expect(await first).toBe(true);
  expect(fixture.sendEvidence.mock.calls.map(([value]) => value.reason_code)).toEqual(["design", "end"]);
  expect(fixture.sendEvidence.mock.lastCall?.[0]).toMatchObject({ active: false, billable: true, session_id: sessionId });
  await fixture.session.tick();
  await fixture.session.resume();
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(2);
});

it("never sends an active probe if shutdown arrived before its result", async () => {
  const fixture = setup();
  const probe = deferred<HourlyActivity>();
  fixture.readActivity.mockImplementationOnce(() => probe.promise);
  const tick = fixture.session.tick();
  const stop = fixture.session.stop();
  probe.resolve(design);
  await tick;
  expect(await stop).toBe(true);
  expect(fixture.sendEvidence.mock.calls.map(([value]) => value.reason_code)).toEqual(["end"]);
});

it("retries an unconfirmed final event with the same request key", async () => {
  const fixture = setup();
  fixture.sendEvidence.mockRejectedValueOnce(Error("Synthetic transport failure"));
  expect(await fixture.session.stop()).toBe(true);
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(2);
  expect(fixture.sendEvidence.mock.calls[0][0]).toBe(fixture.sendEvidence.mock.calls[1][0]);
  expect(fixture.sendEvidence.mock.lastCall?.[0]).toMatchObject({ reason_code: "end", active: false, billable: true });
});

it("reports an unconfirmed end and never resumes after both final attempts fail", async () => {
  const fixture = setup();
  fixture.sendEvidence.mockRejectedValue(Error("Synthetic offline fixture"));
  expect(await fixture.session.stop()).toBe(false);
  await fixture.session.resume();
  expect(fixture.readActivity).not.toHaveBeenCalled();
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(2);
});

it("flags failed activity probes without transmitting their errors or extra fields", async () => {
  const fixture = setup();
  fixture.readActivity.mockRejectedValueOnce(Error("private app and https://private.example/title"));
  await fixture.session.tick();
  expect(fixture.sendEvidence.mock.lastCall?.[0]).toMatchObject({ reason_code: "unavailable", active: false, billable: true });
  const withPrivateFields = { ...design, application: "private-app", hostname: "private.example", title: "Private project", url: "https://private.example/secret" };
  fixture.state(withPrivateFields);
  await fixture.session.tick();
  for (const [evidence] of fixture.sendEvidence.mock.calls) {
    expect(Object.keys(evidence).sort()).toEqual((evidence.active
      ? ["request_key", "session_id", "active", "category", "reason_code", "idle_seconds", "billable", "note"]
      : ["request_key", "session_id", "active", "reason_code", "billable", "note"]).sort());
    expect(JSON.stringify(evidence)).not.toMatch(/private-app|private\.example|Private project/);
  }
});

it("stops generating activity after the server reports the authorized cap", async () => {
  const fixture = setup();
  fixture.sendEvidence.mockResolvedValueOnce({ capped: true });
  await fixture.session.tick();
  expect(fixture.onLimit).toHaveBeenCalledOnce();
  fixture.at(30000);
  await fixture.session.tick();
  expect(fixture.sendEvidence).toHaveBeenCalledOnce();
  await fixture.session.stop();
  expect(fixture.sendEvidence.mock.lastCall?.[0].reason_code).toBe("end");
});

it("preserves one billing policy when a session begins outside scope then switches to design", async () => {
  const fixture = setup({ active: false, reason_code: "outside", reason: "Outside project scope" });
  await fixture.session.tick();
  fixture.at(5000);
  fixture.state(design);
  await fixture.session.tick();
  const evidence = fixture.sendEvidence.mock.calls.map(([value]) => value);
  expect(evidence.map(value => value.billable)).toEqual([true, true]);
  expect(evidence.map(value => value.active && value.billable)).toEqual([false, true]);
  expect(evidence.every(value => value.session_id === sessionId)).toBe(true);
});

it("keeps an explicitly nonbillable session nonbillable across app switches and end", async () => {
  const sendEvidence = vi.fn<(evidence: HourlyEvidence) => Promise<void>>().mockResolvedValue(undefined);
  let state = design;
  const session = new HourlyCompanionSession({
    sessionId, billable: false, note: "Fictional nonbillable review",
    readActivity: async () => state, sendEvidence, requestId: randomUUID, now: () => 0,
  });
  await session.tick();
  state = { active: false, reason_code: "unavailable", reason: "Permission unavailable" };
  await session.tick();
  await session.stop();
  expect(sendEvidence.mock.calls.map(([value]) => value.reason_code)).toEqual(["design", "unavailable", "end"]);
  expect(sendEvidence.mock.calls.every(([value]) => value.billable === false)).toBe(true);
});

it("measures the evidence deadline from send start instead of a delayed acknowledgement", async () => {
  const fixture = setup({ active: false, reason_code: "outside", reason: "Outside scope" });
  const response = deferred<{ capped?: boolean }>();
  fixture.sendEvidence.mockImplementationOnce(() => response.promise);
  const first = fixture.session.tick();
  await Promise.resolve();
  fixture.at(15000);
  response.resolve({});
  await first;
  fixture.at(20000);
  await fixture.session.tick();
  expect(fixture.sendEvidence).toHaveBeenCalledTimes(2);
});
