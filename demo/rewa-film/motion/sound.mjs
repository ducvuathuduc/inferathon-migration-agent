// Original instrumental bed. Generate deterministic percussion, bass, plucks and cut accents.
import { writeFileSync } from "node:fs";

export function makeAudio(file, duration, cuts) {
  const sr = 48000,
    n = Math.ceil(duration * sr),
    tau = Math.PI * 2;
  const left = new Float32Array(n),
    right = new Float32Array(n);
  let seed = 41831;
  const noise = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  function play(at, length, pan, voice) {
    const first = Math.max(0, Math.round(at * sr)),
      last = Math.min(n, first + Math.ceil(length * sr));
    const l = Math.sqrt((1 - pan) * 0.5),
      r = Math.sqrt((1 + pan) * 0.5);
    for (let i = first; i < last; i++) {
      let v = voice((i - first) / sr);
      left[i] += v * l;
      right[i] += v * r;
    }
  }
  const beat = 60 / 128,
    roots = [130.8128, 103.8262, 155.5635, 116.5409];
  for (let b = 0; b * beat < duration - 0.3; b++) {
    const at = b * beat,
      root = roots[Math.floor(b / 8) % roots.length],
      bar = b % 4;
    play(
      at,
      0.23,
      0,
      (t) =>
        0.41 *
        Math.sin(tau * (47 * t + 1.63 * (1 - Math.exp(-t * 42)))) *
        Math.exp(-t * 19) *
        Math.min(1, t * 750),
    );
    if (bar === 1 || bar === 3) {
      let prev = 0;
      play(at + 0.006, 0.14, -0.13, (t) => {
        const x = noise(),
          hp = x - prev;
        prev = x;
        return (
          0.14 * hp * Math.exp(-t * 41) +
          0.066 * Math.sin(tau * 180 * t) * Math.exp(-t * 37)
        );
      });
    }
    for (const [offset, pan, amp] of [
      [0.5, 0.35, 0.061],
      [0.78, -0.42, 0.022],
    ]) {
      let prev = 0;
      play(at + offset * beat, 0.086, pan, (t) => {
        const x = noise(),
          hp = x - prev;
        prev = x;
        return amp * hp * Math.exp(-t * 61);
      });
    }
    if (bar === 0 || bar === 2)
      play(
        at + 0.03,
        0.36,
        0,
        (t) =>
          0.16 *
          (Math.sin(((tau * root) / 2) * t) + 0.22 * Math.sin(tau * root * t)) *
          Math.min(1, 22 * t) *
          Math.exp(-8 * t),
      );
    const tone = root * [2, 2.9966, 2.3784, 3.5636][b % 4];
    for (const [delay, vol, pan] of [
      [0, 0.115, b % 2 ? 0.32 : -0.28],
      [beat * 0.75, 0.037, -0.42],
    ]) {
      play(
        at + beat * 0.28 + delay,
        0.45,
        pan,
        (t) =>
          vol *
          Math.min(1, t * 240) *
          Math.exp(-t * 11) *
          (Math.sin(tau * tone * t) +
            0.31 * Math.sin(tau * tone * 2 * t) * Math.exp(-t * 8)),
      );
    }
  }
  for (const at of cuts.slice(1)) {
    let z = 0;
    play(at - 0.19, 0.245, 0.35, (t) => {
      z += 0.15 * (noise() - z);
      return 0.22 * z * Math.sin(Math.PI * Math.min(1, t / 0.245)) ** 2;
    });
    play(
      at,
      0.115,
      -0.15,
      (t) =>
        0.17 * Math.sin(tau * (860 * t - 1800 * t * t)) * Math.exp(-t * 46),
    );
  }
  const bytes = Buffer.alloc(44 + n * 4);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(2, 22);
  bytes.writeUInt32LE(sr, 24);
  bytes.writeUInt32LE(sr * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / (sr * 0.014), (n - i) / (sr * 0.48));
    bytes.writeInt16LE(
      Math.round(Math.tanh(left[i] * 1.35) * fade * 32767),
      44 + i * 4,
    );
    bytes.writeInt16LE(
      Math.round(Math.tanh(right[i] * 1.35) * fade * 32767),
      46 + i * 4,
    );
  }
  writeFileSync(file, bytes);
}
