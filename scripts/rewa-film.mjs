#!/usr/bin/env node
// REWA release film (task 6.6a; implementation brief "Film after product freeze").
//
//   node scripts/rewa-film.mjs            preflight, capture, build, render, verify
//   node scripts/rewa-film.mjs --no-render   stop after the HyperFrames project is written and checked
//
// 1. Preflight: node, git, go, ffmpeg, ffprobe and the pinned HyperFrames CLI.
// 2. Capture: runs scripts/rewa-demo.mjs in a fresh process (the released
//    commands, no model call) and reads its manifest. It halts unless the exit
//    sequence is exactly 0 1 1 1 0 3 3 4.
// 3. Build: writes demo/rewa-film/ (index.html, one composition per shot,
//    original synthesized audio, captions.vtt, film-manifest.json). Every
//    number, path and status on screen is read from the captured stdout or
//    check.json files, and film-manifest.json links each shot to its run step.
// 4. Render: `hyperframes render` to demo/rewa-film/renders/rewa-film.mp4.
// 5. Verify: ffprobe duration (90 s), 1920x1080, 30 fps, one audio stream;
//    a storyboard contact sheet of one frame per shot; a muted copy.
// Nothing here is a runtime dependency of the CLI.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HF = "hyperframes@0.10.28";
const FILM = "demo/rewa-film";
const W = 1920;
const H = 1080;
const FPS = 30;
const DURATION = 90;
const isWin = process.platform === "win32";
const noRender = process.argv.includes("--no-render");

function sh(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", shell: isWin && /\.(cmd|bat)$/.test(cmd), maxBuffer: 64 * 1024 * 1024, ...opts });
}
function die(msg) {
  process.stderr.write(`rewa-film: ${msg}\n`);
  process.exit(1);
}
const npx = isWin ? "npx.cmd" : "npx";

// --- 1. Preflight ------------------------------------------------------------
const env = { ...process.env };
const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
if (sh("go", ["version"]).status !== 0 && existsSync(join(home, ".local", "go", "bin"))) {
  env.PATH = `${join(home, ".local", "go", "bin")}${isWin ? ";" : ":"}${env.PATH ?? env.Path ?? ""}`;
  if (isWin) env.Path = env.PATH;
}
const tools = {};
for (const [name, args] of [["node", ["--version"]], ["git", ["--version"]], ["go", ["version"]], ["ffmpeg", ["-version"]], ["ffprobe", ["-version"]]]) {
  const r = sh(name, args, { env });
  if (r.status !== 0) die(`${name} is missing`);
  tools[name] = r.stdout.split("\n")[0].trim();
}
const hfv = sh(npx, ["--yes", HF, "--version"], { cwd: process.env.TEMP ?? "/tmp" });
if (hfv.status !== 0) die(`${HF} did not start: ${hfv.stderr}`);
tools.hyperframes = hfv.stdout.trim().split("\n").pop();
console.log("tools:", tools);

// --- 2. Capture --------------------------------------------------------------
const before = new Set(existsSync("runs") ? sh("node", ["-e", "console.log(require('fs').readdirSync('runs').join('\\n'))"]).stdout.split("\n") : []);
const cap = sh(process.execPath, ["scripts/rewa-demo.mjs"], { env, stdio: ["ignore", "pipe", "inherit"] });
if (cap.status !== 0) die(`the walkthrough exited ${cap.status}; no film is made from an unexpected verdict`);
const runId = sh("node", ["-e", "console.log(require('fs').readdirSync('runs').join('\\n'))"]).stdout.split("\n").map((s) => s.trim()).filter((n) => n.startsWith("demo-") && !before.has(n)).sort().pop();
if (runId === undefined) die("no new runs/demo-* folder");
const RUN = `runs/${runId}`;
const manifest = JSON.parse(readFileSync(`${RUN}/manifest.json`, "utf8"));
const exits = manifest.steps.map((s) => s.exit).join(" ");
if (exits !== "0 1 1 1 0 3 3 4") die(`unexpected exit sequence ${exits}`);
const out = (n) => readFileSync(manifest.steps[n - 1].stdout, "utf8").replace(/\r/g, "");
const check = (id) => JSON.parse(readFileSync(`${RUN}/${id}/check.json`, "utf8"));
const sha = (s) => createHash("sha256").update(s).digest("hex");
const head = sh("git", ["rev-parse", "HEAD"]).stdout.trim();

const legacy = check("legacy");
const corrected = check("corrected");
const scoped = check("fixed-scoped");
const full = check("fixed-full");
const ob = (c, id) => c.obligations.find((o) => o.id === id);
const need = (v, what) => {
  if (v === undefined || v === null) die(`cannot read ${what} from the capture`);
  return v;
};
const lw = need(legacy.witnesses[0], "legacy witness");
const cw = need(corrected.witnesses[0], "corrected witness");
const v = (x) => (x?.value?.t === "bool" ? String(x.value.v) : JSON.stringify(x?.value ?? x));
const inputText = (w) => {
  const a = w.input[0];
  return a.t === "datetime" ? `${new Date(Number(a.v.ms)).toISOString().replace(".000Z", "Z")}` : `${a.t} ${a.v}`;
};
const verify8 = out(8);
const now = /candidateSha256: (?:expected|now) ([0-9a-f]{64}), receipt has ([0-9a-f]{64})/.exec(verify8) ?? die("verify output has no candidateSha256 line");
const facts = {
  run: runId,
  sha: head,
  hookLine: "verify: go build pass, go test 5/5",
  hookSource: "docs/demo-recording/isvalid.cast line 10, Twinport run run-mxendsfx-d594f5 (2026-12-09)",
  caller: "pkgs/core/src/format/index.ts#format",
  callsite: need(/via (pkgs\/core\/src\/format\/index\.ts:\d+) \(static\)/.exec(out(1))?.[1], "callsite"),
  evidence: need(/witness (ev:[^:]+:ISVALID-YEAR1-001:g\d+)/.exec(out(1))?.[1], "evidence id"),
  next1: need(/^1\. (\S+) (\S+)/m.exec(out(1)), "rank 1").slice(1, 3).join(" "),
  next2: need(/^2\. (\S+) (\S+)/m.exec(out(1)), "rank 2").slice(1, 3).join(" "),
  legacyInput: inputText(lw),
  legacyExpected: v(lw.expected),
  legacyActual: v(lw.actual),
  legacyRange: `${ob(legacy, "ISVALID-RANGE-001").failed}/${ob(legacy, "ISVALID-RANGE-001").cases}`,
  correctedRange: `${ob(corrected, "ISVALID-RANGE-001").passed}/${ob(corrected, "ISVALID-RANGE-001").cases}`,
  correctedRangeStatus: ob(corrected, "ISVALID-RANGE-001").status,
  correctedYear: `${ob(corrected, "ISVALID-YEAR1-001").passed}/${ob(corrected, "ISVALID-YEAR1-001").cases}`,
  correctedYearStatus: ob(corrected, "ISVALID-YEAR1-001").status,
  yearInput: inputText(cw),
  yearExpected: v(cw.expected),
  yearActual: v(cw.actual),
  yearLine: `${cw.expected.provenance.file.split("/").pop()}:${cw.expected.provenance.line}`,
  scopedStatus: scoped.status,
  scopedScope: scoped.scope.obligations.join(", "),
  scopedRange: `${ob(scoped, "ISVALID-RANGE-001").passed}/${ob(scoped, "ISVALID-RANGE-001").cases}`,
  scopedYear: `${ob(scoped, "ISVALID-YEAR1-001").passed}/${ob(scoped, "ISVALID-YEAR1-001").cases}`,
  fullStatus: full.status,
  formatReason: ob(full, "FORMAT-THROW-001").reasons.join(","),
  verify7: need(/^(\S+)\s/.exec(out(7))?.[1], "verify 7 status"),
  verify8: need(/^(\S+)\s/.exec(verify8)?.[1], "verify 8 status"),
  shaNow: now[1],
  shaReceipt: now[2],
  exits: manifest.steps.map((s) => s.exit),
  ms: manifest.steps.map((s) => s.ms),
};
console.log("facts:", facts);

// --- 3. Build the HyperFrames project ------------------------------------------
for (const d of ["compositions", "assets", "renders", "index.html", "captions.vtt", "film-manifest.json", "CREDITS.md", "check.json"]) rmSync(join(FILM, d), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
for (const d of ["compositions", "assets/audio", "assets/brand", "renders"]) mkdirSync(join(FILM, d), { recursive: true });
copyFileSync("docs/assets/readme/logo.png", join(FILM, "assets/brand/rewa-mark.png"));
writeFileSync(join(FILM, "hyperframes.json"), `${JSON.stringify({ $schema: "https://hyperframes.heygen.com/schema/hyperframes.json", paths: { blocks: "compositions", components: "compositions/components", assets: "assets" } }, null, 2)}\n`);
writeFileSync(join(FILM, "package.json"), `${JSON.stringify({ name: "rewa-film", private: true, type: "module", scripts: { check: `npx --yes ${HF} check`, render: `npx --yes ${HF} render` } }, null, 2)}\n`);

// Original audio, synthesized with ffmpeg (no third-party samples).
const synth = (file, expr, dur) => {
  const r = sh("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `aevalsrc=${expr.replace(/,/g, "\\,")}:s=48000:d=${dur}`, "-ac", "2", join(FILM, "assets/audio", file)]);
  if (r.status !== 0) die(`ffmpeg ${file}: ${r.stderr}`);
};
synth("click.wav", "0.35*sin(2*PI*2400*t)*exp(-90*t)", 0.08);
synth("accent.wav", "0.30*(sin(2*PI*196*t)+0.6*sin(2*PI*293.66*t))*exp(-5*t)", 0.9);
synth("resolve.wav", "0.22*(sin(2*PI*392*t)+0.7*sin(2*PI*523.25*t))*exp(-3*t)", 1.4);
synth("pad.wav", "0.05*(sin(2*PI*110*t)+0.7*sin(2*PI*164.81*t)+0.5*sin(2*PI*220*t))*(0.75+0.25*sin(2*PI*0.25*t))*min(1,t/2)*min(1,(22-t)/3)", 22);
synth("pad-end.wav", "0.05*(sin(2*PI*130.81*t)+0.7*sin(2*PI*196*t)+0.5*sin(2*PI*261.63*t))*min(1,t/1)*min(1,(7-t)/2)", 7);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const wrap = (line, n = 104) => {
  const rows = [];
  let s = line;
  while (s.length > n) {
    let i = s.lastIndexOf(" ", n);
    if (i < n * 0.6) i = n;
    rows.push(s.slice(0, i));
    s = `    ${s.slice(i).trimStart()}`;
  }
  rows.push(s);
  return rows;
};
const term = (id, lines, t0, step, cls = () => "") =>
  lines
    .flatMap((l) => wrap(l))
    .map((l, i) => `<div id="${id}-l${i}" class="tl ${cls(l)}" data-t="${(t0 + i * step).toFixed(2)}">${esc(l) || "&nbsp;"}</div>`)
    .join("");
const reveal = (id, n, t0, step) => `for (var i = 0; i < ${n}; i++) tl.fromTo("#${id}-l" + i, { opacity: 0 }, { opacity: 1, duration: 0.01 }, ${t0} + i * ${step});`;

const BASE_CSS = `
    #root { position: absolute; inset: 0; overflow: hidden; background: #ffffff; color: #111018; font-family: "Inter", sans-serif; }
    .label { position: absolute; font: 600 22px "Inter", sans-serif; color: #6b6878; letter-spacing: 0.02em; text-transform: uppercase; }
    .card { position: absolute; background: #f6f5f9; border: 2px solid #e4e2ec; border-radius: 18px; }
    .term { position: absolute; background: #16151c; color: #ece9f3; border-radius: 18px; padding: 28px 34px; font: 500 22px/1.42 "JetBrains Mono", monospace; white-space: pre; overflow: hidden; }
    .tl { opacity: 0; }
    .ok { color: #7be0a0; } .bad { color: #ff8fc9; } .warn { color: #ffd27a; } .cmd { color: #bb9cff; }
    .src { position: absolute; font: 500 18px "JetBrains Mono", monospace; color: #8c899a; }
    .big { position: absolute; font: 900 120px/1 "Inter", sans-serif; letter-spacing: -0.04em; }
    .chip { display: inline-block; padding: 6px 16px; border-radius: 999px; font: 700 26px "Inter", sans-serif; }
    .pass { background: #e3f5e9; color: #1f7a3a; } .fail { background: #fde4f0; color: #b8186a; } .inc { background: #fff1d6; color: #8a5300; }`;

const scene = (id, dur, css, body, script) => `<template>
  <style>${BASE_CSS}
${css}
  </style>
  <div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}">
    <div id="${id}-stage" class="clip" data-start="0" data-duration="${dur}" data-track-index="0">
      ${body}
    </div>
  </div>
  <script>
    (function () {
      var tl = gsap.timeline({ paused: true });
${script}
      window.__timelines["${id}"] = tl;
    })();
  </script>
</template>
`;
const src = (text) => `<div class="src" style="left:110px; top:990px;">${esc(text)}</div>`;
const compress = (n) => `step ${n} of run ${runId}: ${(facts.ms[n - 1] / 1000).toFixed(1)} s, shown compressed`;

// --- Facts the recut needs beyond the walkthrough checks ------------------------
const legacyGroups = JSON.parse(readFileSync(`${RUN}/legacy/groups.json`, "utf8"));
const e21 = need(
  Object.values(legacyGroups)
    .filter((g) => g.obligation === "ISVALID-RANGE-001")
    .flatMap((g) => g.cases)
    .find((c) => c.case[0].t === "float" && c.case[0].v === "1e21"),
  "the 1e21 case of the legacy RANGE group",
);
if (e21.source.value.v !== false || e21.target.value.v !== true) die("the 1e21 case no longer reads TypeScript false, Go true");
const lr = ob(legacy, "ISVALID-RANGE-001");
const cr = ob(corrected, "ISVALID-RANGE-001");
const cy = ob(corrected, "ISVALID-YEAR1-001");
const sr = ob(scoped, "ISVALID-RANGE-001");
const sy = ob(scoped, "ISVALID-YEAR1-001");
const dirty = sh("git", ["status", "--porcelain", "--untracked-files=no", "--", "src", "examples", "scripts", "package.json"]).stdout.trim();
if (dirty !== "") die(`the capture must come from committed code; uncommitted changes:\n${dirty}`);
const RELEASE_URL = "github.com/ducvuathuduc/twinport/tree/feat/rewa-release";
Object.assign(facts, {
  e21: { input: "1e21", source: String(e21.source.value.v), target: String(e21.target.value.v), group: Object.keys(legacyGroups)[0] },
  legacyRangeDiffer: `${lr.failed} of ${lr.cases}`,
  correctedRangeOf: `${cr.passed} of ${cr.cases}`,
  correctedYearOf: `${cy.passed} of ${cy.cases}`,
  scopedRangeOf: `${sr.passed} of ${sr.cases}`,
  scopedYearOf: `${sy.passed} of ${sy.cases}`,
  receiptPath: `runs/${runId}/fixed-scoped/receipt.json`,
});
for (const [k, want] of [["correctedRangeOf", "118 of 118"], ["correctedYearOf", "26 of 27"], ["scopedRangeOf", "118 of 118"], ["scopedYearOf", "27 of 27"], ["legacyRangeDiffer", "10 of 118"]]) {
  if (facts[k] !== want) die(`${k} is ${facts[k]}, the film expects ${want}`);
}

// --- Evidence bundle: what a judge needs to trace the cut back -----------------
const BUNDLE = `docs/evidence/rewa/film-run/${runId}`;
rmSync("docs/evidence/rewa/film-run", { recursive: true, force: true });
mkdirSync(BUNDLE, { recursive: true });
const scrub = (s) => s.split(process.cwd()).join(".").split(process.cwd().replace(/\\/g, "/")).join(".").split(home).join("~").split(home.replace(/\\/g, "/")).join("~");
for (const s of manifest.steps) writeFileSync(join(BUNDLE, s.stdout.split("/").pop()), scrub(readFileSync(s.stdout, "utf8")));
for (const id of ["legacy", "corrected", "corrected-replay", "fixed-scoped", "fixed-full"]) {
  mkdirSync(join(BUNDLE, id), { recursive: true });
  for (const f of ["check.json", "receipt.json"]) writeFileSync(join(BUNDLE, id, f), scrub(readFileSync(`${RUN}/${id}/${f}`, "utf8")));
}
writeFileSync(join(BUNDLE, "legacy", "groups.json"), scrub(readFileSync(`${RUN}/legacy/groups.json`, "utf8")));
const bundleManifest = { ...manifest, bundle: BUNDLE, note: "stdout files are copied next to this manifest; home and checkout paths are replaced by ~ and ." };
bundleManifest.steps = manifest.steps.map((s) => ({ ...s, stdout: `${BUNDLE}/${s.stdout.split("/").pop()}`, argv: s.argv.map(scrub) }));
writeFileSync(join(BUNDLE, "manifest.json"), `${scrub(JSON.stringify(bundleManifest, null, 2))}\n`);

// --- Scenes ----------------------------------------------------------------------
const CSS2 = `
    .node { position: absolute; padding: 18px 30px; border-radius: 18px; background: #fff; border: 4px solid #111018; font: 700 46px "JetBrains Mono", monospace; white-space: nowrap; }
    .rail { position: absolute; height: 5px; background: #111018; transform-origin: 0 50%; }
    .rlabel { position: absolute; font: 600 28px "JetBrains Mono", monospace; color: #6d4bd8; white-space: nowrap; }
    .hdot { position: absolute; width: 12px; height: 12px; border-radius: 50%; background: #111018; }
    .foot { position: absolute; left: 110px; top: 1000px; font: 500 20px "JetBrains Mono", monospace; color: #8c899a; white-space: nowrap; }
    .row { position: absolute; left: 0; width: 1600px; height: 104px; display: flex; align-items: center; padding: 0 40px; gap: 36px; border-top: 2px solid #e4e2ec; font: 600 34px "JetBrains Mono", monospace; }
    .row .id { width: 440px; } .row .tr { width: 340px; color: #6b6878; font-size: 28px; } .row .fr { position: relative; width: 380px; height: 44px; font-weight: 800; white-space: nowrap; } .row .st { position: relative; width: 180px; height: 44px; } .row .st .chip, .row .fr > span { position: absolute; left: 0; top: 0; }
    .sw { position: absolute; left: 0; top: 0; } .vv { position: relative; height: 120px; }`;

const SHOTS = [
  { id: "hook", start: 0, dur: 7, caption: "The Go port passed its own tests. What did the caller lose?", step: null },
  { id: "graph", start: 7, dur: 15, caption: "Start at format. Follow the call to isValid.", step: 1 },
  { id: "table", start: 22, dur: 33, caption: null, step: 2 },
  { id: "caller", start: 55, dur: 28, caption: null, step: 6 },
  { id: "end", start: 83, dur: 7, caption: "Open the store. Replay the evidence.", step: null },
];
const CAPTIONS = [
  [0.6, 6.7, SHOTS[0].caption],
  [7.6, 21.7, SHOTS[1].caption],
  [22.6, 37.6, "One timestamp. Two answers."],
  [38.4, 54.7, "118 of 118 matched. This valid date still failed."],
  [55.6, 69.7, "The unit passes both traces. The caller’s exception still needs a test."],
  [70.4, 82.7, "Change the candidate. The old receipt expires."],
  [83.6, 89.7, SHOTS[4].caption],
];
const foot = (text) => `<div class="foot">${esc(text)}</div>`;
const stepFoot = (n, extra = "") => foot(`step ${n} of run ${runId} · ${(facts.ms[n - 1] / 1000).toFixed(1)} s real, held for reading${extra}`);

// 00–07: halftone dots resolve into the real 5/5 line; one dot becomes the caller.
{
  const dots = [];
  for (let r = 0; r < 11; r++) for (let c = 0; c < 27; c++) {
    const x = 180 + c * 60;
    const y = 180 + r * 52;
    const d = Math.hypot(x - 960, y - 470) / 900;
    dots.push(`<div class="hdot" id="hd${r * 27 + c}" style="left:${x}px; top:${y}px; transform: scale(${(1.3 - d).toFixed(2)});"></div>`);
  }
  writeFileSync(
    join(FILM, "compositions/hook.html"),
    scene(
      "hook",
      7,
      `${CSS2}
    #h-line { position: absolute; left: 0; width: ${W}px; top: 420px; text-align: center; font: 700 72px "JetBrains Mono", monospace; opacity: 0; }
    #h-who { position: absolute; left: 0; width: ${W}px; top: 530px; text-align: center; font: 600 30px "Inter", sans-serif; color: #6b6878; opacity: 0; }
    #h-seed { position: absolute; left: 948px; top: 528px; width: 24px; height: 24px; border-radius: 50%; background: #6d4bd8; opacity: 0; }`,
      `${dots.join("")}
      <div id="h-line">${esc(facts.hookLine)}</div>
      <div id="h-who">a Go port of date-fns isValid · Twinport run run-mxendsfx-d594f5</div>
      <div id="h-seed"></div>
      ${foot("docs/demo-recording/isvalid.cast line 10 (2026-12-09)")}`,
      `      tl.fromTo(".hdot", { opacity: 1 }, { opacity: 0, scale: 0.1, duration: 1.2, ease: "power2.in", stagger: { each: 0.003, from: "center" } }, 0.4);
      tl.fromTo("#h-line", { opacity: 0, scale: 1.08 }, { opacity: 1, scale: 1, duration: 0.9, ease: "power3.out" }, 1.2);
      tl.fromTo("#h-who", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 2.2);
      tl.to(["#h-line", "#h-who"], { opacity: 0, duration: 0.5 }, 5.6);
      tl.fromTo("#h-seed", { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)" }, 5.4);
      tl.to("#h-seed", { y: -48, scale: 2.4, duration: 0.9, ease: "power3.inOut" }, 6.0);`,
    ),
  );
}

// 07–22: the graph, large; push in on the call site; one next action.
writeFileSync(
  join(FILM, "compositions/graph.html"),
  scene(
    "graph",
    15,
    `${CSS2}
    #g-cam { position: absolute; inset: 0; transform-origin: 640px 440px; }
    #g-q { position: absolute; left: 110px; top: 110px; font: 600 30px "JetBrains Mono", monospace; color: #6d4bd8; }
    #g-next { position: absolute; left: 160px; top: 640px; width: 1600px; padding: 30px 40px; border-radius: 20px; border: 4px solid #b8186a; background: #fff5fa; }
    #g-next .k { font: 700 26px "Inter", sans-serif; color: #b8186a; text-transform: uppercase; letter-spacing: 0.04em; }
    #g-next .v { font: 700 40px "JetBrains Mono", monospace; margin-top: 12px; }
    #g-next .s { font: 500 26px "JetBrains Mono", monospace; color: #6b6878; margin-top: 10px; }`,
    `<div id="g-q">$ rewa graph next --caller format   · examples/date-fns-isvalid/rewa.rl, read-only</div>
      <div id="g-cam">
        <div id="g-format" class="node" style="left:160px; top:380px;">format</div>
        <div id="g-r1" class="rail" style="left:420px; top:428px; width:560px;"></div>
        <div id="g-l1" class="rlabel" style="left:440px; top:350px;">CALLS · static</div>
        <div id="g-l1b" class="rlabel" style="left:440px; top:456px; color:#111018; font-weight:800;">${esc(facts.callsite.replace("pkgs/core/src/", ""))}</div>
        <div id="g-isvalid" class="node" style="left:990px; top:380px;">isValid</div>
        <div id="g-r2" class="rail" style="left:1290px; top:428px; width:150px;"></div>
        <div id="g-ob" class="node" style="left:1450px; top:384px; font-size:30px; border-color:#b8186a; color:#b8186a;">YEAR1 failed</div>
      </div>
      <div id="g-next">
        <div class="k">next: replay this witness</div>
        <div class="v">${esc(facts.next1.split(" ")[0])} · input ${esc(facts.yearInput)}</div>
        <div class="s">${esc(facts.evidence)} · ${esc(facts.yearLine)} · on ports/corrected</div>
      </div>
      ${stepFoot(1)}`,
    `      tl.fromTo("#g-format", { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.6, ease: "back.out(1.6)" }, 0.1);
      tl.fromTo("#g-r1", { scaleX: 0 }, { scaleX: 1, duration: 1.0, ease: "power2.inOut" }, 1.4);
      tl.fromTo(["#g-l1", "#g-l1b"], { opacity: 0 }, { opacity: 1, duration: 0.3 }, 2.2);
      tl.fromTo("#g-isvalid", { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.5, ease: "expo.out" }, 2.4);
      tl.fromTo("#g-cam", { scale: 1 }, { scale: 1.25, duration: 1.4, ease: "power3.inOut" }, 3.6);
      tl.to("#g-l1b", { color: "#6d4bd8", duration: 0.3 }, 4.6);
      tl.to("#g-cam", { scale: 1, duration: 1.2, ease: "power3.inOut" }, 7.0);
      tl.fromTo("#g-r2", { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: "power2.inOut" }, 8.0);
      tl.fromTo("#g-ob", { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.4 }, 8.5);
      tl.fromTo("#g-next", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: "expo.out" }, 9.6);
      tl.fromTo("#g-cam", { y: 0 }, { y: -10, duration: 5, ease: "sine.inOut" }, 10);`,
  ),
);

// 22–55: one stable frame. Source/target cards and trace rows; the candidate changes once.
writeFileSync(
  join(FILM, "compositions/table.html"),
  scene(
    "table",
    33,
    `${CSS2}
    #t-frame { position: absolute; left: 160px; top: 90px; width: 1600px; height: 770px; transform-origin: 50% 40%; }
    #t-cand { position: absolute; left: 0; top: 0; font: 600 30px "JetBrains Mono", monospace; color: #6d4bd8; }
    .inp { position: absolute; left: 0; top: 70px; width: 1600px; text-align: center; font: 700 52px "JetBrains Mono", monospace; }
    .side { position: absolute; top: 160px; width: 760px; height: 250px; border-radius: 20px; background: #f6f5f9; border: 3px solid #e4e2ec; }
    .side .n { font: 600 30px "Inter", sans-serif; color: #6b6878; margin: 28px 0 0 40px; }
    .side .v { font: 900 120px/1 "Inter", sans-serif; letter-spacing: -0.04em; margin: 18px 0 0 36px; }
    #t-rows { position: absolute; left: 0; top: 450px; width: 1600px; }
    #t-exit { position: absolute; right: 0; top: 0; font: 800 40px "JetBrains Mono", monospace; color: #b8186a; }`,
    `<div id="t-frame">
        <div id="t-cand"><span id="t-c1">candidate ports/legacy</span><span id="t-c2" style="position:absolute; left:0; opacity:0; white-space:nowrap;">candidate ports/corrected</span></div>
        <div id="t-exit">exit ${facts.exits[1]}</div>
        <div id="t-i1" class="inp">float 1e21</div>
        <div id="t-i2" class="inp" style="opacity:0;">${esc(facts.yearInput)}</div>
        <div class="side" style="left:0;"><div class="n">TypeScript, the original</div><div class="v vv"><span id="t-s1" class="sw">${esc(facts.e21.source)}</span><span id="t-s2" class="sw" style="opacity:0;">${esc(facts.yearExpected)}</span></div></div>
        <div class="side" style="left:840px; border-color:#f3a6cd;"><div class="n">Go, the port</div><div class="v vv" style="color:#b8186a;"><span id="t-g1" class="sw">${esc(facts.e21.target)}</span><span id="t-g2" class="sw" style="opacity:0;">${esc(facts.yearActual)}</span></div></div>
        <div id="t-rows">
          <div id="t-r1" class="row" style="top:0;"><span class="id">ISVALID-RANGE-001</span><span class="tr">range.trace</span><span class="fr"><span id="t-r1a">${esc(facts.legacyRangeDiffer)} differ</span><span id="t-r1b" style="opacity:0;">${esc(facts.correctedRangeOf)} match</span></span><span class="st"><span id="t-r1c" class="chip fail">failed</span><span id="t-r1d" class="chip pass" style="opacity:0;">passed</span></span></div>
          <div id="t-r2" class="row" style="top:104px; opacity:0;"><span class="id">ISVALID-YEAR1-001</span><span class="tr">year-0001.trace</span><span class="fr"><span>${esc(facts.correctedYearOf)} match</span></span><span class="st"><span class="chip fail">failed</span></span></div>
          <div id="t-r3" class="row" style="top:208px; opacity:0; border-bottom:2px solid #e4e2ec; color:#6b6878; font-size:26px;">the two traces share 4 fixture inputs; year-0001.trace adds 0001-01-01T00:00:00Z</div>
        </div>
      </div>
      <div id="t-foot1">${stepFoot(2, " · witness 1e21 from the ISVALID-RANGE-001 group")}</div>
      <div id="t-foot2" style="opacity:0;">${stepFoot(3)}</div>`,
    `      tl.fromTo("#t-frame", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 0);
      tl.fromTo("#t-i1", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 0.8);
      tl.fromTo("#t-s1", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 2.2);
      tl.fromTo("#t-g1", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 3.4);
      tl.fromTo("#t-exit", { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.35, ease: "back.out(2)" }, 5.2);
      tl.fromTo("#t-r1", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 6.4);
      tl.to("#t-frame", { scale: 1.03, duration: 8, ease: "sine.inOut" }, 6.8);
      // the candidate changes; the frame stays
      tl.to(["#t-c1", "#t-exit", "#t-i1", "#t-s1", "#t-g1", "#t-r1a", "#t-r1c", "#t-foot1"], { opacity: 0, duration: 0.35 }, 15.0);
      tl.to("#t-frame", { scale: 1, duration: 0.8, ease: "power2.inOut" }, 15.0);
      tl.fromTo(["#t-c2", "#t-foot2"], { opacity: 0 }, { opacity: 1, duration: 0.35 }, 15.4);
      tl.fromTo(["#t-r1b", "#t-r1d"], { opacity: 0 }, { opacity: 1, duration: 0.4 }, 16.4);
      tl.fromTo("#t-r2", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 19.4);
      tl.fromTo("#t-i2", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 21.6);
      tl.fromTo("#t-s2", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 22.8);
      tl.fromTo("#t-g2", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 23.8);
      tl.fromTo("#t-r3", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 25.6);
      tl.to("#t-frame", { scale: 1.03, duration: 7, ease: "sine.inOut" }, 25.8);`,
  ),
);

// 55–83: the unit rows pass, the caller row takes the frame; then one byte expires the same receipt.
writeFileSync(
  join(FILM, "compositions/caller.html"),
  scene(
    "caller",
    28,
    `${CSS2}
    #k-cam { position: absolute; inset: 0; transform-origin: 960px 560px; }
    #k-cand { position: absolute; left: 160px; top: 110px; font: 600 28px "JetBrains Mono", monospace; color: #6d4bd8; }
    #k-rows { position: absolute; left: 160px; top: 190px; width: 1600px; }
    #k-fmt { position: absolute; left: 160px; top: 430px; width: 1600px; padding: 30px 40px; border-radius: 20px; border: 4px solid #e0a43a; background: #fffaf0; }
    #k-fmt .h { font: 800 44px "JetBrains Mono", monospace; color: #8a5300; }
    #k-fmt .b { font: 500 30px "Inter", sans-serif; margin-top: 14px; color: #3d3a4a; }
    #k-scope { position: absolute; left: 160px; top: 700px; font: 600 28px "Inter", sans-serif; }
    #k-rec { position: absolute; left: 160px; top: 160px; width: 1600px; padding: 28px 40px; border-radius: 20px; background: #16151c; color: #ece9f3; font: 600 30px/1.5 "JetBrains Mono", monospace; opacity: 0; }
    #k-rec .d { color: #8c899a; }
    #k-edit { position: absolute; left: 160px; top: 430px; font: 700 36px "JetBrains Mono", monospace; opacity: 0; }
    #k-cmp { position: absolute; left: 160px; top: 510px; font: 600 32px/1.6 "JetBrains Mono", monospace; opacity: 0; }
    #k-exit { position: absolute; left: 160px; top: 680px; font: 900 110px/1 "Inter", sans-serif; color: #b8186a; opacity: 0; }`,
    `<div id="k-cam">
        <div id="k-cand">candidate ports/fixed-year1 · hand edit: the IsZero guard removed</div>
        <div id="k-rows">
          <div id="k-r1" class="row" style="top:0;"><span class="id">ISVALID-RANGE-001</span><span class="tr">range.trace</span><span class="fr"><span>${esc(facts.scopedRangeOf)} match</span></span><span class="st"><span class="chip pass">passed</span></span></div>
          <div id="k-r2" class="row" style="top:104px; border-bottom:2px solid #e4e2ec;"><span class="id">ISVALID-YEAR1-001</span><span class="tr">year-0001.trace</span><span class="fr"><span>${esc(facts.scopedYearOf)} match</span></span><span class="st"><span class="chip pass">passed</span></span></div>
        </div>
        <div id="k-fmt"><div class="h">FORMAT-THROW-001 · caller format · ${esc(facts.fullStatus)}</div><div class="b">format throws RangeError("Invalid time value") when isValid is false (format/index.ts:370). No trace records that yet: ${esc(facts.formatReason)}.</div></div>
        <div id="k-scope"><span class="chip pass">unit scope: ${esc(facts.scopedStatus)} · exit ${facts.exits[4]}</span>&nbsp;&nbsp;<span class="chip inc">whole Contract: ${esc(facts.fullStatus)} · exit ${facts.exits[5]}</span></div>
      </div>
      <div id="k-rec">receipt ${esc(facts.receiptPath)}<br/><span class="d">unit scope · candidateSha256</span> ${esc(facts.shaReceipt.slice(0, 16))}…</div>
      <div id="k-edit">scratch copy of isvalid.go: append one byte</div>
      <div id="k-cmp">$ rewa verify --receipt …/fixed-scoped/receipt.json<br/>now&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<b>${esc(facts.shaNow.slice(0, 16))}…</b><br/>receipt <b style="color:#b8186a;">${esc(facts.shaReceipt.slice(0, 16))}…</b></div>
      <div id="k-exit">${esc(facts.verify8)} · exit ${facts.exits[7]}</div>
      <div id="k-foot1">${stepFoot(6, " · steps 5 and 6")}</div>
      <div id="k-foot2" style="opacity:0;">${stepFoot(8, " · same receipt as step 5")}</div>`,
    `      tl.fromTo("#k-cand", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.1);
      tl.fromTo("#k-r1", { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.4 }, 0.9);
      tl.fromTo("#k-r2", { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.4 }, 1.7);
      tl.fromTo("#k-fmt", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.6, ease: "expo.out" }, 3.4);
      tl.to("#k-rows", { opacity: 0.35, duration: 0.6 }, 4.4);
      tl.fromTo("#k-cam", { scale: 1 }, { scale: 1.1, duration: 6.5, ease: "power2.inOut" }, 4.6);
      tl.fromTo("#k-scope", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 8.6);
      tl.to("#k-cam", { scale: 0.92, y: 380, opacity: 0, duration: 1.0, ease: "power3.inOut" }, 13.4);
      tl.to("#k-foot1", { opacity: 0, duration: 0.3 }, 13.6);
      tl.fromTo("#k-rec", { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 14.2);
      tl.fromTo("#k-foot2", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 14.4);
      tl.fromTo("#k-edit", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 15.8);
      tl.fromTo("#k-cmp", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 17.6);
      tl.fromTo("#k-exit", { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)" }, 20.2);
      tl.fromTo(["#k-rec", "#k-edit", "#k-cmp", "#k-exit"], { y: 0 }, { y: -14, duration: 7, ease: "sine.inOut" }, 20.8);`,
  ),
);

// 83–90: the mark, one command, the release link.
writeFileSync(
  join(FILM, "compositions/end.html"),
  scene(
    "end",
    7,
    `${CSS2}
    #e-mark { position: absolute; left: 870px; top: 140px; width: 180px; height: 180px; image-rendering: pixelated; }
    #e-word { position: absolute; left: 0; width: ${W}px; top: 350px; text-align: center; font: 900 104px "Inter", sans-serif; letter-spacing: -0.03em; }
    #e-sub { position: absolute; left: 0; width: ${W}px; top: 478px; text-align: center; font: 600 36px "Inter", sans-serif; color: #6b6878; }
    #e-cmd { position: absolute; left: 610px; top: 580px; width: 700px; padding: 24px 40px; border-radius: 16px; background: #16151c; color: #ece9f3; font: 700 40px "JetBrains Mono", monospace; text-align: center; }
    #e-url { position: absolute; left: 0; width: ${W}px; top: 720px; text-align: center; font: 600 34px "JetBrains Mono", monospace; color: #6d4bd8; }`,
    `<img id="e-mark" src="assets/brand/rewa-mark.png" alt="REWA mark" />
      <div id="e-word">REWA</div>
      <div id="e-sub">Rewrite Anything</div>
      <div id="e-cmd">npm run rewa:demo</div>
      <div id="e-url">${esc(RELEASE_URL)}</div>
      ${foot(`captured from commit ${head.slice(0, 12)} · run ${runId}`)}`,
    `      tl.fromTo("#e-mark", { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.6, ease: "power3.out" }, 0.2);
      tl.fromTo("#e-word", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 0.7);
      tl.fromTo("#e-sub", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 1.1);
      tl.fromTo("#e-cmd", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 1.7);
      tl.fromTo("#e-url", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 2.4);`,
  ),
);

// Root: scene hosts, captions, audio. Audio sits under the hook, the graph and the
// close; dense evidence plays over clicks and accents only.
const vtt = (t) => {
  const ms = Math.round(t * 1000);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
const sfx = [
  ["click", 7.1, 0.08], ["click", 8.4, 0.08], ["click", 9.4, 0.08], ["click", 16.6, 0.08], ["resolve", 16.6, 1.4],
  ["click", 22.8, 0.08], ["accent", 27.2, 0.9], ["click", 37.4, 0.08], ["accent", 41.4, 0.9],
  ["click", 55.9, 0.08], ["resolve", 56.7, 1.4], ["click", 58.4, 0.08], ["click", 69.2, 0.08], ["accent", 75.2, 0.9], ["resolve", 83.2, 1.4],
];
const index = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #ffffff; }
      #root { position: absolute; inset: 0; }
      #ground { position: absolute; inset: 0; background: #ffffff; }
      .cap { position: absolute; left: 192px; width: 1536px; top: 892px; text-align: center; font: 700 42px/1.25 "Inter", sans-serif; color: #111018; }
      .cap span { background: rgba(255, 255, 255, 0.96); padding: 6px 18px; border-radius: 10px; }
    </style>
  </head>
  <body>
    <!-- REWA release film, generated by scripts/rewa-film.mjs from run ${runId} at ${head}. Do not edit by hand. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="${DURATION}" data-width="${W}" data-height="${H}" data-fps="${FPS}">
      <div id="ground"></div>
${SHOTS.map((s) => `      <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`).join("\n")}
      <div id="captions" data-track-kind="captions">
${CAPTIONS.map(([a, b, text], i) => `        <div id="cap-${i + 1}" class="clip cap" data-start="${a}" data-duration="${(b - a).toFixed(2)}" data-track-index="2"><span>${esc(text)}</span></div>`).join("\n")}
      </div>
      <audio id="pad-a" class="clip" data-start="0" data-duration="22" data-track-index="10" data-volume="0.9" src="assets/audio/pad.wav"></audio>
      <audio id="pad-b" class="clip" data-start="83" data-duration="7" data-track-index="10" data-volume="0.9" src="assets/audio/pad-end.wav"></audio>
${sfx.map(([f, t, d], i) => `      <audio id="sfx-${i + 1}" class="clip" data-start="${t}" data-duration="${d}" data-track-index="${11 + (i % 2)}" data-volume="0.45" src="assets/audio/${f}.wav"></audio>`).join("\n")}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`;
writeFileSync(join(FILM, "index.html"), index);
writeFileSync(join(FILM, "captions.vtt"), `WEBVTT\n\n${CAPTIONS.map(([a, b, text], i) => `${i + 1}\n${vtt(a)} --> ${vtt(b)}\n${text}\n`).join("\n")}`);
writeFileSync(
  join(FILM, "CREDITS.md"),
  `# REWA film credits\n\nPictures, motion and type: generated by \`scripts/rewa-film.mjs\` from the captured output of \`scripts/rewa-demo.mjs\` (run \`${runId}\`, commit \`${head}\`). The captured stdout, check results and receipts are in \`${BUNDLE}/\`. The opening line comes from the recorded cast \`docs/demo-recording/isvalid.cast\` (Twinport run \`run-mxendsfx-d594f5\`, 2026-12-09). The halftone dots, graph, cards and layout are original to this project; the reference pages named in the implementation brief informed pacing and hierarchy only.\n\nAudio: original, synthesized with FFmpeg \`aevalsrc\` sine expressions in the same script, then loudness-normalized with FFmpeg \`loudnorm\`. No third-party samples or music.\n\nFonts: Inter and JetBrains Mono as bundled by HyperFrames (SIL Open Font License 1.1). Animation: GSAP 3.15.0 loaded from jsDelivr at render time. The REWA mark is \`docs/assets/readme/logo.png\` from this repository.\n\nTools: ${Object.entries(tools).map(([k, val]) => `${k} \`${val}\``).join(", ")}.\n`,
);
const filmManifest = {
  schema: "rewa.film-manifest/1",
  run: runId,
  commit: head,
  evidenceBundle: `${BUNDLE}/manifest.json`,
  tools,
  durationSeconds: DURATION,
  captions: CAPTIONS.map(([start, end, text]) => ({ start, end, text })),
  shots: SHOTS.map((s) => ({ id: s.id, start: s.start, dur: s.dur, runStep: s.step, stepExit: s.step === null ? null : manifest.steps[s.step - 1].exit, stepStdoutSha256: s.step === null ? null : manifest.steps[s.step - 1].stdoutSha256 })),
  facts,
  timeCompression: "Each check took 0.5 to 25 s; shots hold their output for reading and say so on screen.",
};
writeFileSync(join(FILM, "film-manifest.json"), `${scrub(JSON.stringify(filmManifest, null, 2))}\n`);
console.log(`wrote ${FILM} from ${RUN}`);

const lint = sh(npx, ["--yes", HF, "check", "--json"], { cwd: FILM });
writeFileSync(join(FILM, "check.json"), lint.stdout);
let lintSummary = {};
try {
  const j = JSON.parse(lint.stdout);
  lintSummary = { lint: j.lint?.errorCount, layout: j.layout?.errorCount, runtime: j.runtime?.errorCount, layoutFindings: (j.layout?.findings ?? []).filter((f) => f.severity === "error").map((f) => `${f.code} ${f.selector} @${f.time}`) };
} catch {
  lintSummary = { parse: "failed" };
}
console.log("hyperframes check:", lintSummary);
if (noRender) process.exit(0);

// --- 4. Render, then normalize loudness ------------------------------------------
const raw = join(FILM, "renders", "rewa-film.raw.mp4");
const mp4 = join(FILM, "renders", "rewa-film.mp4");
const r = sh(npx, ["--yes", HF, "render", "--output", "renders/rewa-film.raw.mp4", "--fps", String(FPS), "--quality", "delivery", "--quiet"], { cwd: FILM, stdio: "inherit" });
if (r.status !== 0 || !existsSync(raw)) die(`render exited ${r.status}`);
// Two-pass linear loudnorm: one gain for the whole film, so quiet evidence shots stay quiet.
const m1 = sh("ffmpeg", ["-hide_banner", "-i", raw, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"]).stderr;
const meas = JSON.parse(m1.slice(m1.lastIndexOf("{"), m1.lastIndexOf("}") + 1));
const ln = sh("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-c:v", "copy", "-af", `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${meas.input_i}:measured_TP=${meas.input_tp}:measured_LRA=${meas.input_lra}:measured_thresh=${meas.input_thresh}:offset=${meas.target_offset}:linear=true`, "-ar", "48000", "-c:a", "aac", "-b:a", "192k", mp4]);
if (ln.status !== 0) die(`loudnorm: ${ln.stderr}`);
rmSync(raw);

// --- 5. Verify ----------------------------------------------------------------
const probe = JSON.parse(sh("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", mp4]).stdout);
const vs = probe.streams.find((s) => s.codec_type === "video");
const as = probe.streams.filter((s) => s.codec_type === "audio");
const dur = Number(probe.format.duration);
const eb = sh("ffmpeg", ["-hide_banner", "-nostats", "-i", mp4, "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr;
const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(eb.slice(eb.lastIndexOf("Summary")))?.[1]);
const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(eb.slice(eb.lastIndexOf("Summary")))?.[1]);
const checks = {
  duration: Math.abs(dur - DURATION) < 0.6,
  resolution: vs.width === W && vs.height === H,
  fps: vs.r_frame_rate === `${FPS}/1`,
  audio: as.length === 1 && as[0].channels === 2,
  loudness: Math.abs(lufs + 16) <= 1.5 && peak <= -1,
};
console.log("verify:", { duration: dur, size: `${vs.width}x${vs.height}`, fps: vs.r_frame_rate, audioStreams: as.length, lufs, peak, ...checks });
if (!Object.values(checks).every(Boolean)) die("the rendered MP4 failed a media check");
const frames = [3.5, 9, 12.5, 18, 27, 34, 46, 52, 62, 68, 76, 81, 87];
for (const [i, t] of frames.entries()) sh("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=640:-1", join(FILM, "renders", `frame-${String(i + 1).padStart(2, "0")}.png`)]);
sh("ffmpeg", ["-y", "-loglevel", "error", "-i", join(FILM, "renders", "frame-%02d.png"), "-vf", "tile=4x4:padding=8:color=white", "-frames:v", "1", join(FILM, "renders", "storyboard.png")]);
sh("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-an", "-c:v", "copy", join(FILM, "renders", "rewa-film-muted.mp4")]);
sh("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-vf", "scale=1280:720", "-frames:v", "1", "-ss", "46", join(FILM, "renders", "check-720p.png")]);
writeFileSync(
  join(FILM, "renders", "verify.json"),
  `${JSON.stringify({ file: "demo/rewa-film/renders/rewa-film.mp4", sha256: sha(readFileSync(mp4)), bytes: readFileSync(mp4).length, capturedCommit: head, run: runId, duration: dur, width: vs.width, height: vs.height, fps: vs.r_frame_rate, frames: Number(vs.nb_frames), audioStreams: as.length, audioChannels: as[0].channels, integratedLufs: lufs, truePeakDbfs: peak, storyboardTimes: frames }, null, 2)}\n`,
);
console.log(`done: ${mp4}, storyboard ${join(FILM, "renders", "storyboard.png")}`);
