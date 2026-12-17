// Writes icon.png (512x512): an orange dial (arc, ticks, needle) on night blue. No dependencies.
//   node test/make-icon.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const N = 512, SS = 3, C = N / 2;
const BG = [0x0d, 0x10, 0x20], FG = [0xff, 0x7a, 0x1a];
const START = (200 * Math.PI) / 180, END = (340 * Math.PI) / 180; // upper arc, 140 degrees
const segDist = (x, y, a, b, c, d) => {
  const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)));
  return Math.hypot(x - (a + t * (c - a)), y - (b + t * (d - b)));
};
const cy = 350; // dial centre, a bit low so the arc sits in the middle
const ang = (x, y) => { let a = Math.atan2(y - cy, x - C); if (a < 0) a += 2 * Math.PI; return a; };
function inside(x, y) {
  const r = Math.hypot(x - C, y - cy), a = ang(x, y);
  if (Math.abs(r - 190) <= 14 && a >= START && a <= END) return true; // arc
  for (let i = 0; i <= 8; i++) { // ticks
    const t = START + ((END - START) * i) / 8, big = i % 4 === 0, r0 = big ? 128 : 146, r1 = 166;
    if (segDist(x, y, C + r0 * Math.cos(t), cy + r0 * Math.sin(t), C + r1 * Math.cos(t), cy + r1 * Math.sin(t)) <= (big ? 9 : 6)) return true;
  }
  const n = (300 * Math.PI) / 180; // needle
  if (segDist(x, y, C, cy, C + 170 * Math.cos(n), cy + 170 * Math.sin(n)) <= 8) return true;
  return r <= 26; // hub
}
const raw = Buffer.alloc(N * (N * 3 + 1));
for (let y = 0; y < N; y++) {
  raw[y * (N * 3 + 1)] = 0;
  for (let x = 0; x < N; x++) {
    let hit = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) if (inside(x + (i + 0.5) / SS, y + (j + 0.5) / SS)) hit++;
    const k = hit / (SS * SS), o = y * (N * 3 + 1) + 1 + x * 3;
    for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] + (FG[c] - BG[c]) * k);
  }
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), sum = Buffer.alloc(4);
  len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, sum]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(new URL("../icon.png", import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
