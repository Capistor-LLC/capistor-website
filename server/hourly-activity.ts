// Native-only classification and session orchestration. Device identifiers stay local.
export const hourlyReasonCodes = [
  "design", "research", "idle", "outside", "social", "unverified", "unavailable", "manual", "end",
] as const;
export type HourlyReasonCode = typeof hourlyReasonCodes[number];
export type HourlyActivity = {
  active: boolean;
  category?: "design" | "research";
  reason_code: HourlyReasonCode;
  reason: string;
  idle_seconds?: number;
};
export type HourlyEvidence = {
  request_key: string;
  session_id: string;
  active: boolean;
  category?: "design" | "research";
  reason_code: HourlyReasonCode;
  idle_seconds?: number;
  billable: boolean;
  note: string;
};
export const designApplications = new Set([
  "org.kicad.kicad", "org.kicad.pcbnew", "org.kicad.eeschema", "org.freecad.FreeCAD",
  "org.openscad.OpenSCAD", "com.autodesk.fusion360", "com.autodesk.Fusion360",
  "com.autodesk.eagle", "com.autodesk.autocad", "com.solidworks.eDrawings",
  "com.mcneel.rhinoceros.8", "com.mcneel.rhinoceros.7", "com.analog.LTspice",
]);
export const researchBrowsers = new Set(["com.google.Chrome", "com.apple.Safari"]);
const socialDomains = [
  "facebook.com", "instagram.com", "tiktok.com", "x.com", "twitter.com", "reddit.com",
  "youtube.com", "youtu.be", "twitch.tv", "discord.com", "snapchat.com", "pinterest.com", "linkedin.com", "netflix.com",
];
// A familiar component library or search page can still be unrelated to this job.
// Ask about it only when research detection is enabled and the site is not pre-approved.
const possibleResearch = new Set(["www.google.com", "www.google.ae", "www.bing.com", "duckduckgo.com",
  "www.digikey.com", "www.mouser.com", "www.lcsc.com", "jlcpcb.com", "www.ti.com", "www.st.com",
  "www.nordicsemi.com", "www.analog.com", "docs.espressif.com", "www.microchip.com", "docs.kicad.org",
  "github.com", "electronics.stackexchange.com", "stackoverflow.com"]);
const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const socialDomain = (host: string) => socialDomains.some(domain => host === domain || host.endsWith("." + domain));
const normalizeHost = (value: string) => value.trim().toLowerCase().replace(/\.$/, "");
export function researchDomain(value: string) {
  const host = normalizeHost(value);
  if (!hostnamePattern.test(host) || socialDomain(host))
    throw Error("Use an exact engineering research hostname. Social and entertainment domains are excluded.");
  return host;
}
export function classifyHourlyActivity(
  input: { bundle: string | null; idleSeconds: number; researchHost?: string | null; browserVerified?: boolean },
  allowedHosts: ReadonlySet<string>,
): HourlyActivity {
  if (!input.bundle || !Number.isFinite(input.idleSeconds) || input.idleSeconds < 0)
    return { active: false, reason_code: "unavailable", reason: "Activity detection unavailable" };
  const idle_seconds = Math.min(90, Math.floor(input.idleSeconds));
  if (input.idleSeconds >= 60)
    return { active: false, reason_code: "idle", reason: "System idle", idle_seconds };
  if (designApplications.has(input.bundle))
    return { active: true, category: "design", reason_code: "design", reason: "Approved design activity", idle_seconds };
  if (researchBrowsers.has(input.bundle) && allowedHosts.size > 0) {
    if (input.browserVerified === false || (input.browserVerified !== true && !input.researchHost))
      return { active: false, reason_code: "unverified", reason: "Browser activity requires review", idle_seconds };
    if (input.researchHost) {
      const host = normalizeHost(input.researchHost);
      if (!hostnamePattern.test(host))
        return { active: false, reason_code: "unverified", reason: "Browser activity requires review", idle_seconds };
      if (socialDomain(host))
        return { active: false, reason_code: "social", reason: "Social or entertainment activity paused", idle_seconds };
      if (allowedHosts.has(host))
        return { active: true, category: "research", reason_code: "research", reason: "Opted-in research activity", idle_seconds };
      if (possibleResearch.has(host))
        return { active: false, reason_code: "unverified", reason: "Possible research held for review", idle_seconds };
    }
  }
  return { active: false, reason_code: "outside", reason: "Activity outside this project scope", idle_seconds };
}

const manualState: HourlyActivity = { active: false, reason_code: "manual", reason: "Manually paused" };
const endState: HourlyActivity = { active: false, reason_code: "end", reason: "Session ended" };
type SessionOptions = {
  sessionId: string;
  billable: boolean;
  note: string;
  readActivity: () => Promise<HourlyActivity>;
  sendEvidence: (evidence: HourlyEvidence) => Promise<{ capped?: boolean } | void>;
  requestId: () => string;
  now: () => number;
  onState?: (state: HourlyActivity) => void;
  onError?: (error: unknown) => void;
  onLimit?: () => void;
};

// One serialized transport prevents a pending active request from following the final end.
// Dependencies are injected so tests exercise races without native probes or network calls.
export class HourlyCompanionSession {
  private mode: "running" | "manual" | "ending" | "ended" = "running";
  private generation = 0;
  private requested = false;
  private work: Promise<void> | null = null;
  private ending: Promise<boolean> | null = null;
  private lastKey = "";
  private lastSentAt = -Infinity;
  private displayedCode: HourlyReasonCode | undefined;

  constructor(private options: SessionOptions) {}

  private evidence(state: HourlyActivity): HourlyEvidence {
    const active = state.active && (state.reason_code === "design" || state.reason_code === "research");
    return {
      request_key: this.options.requestId(),
      session_id: this.options.sessionId,
      active,
      ...(active ? { category: state.reason_code as "design" | "research" } : {}),
      reason_code: state.reason_code,
      ...(Number.isFinite(state.idle_seconds)
        ? { idle_seconds: Math.max(0, Math.min(90, Math.floor(state.idle_seconds!))) }
        : {}),
      billable: this.options.billable,
      note: this.options.note,
    };
  }

  private async run() {
    while (this.requested && (this.mode === "running" || this.mode === "manual")) {
      this.requested = false;
      const generation = this.generation;
      let state: HourlyActivity;
      try {
        state = this.mode === "manual" ? manualState : await this.options.readActivity();
      } catch {
        state = { active: false, reason_code: "unavailable", reason: "Activity detection unavailable" };
      }
      if (generation !== this.generation) continue;
      const evidence = this.evidence(state);
      const key = [evidence.active, evidence.reason_code, evidence.category, evidence.billable].join("/");
      if (this.displayedCode !== state.reason_code) {
        this.displayedCode = state.reason_code;
        this.options.onState?.(state);
      }
      // Scheduling headroom keeps the evidence gap below 30s with bounded probe/transport delays.
      if (key === this.lastKey && this.options.now() - this.lastSentAt < 20000) continue;
      const sentAt = this.options.now();
      try {
        const result = await this.options.sendEvidence(evidence);
        this.lastKey = key;
        this.lastSentAt = sentAt;
        if (result?.capped) {
          this.mode = "ending";
          this.generation++;
          this.options.onLimit?.();
        }
      } catch (error) {
        this.options.onError?.(error);
      }
    }
  }

  tick(): Promise<void> {
    if (this.mode === "ending" || this.mode === "ended") return Promise.resolve();
    this.requested = true;
    if (this.work) return this.work;
    this.work = this.run().finally(() => { this.work = null; });
    return this.work;
  }

  pause(): Promise<void> {
    if (this.mode === "ending" || this.mode === "ended") return Promise.resolve();
    this.mode = "manual";
    this.generation++;
    return this.tick();
  }

  resume(): Promise<void> {
    if (this.mode === "ending" || this.mode === "ended") return Promise.resolve();
    this.mode = "running";
    this.generation++;
    return this.tick();
  }

  stop(): Promise<boolean> {
    if (this.ending) return this.ending;
    this.mode = "ending";
    this.generation++;
    this.requested = false;
    const pending = this.work;
    this.ending = (async () => {
      try { await pending; } catch { /* A failed tick must not prevent the final end. */ }
      const evidence = this.evidence(endState);
      // Retry the identical terminal command once after an uncertain network outcome.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await this.options.sendEvidence(evidence);
          this.mode = "ended";
          this.options.onState?.(endState);
          return true;
        } catch (error) {
          this.options.onError?.(error);
        }
      }
      this.mode = "ended";
      return false;
    })();
    return this.ending;
  }
}
