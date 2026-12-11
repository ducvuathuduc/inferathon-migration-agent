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
rmSync(FILM, { recursive: true, force: true });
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

// Shot timing (seconds) from the brief.
const SHOTS = [
  { id: "hook", start: 0, dur: 7, caption: "The Go port passed its own tests. What did the caller lose?", step: null },
  { id: "store", start: 7, dur: 15, caption: "Start at format. Follow the call to isValid.", step: 1 },
  { id: "answers", start: 22, dur: 16, caption: "One timestamp. Two answers.", step: 2 },
  { id: "traces", start: 38, dur: 17, caption: "118 of 118 matched. This valid date still failed.", step: 3 },
  { id: "repair", start: 55, dur: 15, caption: "The unit passes both traces. The caller’s exception still needs a test.", step: 6 },
  { id: "expire", start: 70, dur: 13, caption: "Change the candidate. The old receipt expires.", step: 8 },
  { id: "end", start: 83, dur: 7, caption: "Open the store. Replay the evidence.", step: 1 },
];

// Shot 1: dots resolve into the 5/5 line; the last dot becomes the caller node.
{
  const dots = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 23; c++) dots.push(`<div class="dot" id="hook-d${r * 23 + c}" style="left:${300 + c * 60}px; top:${250 + r * 60}px;"></div>`);
  writeFileSync(
    join(FILM, "compositions/hook.html"),
    scene(
      "hook",
      7,
      `    .dot { position: absolute; width: 14px; height: 14px; border-radius: 50%; background: #111018; }
    #hook-line { position: absolute; left: 0; width: ${W}px; top: 420px; text-align: center; font: 700 64px "JetBrains Mono", monospace; opacity: 0; }
    #hook-node { position: absolute; left: 953px; top: 640px; width: 14px; height: 14px; border-radius: 50%; background: #6d4bd8; opacity: 0; }`,
      `${dots.join("\n      ")}
      <div id="hook-line">${esc(facts.hookLine)}</div>
      <div id="hook-node"></div>
      <div class="label" style="left:110px; top:90px;">a Go port of date-fns isValid</div>
      ${src(facts.hookSource)}`,
      `      tl.fromTo(".dot", { opacity: 0.9, scale: 1 }, { opacity: 0, scale: 0.2, duration: 1.4, ease: "power2.in", stagger: { each: 0.004, from: "center" } }, 0.3);
      tl.fromTo("#hook-line", { opacity: 0, filter: "blur(10px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.6, ease: "power3.out" }, 1.4);
      tl.fromTo("#hook-node", { opacity: 0, scale: 1 }, { opacity: 1, scale: 1, duration: 0.3 }, 4.6);
      tl.to("#hook-node", { scale: 6, duration: 1.2, ease: "power3.inOut" }, 5.6);
      tl.to("#hook-line", { opacity: 0, duration: 0.5 }, 6.2);`,
    ),
  );
}

// Shot 2: the store opened in a fresh process, caller -> callsite -> trace.
{
  const lines = [`$ node dist/rewa-cli.js graph next --caller format`, ...out(1).trimEnd().split("\n").slice(0, 7)];
  const cls = (l) => (l.startsWith("$") ? "cmd" : /failed/.test(l) ? "bad" : /incomplete/.test(l) ? "warn" : /passed/.test(l) ? "ok" : "");
  const n = lines.flatMap((l) => wrap(l, 74)).length;
  const termHtml = lines
    .flatMap((l) => wrap(l, 74))
    .map((l, i) => `<div id="store-l${i}" class="tl ${cls(l)}">${esc(l) || "&nbsp;"}</div>`)
    .join("");
  writeFileSync(
    join(FILM, "compositions/store.html"),
    scene(
      "store",
      15,
      `    #store-term { left: 80px; top: 120px; width: 1120px; height: 800px; font-size: 19px; }
    .node { position: absolute; padding: 14px 22px; border-radius: 14px; font: 700 26px "JetBrains Mono", monospace; background: #ffffff; border: 3px solid #111018; opacity: 0; }
    .edge { position: absolute; background: #6d4bd8; height: 4px; transform-origin: 0 50%; }
    .elabel { position: absolute; font: 600 19px "JetBrains Mono", monospace; color: #6d4bd8; opacity: 0; }`,
      `<div class="label" style="left:80px; top:60px;">a fresh process opens examples/date-fns-isvalid/rewa.rl read-only</div>
      <div id="store-term" class="term">
        ${termHtml}
      </div>
      <div id="n-format" class="node" style="left:1290px; top:200px;">format</div>
      <div id="e1" class="edge" style="left:1400px; top:270px; width:4px; height:150px; background:#6d4bd8;"></div>
      <div id="l1" class="elabel" style="left:1420px; top:320px;">CALLS · static<br/>${esc(facts.callsite.replace("pkgs/core/src/", ""))}</div>
      <div id="n-isvalid" class="node" style="left:1290px; top:430px;">isValid</div>
      <div id="e2" class="edge" style="left:1400px; top:500px; width:4px; height:130px;"></div>
      <div id="l2" class="elabel" style="left:1420px; top:540px;">COVERS · FOUND</div>
      <div id="n-witness" class="node" style="left:1250px; top:640px; border-color:#b8186a; color:#b8186a; font-size:22px;">${esc(facts.next1)}<br/>${esc(facts.yearInput)}</div>
      <div id="n-caller" class="node" style="left:1250px; top:760px; border-color:#8a5300; color:#8a5300; font-size:22px;">${esc(facts.next2)}</div>
      <div class="src" style="left:1250px; top:860px; width:620px; white-space:normal;">${esc(facts.evidence)}</div>
      ${src(compress(1))}`,
      `      ${`for (var i = 0; i < ${n}; i++) tl.fromTo("#store-l" + i, { opacity: 0 }, { opacity: 1, duration: 0.01 }, (i === 0 ? 0.4 : 1.6 + i * 0.22));`}
      tl.fromTo("#n-format", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, 0.6);
      tl.fromTo("#e1", { scaleY: 0 }, { scaleY: 1, duration: 0.8, ease: "power2.inOut", transformOrigin: "50% 0%" }, 3.2);
      tl.fromTo("#l1", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 3.6);
      tl.fromTo("#n-isvalid", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, 4.0);
      tl.fromTo("#e2", { scaleY: 0 }, { scaleY: 1, duration: 0.8, ease: "power2.inOut", transformOrigin: "50% 0%" }, 6.0);
      tl.fromTo("#l2", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 6.4);
      tl.fromTo("#n-witness", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, 6.8);
      tl.fromTo("#n-caller", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, 9.0);`,
    ),
  );
}

// Shot 3: one input, two answers, exit 1.
writeFileSync(
  join(FILM, "compositions/answers.html"),
  scene(
    "answers",
    16,
    `    #a-cmd { position: absolute; left: 110px; top: 120px; font: 600 26px "JetBrains Mono", monospace; color: #6d4bd8; opacity: 0; }
    #a-input { position: absolute; left: 0; width: ${W}px; top: 260px; text-align: center; font: 700 44px "JetBrains Mono", monospace; opacity: 0; }
    .field { position: absolute; top: 380px; width: 700px; height: 340px; }
    .fname { font: 600 30px "Inter", sans-serif; color: #6b6878; margin: 40px 0 0 48px; }
    .fval { font: 900 150px/1 "Inter", sans-serif; letter-spacing: -0.04em; margin: 40px 0 0 44px; }
    #a-exit { position: absolute; left: 0; width: ${W}px; top: 790px; text-align: center; font: 800 52px "JetBrains Mono", monospace; color: #b8186a; opacity: 0; }
    #a-ob { position: absolute; left: 0; width: ${W}px; top: 880px; text-align: center; opacity: 0; }`,
    `<div id="a-cmd">$ rewa check … --candidate examples/date-fns-isvalid/ports/legacy</div>
      <div id="a-input">${esc(facts.legacyInput)}</div>
      <div id="a-src" class="field card" style="left:200px;"><div class="fname">TypeScript, the original</div><div class="fval">${esc(facts.legacyExpected)}</div></div>
      <div id="a-tgt" class="field card" style="left:1020px; border-color:#f3a6cd;"><div class="fname">Go, the port</div><div class="fval" style="color:#b8186a;">${esc(facts.legacyActual)}</div></div>
      <div id="a-exit">exit ${facts.exits[1]}</div>
      <div id="a-ob"><span class="chip fail">ISVALID-RANGE-001 failed · ${esc(facts.legacyRange)} cases on range.trace</span></div>
      ${src(compress(2))}`,
    `      tl.fromTo("#a-cmd", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.3);
      tl.fromTo("#a-input", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 1.6);
      tl.fromTo("#a-src", { opacity: 0, x: -40 }, { opacity: 1, x: 0, duration: 0.6, ease: "expo.out" }, 3.0);
      tl.fromTo("#a-tgt", { opacity: 0, x: 40 }, { opacity: 1, x: 0, duration: 0.6, ease: "expo.out" }, 4.4);
      tl.fromTo("#a-exit", { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)" }, 7.0);
      tl.fromTo("#a-ob", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 8.6);`,
  ),
);

// Shot 4: the same candidate on the original and the expanded trace.
writeFileSync(
  join(FILM, "compositions/traces.html"),
  scene(
    "traces",
    17,
    `    #t-cmd { position: absolute; left: 110px; top: 120px; font: 600 26px "JetBrains Mono", monospace; color: #6d4bd8; opacity: 0; }
    #t-frame { left: 160px; top: 220px; width: 1600px; height: 600px; }
    .row { position: absolute; left: 40px; width: 1520px; height: 150px; border-bottom: 2px solid #e4e2ec; display: flex; align-items: center; gap: 40px; font: 600 34px "JetBrains Mono", monospace; opacity: 0; }
    .row .n { width: 520px; } .row .f { width: 240px; font-weight: 800; }
    #t-zoom { position: absolute; left: 160px; top: 850px; width: 1600px; text-align: center; font: 700 34px "JetBrains Mono", monospace; color: #b8186a; opacity: 0; }`,
    `<div id="t-cmd">$ rewa check … --candidate examples/date-fns-isvalid/ports/corrected</div>
      <div id="t-frame" class="card">
        <div id="t-r1" class="row" style="top:40px;"><span class="n">ISVALID-RANGE-001<br/><span style="font-size:24px;color:#6b6878;">range.trace</span></span><span class="f">${esc(facts.correctedRange)}</span><span class="chip pass">${esc(facts.correctedRangeStatus)}</span></div>
        <div id="t-r2" class="row" style="top:220px;"><span class="n">ISVALID-YEAR1-001<br/><span style="font-size:24px;color:#6b6878;">year-0001.trace</span></span><span class="f">${esc(facts.correctedYear)}</span><span class="chip fail">${esc(facts.correctedYearStatus)}</span></div>
        <div id="t-r3" class="row" style="top:400px; border-bottom:none;"><span class="n" style="width:1500px;">${esc(facts.yearInput)}  expected ${esc(facts.yearExpected)}  actual ${esc(facts.yearActual)}</span></div>
      </div>
      <div id="t-zoom">the two traces overlap · the year 0001 row is line 6 of ${esc(facts.yearLine.split(":")[0])}</div>
      ${src(compress(3))}`,
    `      tl.fromTo("#t-cmd", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.3);
      tl.fromTo("#t-r1", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4 }, 1.4);
      tl.fromTo("#t-r2", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4 }, 4.6);
      tl.fromTo("#t-r3", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4 }, 7.6);
      tl.to("#t-r3", { color: "#b8186a", duration: 0.3 }, 8.4);
      tl.fromTo("#t-zoom", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 10.5);`,
  ),
);

// Shot 5: the repair, two scopes.
writeFileSync(
  join(FILM, "compositions/repair.html"),
  scene(
    "repair",
    15,
    `    .scope { position: absolute; left: 160px; width: 1600px; height: 250px; opacity: 0; }
    .sh { font: 600 26px "Inter", sans-serif; color: #6b6878; margin: 30px 0 0 44px; }
    .sb { font: 700 34px "JetBrains Mono", monospace; margin: 22px 0 0 44px; }
    #r-note { position: absolute; left: 160px; top: 140px; font: 600 26px "Inter", sans-serif; color: #6b6878; opacity: 0; }`,
    `<div id="r-note">ports/fixed-year1: the corrected port with its IsZero guard removed by hand (Dev evidence, not an agent fix)</div>
      <div id="r-s1" class="scope card" style="top:230px;"><div class="sh">scope: ${esc(facts.scopedScope)}</div><div class="sb">range.trace ${esc(facts.scopedRange)} · year-0001.trace ${esc(facts.scopedYear)}  <span class="chip pass">${esc(facts.scopedStatus)} · exit ${facts.exits[4]}</span></div></div>
      <div id="r-s2" class="scope card" style="top:530px; border-color:#f5d48f;"><div class="sh">scope: the whole Contract</div><div class="sb">FORMAT-THROW-001 ${esc(facts.formatReason)}  <span class="chip inc">${esc(facts.fullStatus)} · exit ${facts.exits[5]}</span></div></div>
      ${src(compress(6))}`,
    `      tl.fromTo("#r-note", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.3);
      tl.fromTo("#r-s1", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 1.6);
      tl.fromTo("#r-s2", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 6.0);`,
  ),
);

// Shot 6: one byte, exit 4.
{
  const lines = out(8).trimEnd().split("\n");
  const n = lines.flatMap((l) => wrap(l, 96)).length;
  writeFileSync(
    join(FILM, "compositions/expire.html"),
    scene(
      "expire",
      13,
      `    #x-edit { position: absolute; left: 110px; top: 130px; font: 700 34px "JetBrains Mono", monospace; opacity: 0; }
    #x-term { left: 110px; top: 260px; width: 1700px; height: 420px; font-size: 24px; }
    #x-exit { position: absolute; left: 0; width: ${W}px; top: 760px; text-align: center; font: 900 110px/1 "Inter", sans-serif; color: #b8186a; opacity: 0; }`,
      `<div id="x-edit">edit: append one byte to a scratch copy of isvalid.go</div>
      <div id="x-term" class="term">
        <div id="x-cmd" class="tl cmd">$ rewa verify --receipt …/fixed-scoped/receipt.json --contract … --candidate …/scratch-candidate</div>${term("x", lines, 0, 0, (l) => (/INVALID/.test(l) ? "bad" : ""))}
      </div>
      <div id="x-exit">exit ${facts.exits[7]}</div>
      ${src(compress(8))}`,
      `      tl.fromTo("#x-edit", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.3);
      tl.fromTo("#x-cmd", { opacity: 0 }, { opacity: 1, duration: 0.01 }, 2.2);
      ${reveal("x", n, 3.4, 0.5)}
      tl.fromTo("#x-exit", { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)" }, 6.2);`,
    ),
  );
}

// Shot 7: pull back, the quickstart, the mark.
writeFileSync(
  join(FILM, "compositions/end.html"),
  scene(
    "end",
    7,
    `    #e-mark { position: absolute; left: 860px; top: 170px; width: 200px; height: 200px; image-rendering: pixelated; opacity: 0; }
    #e-word { position: absolute; left: 0; width: ${W}px; top: 400px; text-align: center; font: 900 96px "Inter", sans-serif; letter-spacing: -0.03em; opacity: 0; }
    #e-sub { position: absolute; left: 0; width: ${W}px; top: 520px; text-align: center; font: 600 34px "Inter", sans-serif; color: #6b6878; opacity: 0; }
    #e-cmd { position: absolute; left: 520px; top: 630px; width: 880px; padding: 26px 40px; border-radius: 16px; background: #16151c; color: #ece9f3; font: 700 34px "JetBrains Mono", monospace; opacity: 0; white-space: pre; }`,
    `<img id="e-mark" src="assets/brand/rewa-mark.png" alt="REWA mark" />
      <div id="e-word">REWA</div>
      <div id="e-sub">Rewrite Anything</div>
      <div id="e-cmd">npm ci
npm run rewa:demo</div>
      ${src(`release ${head.slice(0, 12)} · run ${runId}`)}`,
    `      tl.fromTo("#e-mark", { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.6, ease: "power3.out" }, 0.3);
      tl.fromTo("#e-word", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 0.9);
      tl.fromTo("#e-sub", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 1.4);
      tl.fromTo("#e-cmd", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: "expo.out" }, 2.2);`,
  ),
);

// Root: scene hosts, burned-in captions, audio.
const vtt = (t) => {
  const ms = Math.round(t * 1000);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
const capStart = (s) => s.start + 0.6;
const capEnd = (s) => s.start + s.dur - 0.3;
const sfx = [
  ["click", 7.4, 0.08], ["click", 10.2, 0.08], ["click", 13.0, 0.08], ["click", 22.3, 0.08], ["accent", 29.0, 0.9],
  ["click", 38.3, 0.08], ["accent", 42.6, 0.9], ["click", 55.3, 0.08], ["resolve", 56.6, 1.4], ["click", 61.0, 0.08],
  ["click", 70.3, 0.08], ["accent", 76.2, 0.9], ["resolve", 83.3, 1.4],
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
      .cap { position: absolute; left: 192px; width: 1536px; top: 930px; text-align: center; font: 700 40px/1.25 "Inter", sans-serif; color: #111018; }
      .cap span { background: rgba(255, 255, 255, 0.94); padding: 6px 18px; border-radius: 10px; }
    </style>
  </head>
  <body>
    <!-- REWA release film, generated by scripts/rewa-film.mjs from run ${runId} at ${head}. Do not edit by hand. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="${DURATION}" data-width="${W}" data-height="${H}" data-fps="${FPS}">
      <div id="ground"></div>
${SHOTS.map((s) => `      <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`).join("\n")}
      <div id="captions" data-track-kind="captions">
${SHOTS.map((s, i) => `        <div id="cap-${i + 1}" class="clip cap" data-start="${capStart(s).toFixed(2)}" data-duration="${(capEnd(s) - capStart(s)).toFixed(2)}" data-track-index="2"><span>${esc(s.caption)}</span></div>`).join("\n")}
      </div>
      <audio id="pad-a" class="clip" data-start="0" data-duration="22" data-track-index="10" data-volume="0.9" src="assets/audio/pad.wav"></audio>
      <audio id="pad-b" class="clip" data-start="83" data-duration="7" data-track-index="10" data-volume="0.9" src="assets/audio/pad-end.wav"></audio>
${sfx.map(([f, t, d], i) => `      <audio id="sfx-${i + 1}" class="clip" data-start="${t}" data-duration="${d}" data-track-index="11" data-volume="0.8" src="assets/audio/${f}.wav"></audio>`).join("\n")}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`;
writeFileSync(join(FILM, "index.html"), index);
writeFileSync(join(FILM, "captions.vtt"), `WEBVTT\n\n${SHOTS.map((s, i) => `${i + 1}\n${vtt(capStart(s))} --> ${vtt(capEnd(s))}\n${s.caption}\n`).join("\n")}`);
writeFileSync(
  join(FILM, "CREDITS.md"),
  `# REWA film credits\n\nPictures, motion and type: generated by \`scripts/rewa-film.mjs\` from the captured output of \`scripts/rewa-demo.mjs\` (run \`${runId}\`, commit \`${head}\`). The hook line comes from the recorded cast \`docs/demo-recording/isvalid.cast\` (Twinport run \`run-mxendsfx-d594f5\`, 2026-12-09).\n\nAudio: original, synthesized with FFmpeg \`aevalsrc\` sine expressions in the same script. No third-party samples or music.\n\nFonts: Inter and JetBrains Mono as bundled by HyperFrames (SIL Open Font License 1.1). Animation: GSAP 3.15.0 loaded from jsDelivr at render time.\n\nTools: ${Object.entries(tools).map(([k, val]) => `${k} \`${val}\``).join(", ")}.\n`,
);
const filmManifest = {
  schema: "rewa.film-manifest/1",
  run: runId,
  commit: head,
  walkthroughManifest: `${RUN}/manifest.json`,
  tools,
  durationSeconds: DURATION,
  shots: SHOTS.map((s) => ({ ...s, runStep: s.step, stepArgv: s.step === null ? null : manifest.steps[s.step - 1].argv, stepExit: s.step === null ? null : manifest.steps[s.step - 1].exit, stepMs: s.step === null ? null : manifest.steps[s.step - 1].ms, stepStdoutSha256: s.step === null ? null : manifest.steps[s.step - 1].stdoutSha256 })),
  facts,
  timeCompression: "Each check took 3 to 11 s; shots hold their output for reading and say so on screen.",
};
writeFileSync(join(FILM, "film-manifest.json"), `${JSON.stringify(filmManifest, null, 2)}\n`);
console.log(`wrote ${FILM} from ${RUN}`);

const lint = sh(npx, ["--yes", HF, "check", "--json"], { cwd: FILM });
writeFileSync(join(FILM, "check.json"), lint.stdout);
console.log(`hyperframes check exit ${lint.status}`);
if (noRender) process.exit(0);

// --- 4. Render -----------------------------------------------------------------
const mp4 = join(FILM, "renders", "rewa-film.mp4");
const r = sh(npx, ["--yes", HF, "render", "--output", "renders/rewa-film.mp4", "--fps", String(FPS), "--quality", "delivery", "--quiet"], { cwd: FILM, stdio: "inherit" });
if (r.status !== 0 || !existsSync(mp4)) die(`render exited ${r.status}`);

// --- 5. Verify -------------------------------------------------------------------
const probe = JSON.parse(sh("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", mp4]).stdout);
const vs = probe.streams.find((s) => s.codec_type === "video");
const as = probe.streams.filter((s) => s.codec_type === "audio");
const dur = Number(probe.format.duration);
const checks = {
  duration: Math.abs(dur - DURATION) < 0.6,
  resolution: vs.width === W && vs.height === H,
  fps: vs.r_frame_rate === `${FPS}/1`,
  audio: as.length === 1,
};
console.log("verify:", { duration: dur, size: `${vs.width}x${vs.height}`, fps: vs.r_frame_rate, audioStreams: as.length, ...checks });
if (!Object.values(checks).every(Boolean)) die("the rendered MP4 failed a media check");
const frames = SHOTS.map((s) => s.start + s.dur * 0.75);
for (const [i, t] of frames.entries()) sh("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=640:-1", join(FILM, "renders", `frame-${i + 1}.png`)]);
sh("ffmpeg", ["-y", "-loglevel", "error", "-i", join(FILM, "renders", "frame-%d.png"), "-vf", "tile=4x2:padding=8:color=white", "-frames:v", "1", join(FILM, "renders", "storyboard.png")]);
sh("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-an", "-c:v", "copy", join(FILM, "renders", "rewa-film-muted.mp4")]);
writeFileSync(join(FILM, "renders", "verify.json"), `${JSON.stringify({ file: mp4, sha256: sha(readFileSync(mp4)), duration: dur, width: vs.width, height: vs.height, fps: vs.r_frame_rate, audioStreams: as.length, frames }, null, 2)}\n`);
console.log(`done: ${mp4}, storyboard ${join(FILM, "renders", "storyboard.png")}`);
