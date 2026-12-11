// Render the short launch cut or the longer judge cut directly from the release evidence.
// npm ci && node render.mjs short|judge [--preview]    (ffmpeg must be on PATH)
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { makeAudio } from "./sound.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const out = join(root, "demo/rewa-film/renders/motion");
mkdirSync(out, { recursive: true });
const cut = process.argv[2] ?? "short";
assert(["short", "judge"].includes(cut), "use short or judge");
const preview = process.argv.includes("--preview");
const W = preview ? 1040 : 1920,
  H = preview ? 585 : 1080,
  fps = 30;
const film = createCanvas(W, H),
  c = film.getContext("2d");
assert(GlobalFonts.registerFromPath(join(here, "fonts/body.ttf"), "Film Body"));
assert(
  GlobalFonts.registerFromPath(
    join(here, "fonts/headline.ttf"),
    "Film Headline",
  ),
);
GlobalFonts.registerFromPath(
  join(root, "site/fonts/jetbrains-mono-latin-var.woff2"),
  "Film Mono",
);
const evidence = join(
  root,
  "docs/evidence/rewa/film-run/demo-20261211-132317-433b",
);
const json = (path) => JSON.parse(readFileSync(join(evidence, path), "utf8"));
const run = json("manifest.json"),
  legacy = json("legacy/check.json"),
  old = json("corrected/check.json"),
  fixed = json("fixed-full/check.json");
const range = old.obligations[0],
  year = old.obligations[1],
  repaired = fixed.obligations[1];
const missing = fixed.obligations.find((x) => x.id === "FORMAT-THROW-001");
const witness = Object.values(json("legacy/groups.json"))
  .flatMap((g) => g.cases)
  .find((x) => x.case[0].v === "1e21");
assert.deepEqual(
  run.steps.map((s) => s.exit),
  [0, 1, 1, 1, 0, 3, 3, 4],
);
assert.deepEqual(
  [
    range.passed,
    range.cases,
    year.passed,
    year.cases,
    repaired.passed,
    missing.status,
  ],
  [118, 118, 26, 27, 27, "incomplete"],
);
assert(
  witness &&
    witness.source.value.v === false &&
    witness.target.value.v === true,
);
const sourceText = readFileSync(join(evidence, "step-01.out.txt"), "utf8");
assert(
  sourceText.includes("format/index.ts:370") &&
    sourceText.includes("ISVALID-YEAR1-001"),
);
const cast = readFileSync(
  join(root, "docs/demo-recording/isvalid.cast"),
  "utf8",
);
assert(cast.includes("go test 5/5"));

const ink = "#101114",
  grey = "#707178",
  white = "#fcfcfd",
  violet = "#7354df",
  green = "#167c60",
  red = "#b9294a";
const rainbow = [
  [255, 93, 76],
  [255, 159, 62],
  [255, 213, 77],
  [74, 183, 130],
  [78, 171, 245],
  [97, 102, 228],
  [204, 116, 237],
];
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
const tween = (t, a, d) => ease((t - a) / d);
const PI = Math.PI;
function text(
  s,
  x,
  y,
  size,
  { weight = 650, color = ink, align = "left", mono = false } = {},
) {
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = "alphabetic";
  const face = mono
    ? "Film Mono"
    : weight >= 630
      ? "Film Headline"
      : "Film Body";
  c.font = size + 'px "' + face + '"';
  c.letterSpacing = (mono ? -0.035 : -0.052) * size + "px";
  c.fillText(String(s), x, y);
}
function enter(
  t,
  start,
  fn,
  { distance = 26, duration = 0.36, axis = "y" } = {},
) {
  const p = tween(t, start, duration);
  if (!p) return;
  c.save();
  c.globalAlpha *= p;
  c.translate(
    axis === "x" ? (1 - p) * distance : 0,
    axis === "y" ? (1 - p) * distance : 0,
  );
  fn();
  c.restore();
}
function rect(x, y, w, h, r, fill, stroke) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = 1;
    c.stroke();
  }
}
function rule(x, y, x2, y2, color = "#dedee3", width = 1) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x2, y2);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function dot(x, y, r, color) {
  c.beginPath();
  c.arc(x, y, r, 0, PI * 2);
  c.fillStyle = color;
  c.fill();
}
function brand(x, y, size, color) {
  c.save();
  c.translate(x, y);
  c.scale(size / 45, size / 45);
  c.strokeStyle = color;
  c.lineWidth = 4.8;
  c.lineJoin = "round";
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(0, -25);
  c.lineTo(8, -17);
  c.lineTo(0, -9);
  c.moveTo(13, -12);
  c.lineTo(19, -6);
  c.lineTo(31, -23);
  c.stroke();
  text("REWA", 39, 0, 43, { weight: 800, color });
  c.restore();
}
function background(dark) {
  const g = c.createRadialGradient(525, 250, 5, 520, 315, 655);
  g.addColorStop(0, dark ? "#191b23" : "#ffffff");
  g.addColorStop(1, dark ? "#0b0c12" : "#f4f5f7");
  c.fillStyle = g;
  c.fillRect(0, 0, 1040, 585);
}
// A moving, twisted seven-band strip with true depth ordering. Its silhouette,
// surface highlights and crossover come from the same projected 3D mesh.
function ribbon(time, x, y, radius, width, pose = 0, level = 1) {
  const slices = 76,
    strips = rainbow.length;
  const yaw = -0.29 + 0.34 * Math.sin(time * 0.69 + pose),
    pitch = 0.42 + 0.33 * Math.cos(time * 0.81 + pose);
  const roll = -0.37 + 0.28 * Math.sin(time * 0.62 + pose),
    phase = time * 1.34 + pose;
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  const bands = [];
  for (let i = 0; i <= slices; i++) {
    const a = ((i % slices) * PI * 2) / slices,
      cs = Math.cos(a),
      sn = Math.sin(a),
      twist = a + phase;
    const row = [];
    for (let j = 0; j <= strips; j++) {
      const off = (j / strips - 0.5) * width;
      let rad =
        radius * (1 + 0.12 * Math.sin(3 * a + 0.45 + time * 0.28)) +
        off * Math.cos(twist);
      let X = rad * cs,
        Y = rad * sn * 0.98,
        Z = radius * 0.23 * Math.sin(2 * a - 0.35) + off * Math.sin(twist);
      let u = X * cy + Z * sy,
        v = -X * sy + Z * cy,
        h = Y * cp - v * sp,
        z = Y * sp + v * cp;
      const scale = 1100 / (1100 - z);
      row.push([
        x + (u * cr - h * sr) * scale,
        y + (u * sr + h * cr) * scale,
        z,
      ]);
    }
    bands.push(row);
  }
  const quads = [];
  for (let i = 0; i < slices; i++)
    for (let j = 0; j < strips; j++) {
      let a = bands[i][j],
        b = bands[i + 1][j],
        d = bands[i][j + 1],
        e = bands[i + 1][j + 1];
      const tx = b[0] - a[0],
        ty = b[1] - a[1],
        tz = b[2] - a[2],
        ux = d[0] - a[0],
        uy = d[1] - a[1],
        uz = d[2] - a[2];
      const nx = ty * uz - tz * uy,
        ny = tz * ux - tx * uz,
        nz = tx * uy - ty * ux,
        n = Math.hypot(nx, ny, nz) || 1;
      const illum =
          (0.73 + 0.3 * Math.abs((-0.22 * nx - 0.48 * ny + 0.85 * nz) / n)) *
          level,
        rgb = rainbow[j];
      quads.push({
        p: [a, b, e, d],
        z: (a[2] + b[2] + d[2] + e[2]) / 4,
        color:
          "rgb(" +
          rgb.map((v) => Math.round(clamp(v * illum, 0, 255))).join(",") +
          ")",
      });
    }
  quads.sort((a, b) => a.z - b.z);
  for (const q of quads) {
    c.beginPath();
    const [a, b, e, d] = q.p;
    c.moveTo(a[0], a[1]);
    c.lineTo(b[0], b[1]);
    c.lineTo(e[0], e[1]);
    c.lineTo(d[0], d[1]);
    c.closePath();
    c.fillStyle = q.color;
    c.fill();
    c.strokeStyle = q.color;
    c.lineWidth = 0.65;
    c.stroke();
  }
}
function panel(x, y, w, h) {
  c.save();
  c.shadowColor = "rgba(24,23,38,.17)";
  c.shadowBlur = 26;
  c.shadowOffsetY = 12;
  rect(x, y, w, h, 18, "#fff");
  c.restore();
  rect(x, y, w, h, 18, null, "#e4e4e8");
}
function badge(s, x, y, color = green, bg = "#e6f3ed") {
  c.font = '15px "Film Headline"';
  c.letterSpacing = "-0.35px";
  let w = c.measureText(s).width + 20;
  rect(x, y - 19, w, 27, 7, bg);
  text(s, x + 10, y, 15, { color, weight: 640 });
}
function intro(t) {
  background(true);
  const lines = ["Your rewrite", "passed its tests."];
  lines.forEach((s, i) =>
    enter(
      t,
      i * 0.075,
      () =>
        text(s, 520, 236 + i * 88, 78, {
          color: white,
          align: "center",
          weight: 790,
        }),
      { distance: 44 },
    ),
  );
  ["Build", "Unit tests", "Replay", "Caller"].forEach((s, i) =>
    enter(
      t,
      0.33 + i * 0.155,
      () =>
        text(s, 235 + i * 189, 440, 21, {
          color: "#999ba7",
          align: "center",
          weight: 500,
        }),
      { distance: 12 },
    ),
  );
}
function punch(t) {
  background(false);
  c.save();
  c.translate(520, 285);
  const z = 0.89 + 0.11 * tween(t, 0, 0.27) + 0.016 * t;
  c.scale(z, z);
  text("Did it?", 0, 9, 126, { align: "center", weight: 820 });
  c.restore();
  enter(t, 0.1, () =>
    text("Five tests passed. One port to check.", 520, 358, 23, {
      align: "center",
      weight: 470,
      color: grey,
    }),
  );
}
function hero(t, time) {
  background(true);
  ribbon(time, 745 + 60 * (1 - tween(t, 0, 0.48)), 293, 184, 125, 0.72);
  ["Meet your", "rewrite check."].forEach((s, i) =>
    enter(t, 0.04 + i * 0.08, () =>
      text(s, 90, 173 + i * 57, 54, { weight: 770, color: white }),
    ),
  );
  enter(t, 0.21, () => brand(96, 359, 64, white));
  enter(t, 0.38, () =>
    text("Behavior, on the record.", 100, 453, 21, {
      weight: 480,
      color: "#b6b7c0",
    }),
  );
}
const modes = {
  caller: {
    title: ["One", "caller."],
    sub: "Follow the dependency.",
    header: "Connected evidence",
    foot: "Single-file Relate store",
    accent: violet,
  },
  answers: {
    title: ["Two", "answers."],
    sub: "Replay the same input.",
    header: "Range check",
    foot: "Legacy Go port",
    accent: red,
  },
  traces: {
    title: ["One date.", "Missed."],
    sub: "Keep the candidate fixed.",
    header: "Trace coverage",
    foot: "Corrected Go port",
    accent: red,
  },
  graph: {
    title: ["Which test", "comes next?"],
    sub: "Start with the public caller.",
    header: "Relate query",
    foot: "Next required observation",
    accent: violet,
  },
  runner: {
    title: ["Replay", "the range."],
    sub: "Read the original answer.",
    header: "TypeScript → Go",
    foot: "Pinned source and trace",
    accent: red,
  },
  fixed: {
    title: ["Repair", "the unit."],
    sub: "Replay both traces.",
    header: "Fixed-year1 candidate",
    foot: "Hand repair · public fixture",
    accent: green,
  },
  gap: {
    title: ["One open", "question."],
    sub: "Check the caller’s exception.",
    header: "Contract obligations",
    foot: "Whole-contract decision",
    accent: "#995d18",
  },
  receipt: {
    title: ["One byte.", "Expired."],
    sub: "Verify the edited candidate.",
    header: "Independent verification",
    foot: "Candidate digest changed",
    accent: red,
  },
  run: {
    title: ["Try the", "same run."],
    sub: "No model key required.",
    header: "Clean checkout",
    foot: "Node.js 22+  /  Git  /  Go",
    accent: violet,
  },
};
function cardContents(mode, t) {
  const m = modes[mode];
  text(m.header, 24, 38, 19, { weight: 700 });
  dot(427, 31, 4.5, m.accent);
  rule(24, 59, 431, 59);
  const rows = (list) =>
    list.forEach(([label, value, color], i) =>
      enter(
        t,
        0.16 + i * 0.15,
        () => {
          const y = 99 + i * 43;
          dot(29, y - 5, 4.5, color);
          text(label, 43, y, 18, { weight: 530 });
          text(value, 424, y, 19, {
            align: "right",
            color,
            mono: true,
            weight: 620,
          });
          if (i < list.length - 1) rule(43, y + 14, 429, y + 14, "#eeeeef");
        },
        { axis: "x", distance: 22 },
      ),
    );
  if (mode === "caller" || mode === "graph") {
    enter(t, 0.1, () => {
      rect(23, 78, 126, 41, 12, "#f1effa");
      text("format", 85, 106, 24, { align: "center", weight: 640 });
    });
    const f = tween(t, 0.26, 0.48);
    rule(149, 99, 149 + 129 * f, 99, violet, 2.3);
    dot(149 + 129 * f, 99, 4, violet);
    enter(t, 0.49, () => {
      rect(278, 78, 150, 41, 12, "#f1effa");
      text("isValid", 353, 106, 24, { align: "center", weight: 640 });
    });
    enter(t, 0.56, () =>
      text("CALLS", 209, 89, 12, {
        align: "center",
        mono: true,
        color: violet,
      }),
    );
    enter(t, 0.76, () =>
      text("format/index.ts:370", 26, 153, 17, { mono: true, color: grey }),
    );
    if (mode === "graph")
      enter(t, 1.19, () => badge("Replay YEAR1", 26, 192, violet, "#f0ecfd"));
  } else if (mode === "answers" || mode === "runner") {
    badge("1e21", 24, 95, ink, "#f0f0f3");
    enter(t, 0.18, () => {
      text("TypeScript", 26, 140, 16, { color: grey });
      text(String(witness.source.value.v), 24, 191, 47, { weight: 780 });
    });
    enter(t, 0.38, () => {
      rule(222, 121, 222, 195);
      text("Go", 248, 140, 16, { color: grey });
      text(String(witness.target.value.v), 245, 191, 47, {
        color: red,
        weight: 780,
      });
    });
  } else if (mode === "traces" || mode === "fixed") {
    const y = mode === "fixed" ? repaired : year;
    rows([
      ["Timestamp range", range.passed + "/" + range.cases, green],
      ["Year 0001", y.passed + "/" + y.cases, mode === "fixed" ? green : red],
    ]);
    enter(t, 0.59, () =>
      text(
        mode === "fixed"
          ? "Both unit obligations passed."
          : "Valid Date → Go zero time",
        26,
        200,
        16,
        { color: grey },
      ),
    );
  } else if (mode === "gap") {
    rows([
      ["isValid · range", "passed", green],
      ["isValid · year 0001", "passed", green],
      ["format · RangeError", missing.status, "#98631b"],
    ]);
  } else if (mode === "receipt") {
    rows([
      ["Previous candidate", "fbb94149…", grey],
      ["Edited candidate", "d8cbcfd0…", violet],
    ]);
    enter(t, 0.7, () =>
      badge("INVALID  ·  exit " + run.steps[7].exit, 25, 202, red, "#fce9ee"),
    );
  } else {
    ["npm ci", "npm run rewa:demo"].forEach((s, i) =>
      enter(t, 0.12 + i * 0.59, () =>
        text(
          "› " +
            s.slice(0, Math.ceil(s.length * tween(t, 0.1 + i * 0.59, 0.65))),
          25,
          112 + i * 48,
          24,
          { mono: true },
        ),
      ),
    );
    enter(t, 1.45, () =>
      badge("8 steps  ·  12 content checks", 23, 204, green, "#e8f6ef"),
    );
  }
}
function product(t, time, mode) {
  const m = modes[mode];
  background(false);
  const p = tween(t, 0, 0.47),
    drift = Math.sin(time * 0.85) * 8;
  ribbon(time, 836 + drift, 420, 174, 83, 1.72, 0.98);
  c.save();
  c.translate(-36 * (1 - p), 0);
  m.title.forEach((s, i) =>
    enter(
      t,
      i * 0.045,
      () => text(s, 115, 209 + i * 77, s.length > 8 ? 55 : 70, { weight: 790 }),
      { distance: 19 },
    ),
  );
  enter(t, 0.16, () => text(m.sub, 118, 364, 20, { weight: 460, color: grey }));
  enter(t, 0.18, () => brand(119, 466, 26, ink));
  c.restore();
  // The card and the camera settle independently, with visible parallax against the ribbon.
  const swing = Math.exp(-5 * t) * Math.sin(t * 13);
  c.save();
  c.translate(754 + 117 * (1 - p), 309 + drift * 0.46 - 18 * swing);
  c.rotate(-0.055 * (1 - p) + 0.009 * Math.sin(time * 0.8));
  const z = 0.91 + 0.09 * p + 0.015 * Math.sin(time * 0.67);
  c.scale(z, z);
  c.translate(-228, -126);
  panel(0, 0, 456, 252);
  cardContents(mode, t);
  text(m.foot, 25, 233, 13, { color: "#747780", weight: 500 });
  c.restore();
}
function intertitle(t, time, lines, sub) {
  background(true);
  ribbon(time, 840, 570, 242, 81, 2.85);
  c.save();
  c.translate(0, 4 * Math.sin(t * 0.9));
  lines.forEach((s, i) =>
    enter(t, i * 0.075, () =>
      text(s, 103, 211 + i * 71, s.length > 18 ? 43 : 61, {
        color: white,
        weight: 760,
      }),
    ),
  );
  enter(t, 0.32, () =>
    text(sub, 107, 375, 20, { weight: 500, color: "#acafba" }),
  );
  c.restore();
}
function close(t, long) {
  background(false);
  c.save();
  const q = tween(t, 0, 0.48);
  c.translate(520, 226);
  c.scale(0.87 + 0.13 * q, 0.87 + 0.13 * q);
  const off = -148;
  brand(off, 20, 93, ink);
  c.restore();
  enter(t, 0.17, () =>
    text("Rewrite. Replay. Verify.", 520, 352, 43, {
      align: "center",
      weight: 720,
    }),
  );
  enter(t, 0.36, () =>
    text(
      long ? "npm run rewa:demo" : "Rewrite Anything",
      520,
      455,
      long ? 24 : 21,
      { align: "center", mono: long, weight: 510, color: grey },
    ),
  );
  if (long)
    enter(t, 0.72, () =>
      text(
        "github.com/ducvuathuduc/twinport/tree/feat/rewa-release",
        520,
        519,
        15,
        { align: "center", mono: true, color: grey },
      ),
    );
}
const startShots = [
  [0, "intro"],
  [1.55, "punch"],
  [2.92, "hero"],
  [5.53, "caller"],
  [7.52, "answers"],
  [9.3, "traces"],
];
const shots =
  cut === "short"
    ? [...startShots, [11.05, "shortBreak"], [12.83, "close"]]
    : [
        ...startShots,
        [11.05, "follow"],
        [14, "graph"],
        [18.3, "detailGraph"],
        [22.3, "runner"],
        [25.9, "rangeDetail"],
        [30, "again"],
        [32.7, "traces"],
        [36.4, "dateDetail"],
        [40.1, "fixed"],
        [43.7, "gap"],
        [47.9, "seal"],
        [50.2, "receipt"],
        [54.5, "verifyDetail"],
        [58, "run"],
        [61.8, "close"],
      ];
const duration = cut === "short" ? 15.2 : 65;
function detail(t, time, k) {
  const detailData = {
    detailGraph: [
      "format/index.ts:370",
      "format calls isValid after normalizing the input.",
      "CALLS",
      "ISVALID-YEAR1-001",
    ],
    rangeDetail: [
      legacy.obligations[0].failed + " / " + range.cases,
      "Legacy port · divergent observations on range.trace",
      "TYPESCRIPT   false",
      "GO   true",
    ],
    dateDetail: [
      "0001-01-01",
      "Valid in TypeScript. The corrected Go port rejects zero time.",
      "EXPECTED   true",
      "ACTUAL   false",
    ],
    verifyDetail: [
      "exit 4",
      "The host rejects a receipt for the previous candidate.",
      "RECEIPT   fbb94149…",
      "CURRENT   d8cbcfd0…",
    ],
  }[k];
  background(true);
  ribbon(time, 1014, 475, 208, 55, 1.55, 0.82);
  const long = detailData[0].length > 13;
  enter(
    t,
    0.02,
    () =>
      text(detailData[0], 79, 254, long ? 64 : 94, {
        mono: k === "detailGraph" || k === "dateDetail",
        color: white,
        weight: 740,
      }),
    { distance: 45 },
  );
  enter(t, 0.19, () =>
    text(detailData[1], 82, 325, 22, { color: "#c4c5cf", weight: 470 }),
  );
  const width = 640 * tween(t, 0.26, 0.72);
  rule(82, 378, 82 + width, 378, "#646674", 1);
  [detailData[2], detailData[3]].forEach((v, i) =>
    enter(t, 0.45 + i * 0.26, () =>
      text(v, 83 + i * 320, 433, 20, {
        mono: true,
        color: i ? "#ccb5ff" : "#9be3c1",
      }),
    ),
  );
}
function draw(time) {
  c.save();
  c.scale(W / 1040, H / 585);
  const [start, k] = shots.findLast(([s]) => s <= time),
    t = time - start;
  if (k === "intro") intro(t);
  else if (k === "punch") punch(t);
  else if (k === "hero") hero(t, time);
  else if (k === "close") close(t, cut === "judge");
  else if (modes[k]) product(t, time, k);
  else if (
    ["detailGraph", "rangeDetail", "dateDetail", "verifyDetail"].includes(k)
  )
    detail(t, time, k);
  else {
    const [lines, sub] = {
      shortBreak: [
        ["Same input.", "Different answer."],
        "Catch it before shipping.",
      ],
      follow: [
        ["Where did the", "difference start?"],
        "Follow the caller in Relate.",
      ],
      again: [
        ["118 matched.", "Then came year one."],
        "Same Go candidate. A second trace.",
      ],
      seal: [["Code changed."], "Does the old receipt still hold?"],
    }[k];
    intertitle(t, time, lines, sub);
  }
  c.restore();
}
const stem = "rewa-" + cut + (preview ? "-preview" : ""),
  video = join(out, stem + ".mp4");
const wav = join(out, stem + ".wav");
makeAudio(
  wav,
  duration,
  shots.map((s) => s[0]),
);
const proc = spawn(
  "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    W + "x" + H,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-i",
    wav,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "17",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-af",
    "loudnorm=I=-16:TP=-1.5:LRA=8",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    "-shortest",
    video,
  ],
  { stdio: ["pipe", "ignore", "inherit"] },
);
const ended = once(proc, "close");
for (let n = 0; n < Math.round(duration * fps); n++) {
  draw(n / fps);
  if (!proc.stdin.write(film.getContext("2d").getImageData(0, 0, W, H).data))
    await once(proc.stdin, "drain");
}
proc.stdin.end();
const [exit] = await ended;
assert.equal(exit, 0);
const probe = spawnSync(
  "ffprobe",
  [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=width,height,codec_name,nb_frames,r_frame_rate,channels",
    "-of",
    "json",
    video,
  ],
  { encoding: "utf8" },
);
assert.equal(probe.status, 0);
const media = JSON.parse(probe.stdout);
assert.equal(+media.streams[0].nb_frames, Math.round(duration * fps));
assert.equal(media.streams[1].channels, 2);
writeFileSync(
  join(out, stem + ".json"),
  JSON.stringify({ cut, duration, evidence: run.run, shots, media }, null, 2),
);
console.log(video);
