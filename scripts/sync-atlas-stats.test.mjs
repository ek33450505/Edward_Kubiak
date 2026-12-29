import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { FALLBACK, deriveAtlasStats, isValidRaw, selectSource } from "./sync-atlas-stats.mjs";

// Raw input in the shape the live /api/stats endpoint actually returns —
// fractional megawatts, so the rounding assertions below exercise real rounding
// rather than passing trivially on pre-rounded integers. Pure helper, no network.
const RAW = {
  count: 1231,
  states: 50,
  operationalMw: 26519.439999999995,
  plannedMw: 313507.5,
  underConstructionMw: 107471.2,
};

const FIFTY = (
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT " +
  "NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"
).split(" ");

describe("deriveAtlasStats coverage", () => {
  it("splits 50 states + DC + 4 territories from stateCodes", () => {
    const stateCodes = [...FIFTY, "DC", "GU", "MP", "PR", "VI"];
    const result = deriveAtlasStats({ ...RAW, states: 55, stateCodes });
    expect(result.states).toBe(50);
    expect(result.hasDc).toBe(true);
    expect(result.territories).toBe(4);
    expect(result.jurisdictions).toBe(55);
    expect(result.coverage).toBe("50 states, DC and 4 territories");
  });

  it("omits DC and territories when absent", () => {
    const result = deriveAtlasStats({ ...RAW, states: 48, stateCodes: FIFTY.slice(0, 48) });
    expect(result.states).toBe(48);
    expect(result.hasDc).toBe(false);
    expect(result.territories).toBe(0);
    expect(result.coverage).toBe("48 states");
  });

  it("phrases states + DC without territories", () => {
    const result = deriveAtlasStats({ ...RAW, states: 51, stateCodes: [...FIFTY, "DC"] });
    expect(result.coverage).toBe("50 states and DC");
  });

  it("uses the singular for one territory", () => {
    const result = deriveAtlasStats({ ...RAW, states: 51, stateCodes: [...FIFTY, "PR"] });
    expect(result.territories).toBe(1);
    expect(result.coverage).toBe("50 states and 1 territory");
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["non-array", "AL,AK"],
    ["a different length than states", [...FIFTY, "DC", "GU"]],
  ])("takes the conservative path when stateCodes is %s", (_label, stateCodes) => {
    const result = deriveAtlasStats({ ...RAW, states: 55, stateCodes });
    expect(result.states).toBeNull();
    expect(result.hasDc).toBe(false);
    expect(result.territories).toBe(0);
    expect(result.jurisdictions).toBe(55);
    expect(result.coverage).toBe("55 jurisdictions");
  });
});

describe("deriveAtlasStats", () => {
  it("maps count through unchanged; states is null without consistent stateCodes", () => {
    const result = deriveAtlasStats(RAW);
    expect(result.facilities).toBe(1231);
    expect(result.states).toBeNull();
  });

  it("derives Gw fields rounded to one decimal", () => {
    const result = deriveAtlasStats(RAW);
    expect(result.operationalGw).toBe(26.5);
    expect(result.underConstructionGw).toBe(107.5);
    expect(result.plannedGw).toBe(313.5);
  });

  it("rounds fractional Mw fields to whole numbers", () => {
    const result = deriveAtlasStats(RAW);
    expect(result.operationalMw).toBe(26519);
    expect(result.underConstructionMw).toBe(107471);
    expect(result.plannedMw).toBe(313508);
  });

  it("attaches the static stack/license constants and no version", () => {
    const result = deriveAtlasStats(RAW);
    expect(result).not.toHaveProperty("version");
    expect(result.stack).toBe(
      "Next.js 16 · React 19 · TypeScript · MapLibre GL · Neon Postgres · Drizzle · Vercel",
    );
    expect(result.license).toBe("CC BY 4.0");
  });

  it("ignores edition, even a version the API no longer sends", () => {
    const result = deriveAtlasStats({
      ...RAW,
      edition: { version: "1.30.0", asOf: "2026-11-16T00:00:00.000Z", schemaVersion: 1 },
    });
    expect(result).not.toHaveProperty("version");
    expect(result.stack).toBe(
      "Next.js 16 · React 19 · TypeScript · MapLibre GL · Neon Postgres · Drizzle · Vercel",
    );
    expect(result.license).toBe("CC BY 4.0");
  });
});

const VALID = { ...RAW, states: 55, stateCodes: [...FIFTY, "DC", "GU", "MP", "PR", "VI"] };

describe("isValidRaw", () => {
  it("accepts a well-formed object, with or without stateCodes", () => {
    expect(isValidRaw(VALID)).toBe(true);
    expect(isValidRaw(RAW)).toBe(true);
  });

  it("accepts the static FALLBACK", () => {
    expect(isValidRaw(FALLBACK)).toBe(true);
  });

  it.each([
    ["null", null],
    ["array", []],
    ["states null", { ...VALID, states: null }],
    ["states undefined", { ...VALID, states: undefined }],
    ["states string", { ...VALID, states: "55" }],
    ["states fractional", { ...VALID, states: 54.5 }],
    ["count zero", { ...VALID, count: 0 }],
    ["negative operationalMw", { ...VALID, operationalMw: -1 }],
    ["non-finite plannedMw", { ...VALID, plannedMw: Infinity }],
    ["string underConstructionMw", { ...VALID, underConstructionMw: "1" }],
    ["stateCodes non-array", { ...VALID, stateCodes: "AL" }],
    ["lowercase code", { ...VALID, stateCodes: ["al"] }],
    ["3-letter code", { ...VALID, stateCodes: ["USA"] }],
    ["non-string code", { ...VALID, stateCodes: [12] }],
    ["duplicate code", { ...VALID, stateCodes: VALID.stateCodes.map((c, i) => (i === 1 ? VALID.stateCodes[0] : c)) }],
    ["length mismatch", { ...VALID, stateCodes: VALID.stateCodes.slice(1) }],
  ])("rejects %s", (_label, raw) => {
    expect(isValidRaw(raw)).toBe(false);
  });
});

// The live feed on 2026-12-29: 50 states + DC + GU, PR, VI + 9 provinces and NT.
const PROVINCES = ["AB", "BC", "MB", "NB", "NL", "NS", "ON", "QC", "SK"];
const WITH_CANADA = [...FIFTY, "DC", "GU", "PR", "VI", ...PROVINCES, "NT"];
const CANADA = { ...RAW, states: WITH_CANADA.length, stateCodes: WITH_CANADA };

describe("Canada coverage", () => {
  it("accepts a feed with Canadian province and territory codes", () => {
    expect(isValidRaw(CANADA)).toBe(true);
    expect(selectSource(CANADA, VALID, VALID).source).toBe("canonical");
  });

  it("accepts an unknown but well-formed code", () => {
    expect(isValidRaw({ ...VALID, stateCodes: [...VALID.stateCodes.slice(1), "ZZ"] })).toBe(true);
  });

  it("splits U.S. and Canadian jurisdictions", () => {
    const result = deriveAtlasStats(CANADA);
    expect(result).toMatchObject({
      states: 50,
      hasDc: true,
      territories: 3,
      canadianProvinces: 9,
      canadianTerritories: 1,
      jurisdictions: 64,
      coverage: "50 states, DC, 3 U.S. territories, 9 Canadian provinces and 1 Canadian territory",
    });
  });

  it("uses singular and plural and leaves out zero parts", () => {
    const one = deriveAtlasStats({ ...RAW, states: 52, stateCodes: [...FIFTY, "PR", "ON"] });
    expect(one.coverage).toBe("50 states, 1 U.S. territory and 1 Canadian province");
    const territories = deriveAtlasStats({ ...RAW, states: 52, stateCodes: [...FIFTY, "YT", "NU"] });
    expect(territories.coverage).toBe("50 states and 2 Canadian territories");
  });

  it("reports zero Canadian counts on U.S.-only and conservative input", () => {
    for (const raw of [VALID, RAW]) {
      expect(deriveAtlasStats(raw)).toMatchObject({ canadianProvinces: 0, canadianTerritories: 0 });
    }
  });

  it("takes the conservative path when any code is unknown", () => {
    const result = deriveAtlasStats({ ...RAW, states: 52, stateCodes: [...FIFTY, "DC", "ZZ"] });
    expect(result.states).toBeNull();
    expect(result.coverage).toBe("52 jurisdictions");
  });
});

describe("feed warnings", () => {
  const cleanups = [];
  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()();
  });

  // Runs a throwaway copy of the script against a local server serving `feed`.
  // A null feed points it at a closed port instead.
  async function runSync(feed, githubActions) {
    const server = http.createServer((_req, res) => res.end(JSON.stringify(feed)));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const close = () => new Promise((resolve) => server.close(resolve));
    if (feed === null) await close();
    else cleanups.push(close);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-warn-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, "scripts", "lib"), { recursive: true });
    fs.mkdirSync(path.join(dir, "public"));
    fs.mkdirSync(path.join(dir, "src", "data"), { recursive: true });
    for (const f of ["sync-atlas-stats.mjs", "lib/fetch-json.mjs", "lib/direct-invocation.mjs"]) {
      fs.copyFileSync(path.resolve("scripts", f), path.join(dir, "scripts", f));
    }
    const env = { ...process.env, ATLAS_STATS_URL: url, GITHUB_ACTIONS: githubActions };
    return new Promise((resolve) => {
      execFile(process.execPath, [path.join(dir, "scripts", "sync-atlas-stats.mjs")], { env, timeout: 30000 },
        (_err, stdout, stderr) => resolve({ stdout, stderr }));
    });
  }

  const withUnknown = { ...VALID, stateCodes: [...VALID.stateCodes.slice(2), "YT", "ZZ"] };

  it.each([
    ["a rejected feed", { count: 0 }, "Atlas stats rejected", /failed validation/],
    ["an unreachable feed", null, "Atlas stats unreachable", /canonical unreachable/],
    ["an accepted feed with an unknown code", withUnknown, "Atlas stats unknown codes", /unknown jurisdiction codes?: ZZ\b/],
  ])("warns about %s, as an annotation only on GitHub Actions", async (_label, feed, title, text) => {
    const actions = await runSync(feed, "true");
    const line = actions.stdout.split("\n").find((l) => l.startsWith(`::warning title=${title}::`));
    expect(line).toMatch(text);

    const local = await runSync(feed, "");
    expect(local.stdout + local.stderr).not.toContain("::warning");
    expect(local.stderr).toMatch(text);
  }, 60000);

  it("does not warn about a feed whose codes are all known", async () => {
    const { stdout, stderr } = await runSync(VALID, "true");
    expect(stdout).toContain("using source: canonical");
    expect(stdout + stderr).not.toContain("::warning");
  }, 40000);
});

describe("selectSource", () => {
  const base = { ...VALID, count: 2000 };
  const fb = { ...VALID, count: 1 };

  it("prefers a valid canonical", () => {
    expect(selectSource(VALID, base, fb)).toEqual({ source: "canonical", raw: VALID });
  });

  it("falls to base when canonical is invalid", () => {
    expect(selectSource({ ...VALID, states: null }, base, fb)).toEqual({ source: "base", raw: base });
  });

  it("falls to fallback when canonical and base are invalid", () => {
    expect(selectSource(null, {}, fb)).toEqual({ source: "fallback", raw: fb });
  });

  it.each([
    ["3-letter code among valid ones", { ...VALID, stateCodes: [...VALID.stateCodes.slice(1), "ZZZ"] }],
    ["duplicate code", { ...VALID, stateCodes: VALID.stateCodes.map((c, i) => (i === 1 ? VALID.stateCodes[0] : c)) }],
    ["length mismatch", { ...VALID, stateCodes: VALID.stateCodes.slice(1) }],
  ])("falls to base for canonical with %s", (_label, canonical) => {
    expect(selectSource(canonical, base, fb)).toEqual({ source: "base", raw: base });
  });

  it("never renders null when canonical has null states", () => {
    const { raw } = selectSource({ ...VALID, states: null }, base, fb);
    const derived = deriveAtlasStats(raw);
    expect(derived.coverage).not.toMatch(/null|undefined/);
    expect(derived.coverage).toBe("50 states, DC and 4 territories");
  });
});

describe("deriveAtlasStats unrecognised codes", () => {
  it("takes the conservative path when no code is recognised", () => {
    const result = deriveAtlasStats({ ...RAW, states: 2, stateCodes: ["ZZ", "QQ"] });
    expect(result.states).toBeNull();
    expect(result.coverage).toBe("2 jurisdictions");
  });
});
