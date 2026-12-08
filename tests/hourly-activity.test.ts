import { expect, it } from "vitest";
import { classifyHourlyActivity, researchDomain } from "../server/hourly-activity.js";
const allowed = new Set(["docs.kicad.org"]);

it("classifies design signals without exposing device identifiers", () => {
  const result = classifyHourlyActivity({ bundle: "org.kicad.pcbnew", idleSeconds: 2 }, allowed);
  expect(result).toEqual({
    active: true, category: "design", reason_code: "design", reason: "Approved design activity", idle_seconds: 2,
  });
  expect(JSON.stringify(result)).not.toContain("kicad");
  for (const idleSeconds of [60, 120, 900]) {
    const idle = classifyHourlyActivity({ bundle: "org.kicad.pcbnew", idleSeconds }, allowed);
    expect(idle).toMatchObject({ active: false, reason_code: "idle" });
    expect(idle.idle_seconds).toBe(Math.min(90, idleSeconds));
  }
  for (const idleSeconds of [NaN, Infinity, -1])
    expect(classifyHourlyActivity({ bundle: "org.kicad.pcbnew", idleSeconds }, allowed))
      .toMatchObject({ active: false, reason_code: "unavailable" });
  expect(classifyHourlyActivity({ bundle: null, idleSeconds: 0 }, allowed).reason_code).toBe("unavailable");
  expect(classifyHourlyActivity({ bundle: "com.example.unknown", idleSeconds: 0 }, allowed))
    .toMatchObject({ active: false, reason_code: "outside" });
});

it("distinguishes opted-in research, ordinary browsing and social activity", () => {
  expect(classifyHourlyActivity({ bundle: "com.google.Chrome", idleSeconds: 1, researchHost: "docs.kicad.org" }, allowed))
    .toMatchObject({ active: true, category: "research", reason_code: "research" });
  for (const researchHost of ["example.org", "docs.kicad.org.attacker.example"])
    expect(classifyHourlyActivity({ bundle: "com.google.Chrome", idleSeconds: 1, researchHost }, allowed))
      .toMatchObject({ active: false, reason_code: "outside" });
  for (const researchHost of ["reddit.com", "old.reddit.com", "youtube.com"])
    expect(classifyHourlyActivity({ bundle: "com.google.Chrome", idleSeconds: 1, researchHost }, allowed))
      .toMatchObject({ active: false, reason_code: "social" });
  // No research opt-in means outside scope without a browser URL probe.
  for (const researchHost of [undefined, null, "docs.kicad.org", "reddit.com"])
    expect(classifyHourlyActivity({ bundle: "com.google.Chrome", idleSeconds: 1, researchHost }, new Set()))
      .toMatchObject({ active: false, reason_code: "outside" });
  expect(classifyHourlyActivity({ bundle: "com.google.Chrome", idleSeconds: 1, browserVerified: true, researchHost: null }, allowed))
    .toMatchObject({ active: false, reason_code: "outside" });
});

it("flags missing browser verification separately from unavailable system detection", () => {
  for (const input of [
    { bundle: "com.apple.Safari", idleSeconds: 0, browserVerified: false },
    { bundle: "com.apple.Safari", idleSeconds: 0, researchHost: null },
    { bundle: "com.apple.Safari", idleSeconds: 0, researchHost: "https://private.example/path" },
  ]) {
    const result = classifyHourlyActivity(input, allowed);
    expect(result).toMatchObject({ active: false, reason_code: "unverified" });
    expect(result).not.toHaveProperty("category");
    expect(JSON.stringify(result)).not.toMatch(/Safari|private\.example|https:/);
  }
});

it("normalizes exact engineering domains and rejects social or wildcard opt-ins", () => {
  for (const host of ["https://docs.kicad.org/private", "*.kicad.org", "youtube.com", "old.reddit.com"])
    expect(() => researchDomain(host)).toThrow();
  expect(researchDomain("Docs.KiCad.org.")).toBe("docs.kicad.org");
});

it("holds possible research on engineering and search sites until verified, without sending the domain", () => {
  for (const researchHost of ["www.google.com", "www.digikey.com", "docs.espressif.com"]) {
    const sample = classifyHourlyActivity({bundle:"com.apple.Safari",idleSeconds:1,researchHost},allowed);
    expect(sample).toMatchObject({active:false,reason_code:"unverified"});
    expect(JSON.stringify(sample)).not.toContain(researchHost);
  }
});
