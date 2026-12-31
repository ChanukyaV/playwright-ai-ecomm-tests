#!/usr/bin/env node
// Tutorial enhancer. Edits only where edits.json says so; everything else is the original recording.
// Usage: node enhance.mjs <probe|prepare|analyze|words|frames|check|stills|build|verify> <video> [options]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(HERE, "..", "templates");
const HF = "hyperframes@0.10.84";
const CHANNEL = "Chanukya AI";
// A transition covers TRANSITION seconds of the recording and holds the recording still for HOLD seconds under the slide.
// The template lasts TRANSITION + HOLD.
const TRANSITION = 1.6, HOLD = 1, EASE = 0.8, MAX_SCALE = 1.6, STATIC_MIN = 15;
const MODELS = path.join(os.homedir(), ".cache", "whisper");

const [cmd, videoArg, ...rest] = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = rest.indexOf("--" + name);
  if (i < 0) return dflt;
  const v = rest[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
};
const die = (m) => { console.error("ERROR: " + m); process.exit(1); };
if (!cmd || !videoArg) die("usage: enhance.mjs <probe|prepare|analyze|words|frames|check|stills|build|verify> <video> [options]");
const original = path.resolve(videoArg);
if (!fs.existsSync(original)) die("video not found: " + original);
const work = path.join(path.dirname(original), path.parse(original).name + "-enhanced");
fs.mkdirSync(work, { recursive: true });
const W = (...p) => path.join(work, ...p);
// `prepare` writes a 16:9 copy with private details covered; once it exists, every other command works from it.
const video = cmd !== "prepare" && fs.existsSync(W("prepared.mp4")) ? W("prepared.mp4") : original;
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hms = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60); return `${m}:${String(Math.floor(t % 60)).padStart(2, "0")}`; };
const fmt = (t) => `${hms(t)} (${t.toFixed(1)}s)`;

function run(bin, args, { cwd = work, onData, shell = false, env } = {}) {
  return new Promise((ok, bad) => {
    const p = spawn(...(shell ? [[bin, ...args].join(" ")] : [bin, args]), { cwd, shell, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const out = []; let err = "";
    p.stdout.on("data", (d) => (onData ? onData(d) : out.push(d)));
    p.stderr.on("data", (d) => { err += d; if (err.length > 8e6) err = err.slice(-4e6); });
    p.on("error", bad);
    p.on("close", (c) => c === 0 ? ok({ out: Buffer.concat(out), err }) : bad(new Error(`${bin} exited ${c}\n${(err + Buffer.concat(out)).slice(-2500)}`)));
  });
}
const ff = (args, o) => run("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args], o);
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

async function probe(file = video) {
  const { out } = await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]);
  const j = JSON.parse(out), v = j.streams.find((s) => s.codec_type === "video"), a = j.streams.find((s) => s.codec_type === "audio");
  if (!v) die("no video stream");
  const q = (s) => { const [x, y] = String(s).split("/").map(Number); return y ? x / y : x; };
  let fps = v.r_frame_rate, avg = q(v.avg_frame_rate);
  const vfr = !(q(fps) <= 121 && Math.abs(q(fps) - avg) / avg < 0.01);
  if (vfr) fps = String([24, 25, 30, 50, 60].reduce((b, c) => (Math.abs(c - avg) < Math.abs(b - avg) ? c : b)));
  const rotated = (v.side_data_list || []).some((s) => Math.abs(s.rotation) === 90);
  return { width: v.width, height: v.height, fps, fpsN: q(fps), vfr, duration: Number(j.format.duration), rotated,
    transfer: v.color_transfer || "", full: v.color_range === "pc" || /^yuvj/.test(v.pix_fmt), sd: /smpte170m|bt470bg/.test(v.color_space || ""), audio: a ? { codec: a.codec_name, rate: +a.sample_rate, channels: a.channels, bitrate: +a.bit_rate || null } : null };
}
function guard(p) {
  if (p.rotated || Math.abs(p.width / p.height - 16 / 9) > 0.01) die(`recording is ${p.width}x${p.height}, not 16:9. Ask the user, then use the prepare command.`);
  if (!p.audio) die("recording has no audio track");
  if (/smpte2084|arib-std-b67/.test(p.transfer)) die("HDR recording: convert to SDR first");
}

// ---------- prepare ----------
// --crop w:h:x:y       keep this part (source pixels), only to drop empty borders
// --cover "a,b,x,y,w,h,RRGGBB;..."   cover a source-pixel box from a to b seconds
async function prepare() {
  const p = await probe(), crop = opt("crop"), cover = opt("cover"), [cw, ch] = crop ? crop.split(":").map(Number) : [p.width, p.height];
  const boxes = (cover ? cover.split(";") : []).map((c) => { const [a, b, x, y, w, h, col] = c.split(","); return `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=0x${col}:t=fill:enable='between(t,${a},${b})'`; });
  const H = Math.max(1080, ch - (ch % 2)) , Wd = Math.round((H * 16) / 9 / 2) * 2, k = Math.min(Wd / cw, H / ch), ev = (v) => Math.round(v / 2) * 2;
  const w = ev(cw * k), h = ev(ch * k), x = ev((Wd - w) / 2), y = ev((H - h) / 2);
  const vf = [`fps=${p.fps}`, ...boxes, ...(crop ? [`crop=${crop}`] : []), `scale=${w}:${h}:flags=lanczos:in_range=${p.full ? "pc" : "tv"}:out_range=tv:in_color_matrix=${p.sd ? "bt601" : "bt709"}:out_color_matrix=bt709`, `pad=${Wd}:${H}:${x}:${y}:color=0x0a1224`, "setsar=1", "format=yuv420p"].join(",");
  await ff(["-i", original, "-map", "0:v:0", "-map", "0:a:0", "-vf", vf, ...enc(p).filter((a) => a !== "-an").map((a) => (a === "17" ? "13" : a)), "-c:a", "copy", "prepared.part.mp4"]);
  fs.renameSync(W("prepared.part.mp4"), W("prepared.mp4"));
  console.log(`${W("prepared.mp4")}\n${Wd}x${H}; picture ${w}x${h} at ${x},${y}, scale ${k.toFixed(4)} both ways`);
}

// ---------- analyze ----------
async function model(name, url) {
  const f = path.join(MODELS, name);
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(MODELS, { recursive: true });
  console.log(`Downloading ${name} (once, then cached in ${MODELS}) ...`);
  await run("curl", ["-sL", "--fail", "-o", f + ".part", url]);
  fs.renameSync(f + ".part", f);
  return f;
}
const esc = (p) => p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\\\'");
const camArg = () => {
  const s = opt("webcam");
  if (!s || s === "none" || s === true) return null;
  // "x,y,w,h" or, if it moves, "x,y,w,h,from;x,y,w,h,from" with from in seconds
  return s.split(";").map((c) => {
    const [x, y, w, h, from = 0] = c.split(",").map(Number);
    if (![x, y, w, h].every((n) => n >= 0 && n <= 1)) die("--webcam x,y,w,h must be fractions 0-1");
    return { x, y, w, h, from };
  });
};
const camAt = (cam, t) => (Array.isArray(cam) ? cam.filter((c) => c.from <= t).pop() || cam[0] : cam || null);

async function motion(cam) {
  // One small gray frame per second, webcam masked, compared with the frame that started the current static run.
  const w = 320, h = 180, size = w * h;
  let buf = Buffer.alloc(0), t = 0, anchor = null, prev = null, start = 0;
  const runs = [], changes = [];
  const maskFor = (cam) => { const masked = (i) => cam && (i % w) >= cam.x * w - 1 && (i % w) <= (cam.x + cam.w) * w + 1 && Math.floor(i / w) >= cam.y * h - 1 && Math.floor(i / w) <= (cam.y + cam.h) * h + 1;
    return Uint8Array.from({ length: size }, (_, i) => (masked(i) ? 0 : 1)); };
  const spots = Array.isArray(cam) ? cam : [cam], masks = spots.map(maskFor);
  let mask = masks[0];
  const diff = (a, b) => { let n = 0; for (let i = 0; i < size; i++) if (mask[i] && Math.abs(a[i] - b[i]) > 14) n++; return n / size; };
  const close = (end) => { if (end - start >= STATIC_MIN) runs.push({ start, end }); };
  const frame = (f) => {
    mask = masks[Math.max(0, spots.filter((c) => c && c.from <= t).length - 1)];
    if (prev && diff(f, prev) > 0.25) changes.push(t);
    if (!anchor) { anchor = f; start = t; } else if (diff(f, anchor) > 0.02) { close(t); anchor = f; start = t; }
    prev = f; t++;
  };
  const font = process.platform === "win32" ? ":fontfile='C\\:/Windows/Fonts/arial.ttf'" : "";
  await ff(["-i", video, "-filter_complex",
    `[0:v]fps=1,split[a][b];[a]scale=${w}:${h},format=gray[m];[b]select='not(mod(n\\,20))',scale=480:270,drawtext=text='%{pts\\:hms}'${font}:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.7:x=6:y=6,tile=4x4[s]`,
    "-map", "[m]", "-f", "rawvideo", "-", "-map", "[s]", "-fps_mode", "vfr", "-q:v", "3", "sheet-%02d.jpg"], {
    onData: (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= size) { frame(Buffer.from(buf.subarray(0, size))); buf = buf.subarray(size); } } });
  close(t);
  return { static: runs, changes };
}
async function pauses() {
  const { err } = await ff(["-i", video, "-vn", "-af", "silencedetect=noise=-35dB:d=0.4", "-f", "null", "-"]);
  const s = [...err.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => +m[1]), e = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  return s.map((x, i) => ({ start: Math.max(0, x), end: e[i] ?? x + 0.4 }));
}
async function transcribe(silences) {
  const name = opt("model", "base.en"), lang = opt("language", "en");
  if (lang !== "en" && /\.en$/.test(name)) die("the .en models are English only; use --model small for other languages");
  const m = await model(`ggml-${name}.bin`, `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${name}.bin`);
  // The model costs the same for 3s or 28s of speech, so pack speech into 28s blocks that break at pauses, each padded with silence.
  const RATE = 16000, BLOCK = 28, size = BLOCK * RATE * 2;
  await ff(["-i", video, "-vn", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "speech.raw"]);
  const raw = fs.readFileSync(W("speech.raw")), end = raw.length / 2 / RATE, mids = silences.map((s) => (s.start + s.end) / 2), blocks = [];
  for (let a = 0; a < end - 0.1;) {
    const b = end - a <= BLOCK - 0.5 ? end : mids.filter((x) => x > a + 5 && x <= a + BLOCK - 0.5).pop() ?? a + BLOCK - 0.5;
    blocks.push({ a, b }); a = b;
  }
  const packed = Buffer.alloc(blocks.length * size);
  blocks.forEach((k, i) => raw.copy(packed, i * size, Math.round(k.a * RATE) * 2, Math.round(k.b * RATE) * 2));
  fs.writeFileSync(W("speech.raw"), packed); fs.rmSync(W("transcript.jsonl"), { force: true });
  await ff(["-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", "speech.raw", "-af", `asetnsamples=n=1600,whisper=model='${esc(m)}':language=${lang}:queue=${BLOCK}:destination=transcript.jsonl:format=json`, "-f", "null", "-"]);
  fs.rmSync(W("speech.raw"));
  return fs.readFileSync(W("transcript.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).flatMap((s) => {
    // Speech ends 0.5s before a block does, so a start in that tail belongs to the next block.
    const i = Math.floor((s.start / 1000 + 0.4) / BLOCK), k = blocks[i], start = k ? k.a + Math.max(0, s.start / 1000 - i * BLOCK) : 0;
    return !k || start >= k.b - 0.1 || !s.text.trim() ? [] : [{ start, end: Math.min(k.b, k.a + s.end / 1000 - i * BLOCK), text: s.text.trim() }];
  });
}
async function words() { // fine timing for a few seconds of speech
  const [a, b] = String(opt("range", "")).split(",").map(Number);
  if (!(b > a && b - a <= 27)) die("--range start,end (at most 27 seconds)");
  const name = opt("model", "base.en"), m = await model(`ggml-${name}.bin`, `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${name}.bin`);
  fs.rmSync(W("words.jsonl"), { force: true });
  await ff(["-ss", String(a), "-t", String(b - a), "-i", video, "-vn", "-af", `aresample=16000,aformat=channel_layouts=mono,apad=pad_dur=1,whisper=model='${esc(m)}':language=${opt("language", "en")}:queue=29:max_len=1:destination=words.jsonl:format=json`, "-f", "null", "-"]);
  console.log(fs.readFileSync(W("words.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.text.trim()).map((x) => `${(a + x.start / 1000).toFixed(2)} ${x.text.trim()}`).join("\n"));
}
async function analyze() {
  const p = await probe(); guard(p);
  if (opt("webcam") === undefined) die("pass --webcam x,y,w,h (fractions) or --webcam none; look at the probe frames first");
  const cam = camArg(), t0 = Date.now();
  const [mo, pa] = await Promise.all([motion(cam), pauses()]);
  const t1 = Date.now(), tr = await transcribe(pa);
  fs.writeFileSync(W("analysis.json"), JSON.stringify({ ...p, webcam: cam, static: mo.static, changes: mo.changes, pauses: pa, transcript: tr }, null, 1));
  fs.writeFileSync(W("analysis.md"), [
    `# ${path.basename(original)}`, `${p.width}x${p.height}, ${p.fpsN.toFixed(2)} fps, ${fmt(p.duration)}`,
    `\n## Static screen (${STATIC_MIN}s or longer; each needs a zoom or highlight)`, ...mo.static.map((r) => `- ${r.start} to ${r.end} (${r.end - r.start}s)`),
    `\n## Large screen changes (s)`, mo.changes.join(", ") || "none",
    `\n## Pauses usable for transitions (0.5s or longer; middle, length)`, pa.filter((x) => x.end - x.start >= 0.5).map((x) => `${((x.start + x.end) / 2).toFixed(2)} (${(x.end - x.start).toFixed(1)})`).join(", ") || "none",
    `\n## Transcript (seconds)`, ...tr.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`)].join("\n"));
  console.log(`Analyzed in ${Math.round((Date.now() - t0) / 1000)}s (speech ${Math.round((Date.now() - t1) / 1000)}s): ${tr.length} transcript parts, ${mo.static.length} static stretches, ${pa.length} pauses.\n${W("analysis.md")}\nContact sheets (a frame every 20s): ${W("sheet-NN.jpg")}`);
}

async function frames(times, prefix = "frame") {
  fs.mkdirSync(W("frames"), { recursive: true });
  await pool(times, 3, (t) => ff(["-ss", String(t), "-i", video, "-frames:v", "1", "-vf", "scale=1600:900,drawgrid=w=iw/10:h=ih/10:t=1:c=red@0.6", "-q:v", "2", `frames/${prefix}-${t}.jpg`]));
  console.log("Grid lines are 0.1 apart, so coordinates read directly as fractions.\n" + times.map((t) => W("frames", `${prefix}-${t}.jpg`)).join("\n"));
}

// ---------- edit list ----------
function load(p) {
  const f = W("edits.json");
  if (!fs.existsSync(f)) die("missing " + f);
  const e = readJson(f), an = fs.existsSync(W("analysis.json")) ? readJson(W("analysis.json")) : null;
  const errors = [], warns = [], E = (m) => errors.push(m), K = (m) => warns.push(m);
  for (const k of ["zooms", "highlights", "labels", "transitions"]) e[k] = (e[k] || []).sort((a, b) => (a.start ?? a.at) - (b.start ?? b.at));
  if (e.webcam === undefined) e.webcam = an?.webcam ?? null;
  const D = p.duration;
  const moves = (Array.isArray(e.webcam) ? e.webcam : []).map((c) => c.from).filter((x) => x > 0);
  const box = (b, n) => { if (!b || ![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.x < 0 || b.y < 0 || b.w <= 0 || b.h <= 0 || b.x + b.w > 1.001 || b.y + b.h > 1.001) { E(`${n}: box must be x,y,w,h fractions inside the frame`); return false; } return true; };
  const span = (s, n, min) => { if (!(s.start >= 0 && s.end <= D + 0.05 && s.end - s.start >= min)) E(`${n}: needs start/end inside the video, at least ${min}s long`); };
  const apart = (list, n) => { for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].end) E(`${n} at ${fmt(list[i].start)} overlaps the previous one`); };
  if (!e.title?.title) E("title.title is required");
  if (e.hook) { span(e.hook, "hook", 3); if (e.hook.end - e.hook.start > 12) E("hook is longer than 12s"); }
  if (!(e.end?.takeaways?.length >= 2 && e.end.takeaways.length <= 3)) E("end.takeaways needs 2 or 3 items");
  e.trans = e.transitions.map((t, i) => ({ ...t, n: i + 1, start: t.at - TRANSITION / 2, end: t.at + TRANSITION / 2 }));
  e.trans.forEach((t) => {
    span(t, "transition", 1);
    if (an) {
      const best = an.pauses.filter((x) => x.end - x.start >= 0.5).map((x) => (x.start + x.end) / 2).sort((a, b) => Math.abs(a - t.at) - Math.abs(b - t.at))[0];
      if (!an.pauses.some((x) => t.at >= x.start && t.at <= x.end)) E(`transition "${t.title}" at ${fmt(t.at)} is over speech, and the recording is held there` + (best !== undefined ? `; nearest pause ${best.toFixed(2)}` : ""));
    }
  });
  e.zooms.forEach((z) => {
    span(z, "zoom", 3); const cam = camAt(e.webcam, z.start);
    if (moves.some((m) => m > z.start - 0.5 && m < z.end + 0.5)) E(`zoom at ${fmt(z.start)}: the webcam moves during it`);
    if (!box(z.box, `zoom at ${fmt(z.start)}`)) return;
    let s = clamp(z.scale || Math.min(1 / (z.box.w * 1.12), 1 / (z.box.h * 1.12)), 1.15, MAX_SCALE), ox, oy, v;
    const view = () => ({ x: (z.box.x - ox) * s, y: (z.box.y - oy) * s, w: z.box.w * s, h: z.box.h * s });
    const covered = () => cam && v.x < cam.x + cam.w && v.x + v.w > cam.x && v.y < cam.y + cam.h && v.y + v.h > cam.y;
    const centre = () => { const k = 1 - 1 / s; ox = clamp(z.box.x + z.box.w / 2 - 1 / (2 * s), 0, k); oy = clamp(z.box.y + z.box.h / 2 - 1 / (2 * s), 0, k); v = view(); };
    centre();
    if (covered()) { // slide the target beside the webcam, zooming a little less if it would not fit there
      const right = cam.x + cam.w / 2 > 0.5, room = (right ? cam.x : 1 - cam.x - cam.w) - 0.02;
      s = Math.max(1.15, Math.min(s, room / z.box.w)); centre();
      if (covered()) { ox = clamp(right ? z.box.x + z.box.w - (cam.x - 0.01) / s : z.box.x - (cam.x + cam.w + 0.01) / s, 0, 1 - 1 / s); v = view(); }
    }
    // (fx,fy) is the point that stays still while the zoom moves.
    const fx = ox / (1 - 1 / s), fy = oy / (1 - 1 / s);
    if (v.x < -0.01 || v.y < -0.01 || v.x + v.w > 1.01 || v.y + v.h > 1.01) K(`zoom at ${fmt(z.start)}: part of the target leaves the frame at ${s.toFixed(2)}x; use a smaller scale`);
    if (covered()) K(`zoom at ${fmt(z.start)}: webcam covers part of the target`);
    Object.assign(z, { s, fx, fy });
  });
  e.highlights.forEach((h) => { span(h, "highlight", 1.5); box(h.box, `highlight at ${fmt(h.start)}`); if (moves.some((m) => m > h.start && m < h.end)) E(`highlight at ${fmt(h.start)}: the webcam moves during it`); });
  e.labels.forEach((l) => { span(l, "label", 2); if (!l.text || l.text.length > 60) E(`label at ${fmt(l.start)}: 1-60 characters`); });
  if (e.overview) { span(e.overview, "overview", 4); if (!(e.overview.items?.length >= 2 && e.overview.items.length <= 4)) E("overview.items needs 2 to 4 items"); }
  if (e.cta) {
    const c = e.cta; span(c, "cta", 3);
    if (!(c.start <= c.like && c.like < c.share && c.share < c.subscribe && c.subscribe + 1 < c.end)) E("cta: needs start <= like < share < subscribe, and end at least 1s after subscribe");
  } else if (an?.transcript.some((x) => x.start > D * 0.8 && /subscribe/i.test(x.text))) E("the speaker says subscribe near the end: add cta (like, share, subscribe times)");
  apart(e.zooms, "zoom"); apart(e.highlights, "highlight"); apart(e.trans, "transition");
  apart([...e.labels, ...(e.overview ? [e.overview] : [])].sort((a, b) => a.start - b.start), "label/overview");
  const all = [...e.zooms, ...e.highlights, ...e.labels, ...(e.overview ? [e.overview] : [])];
  e.trans.forEach((t) => all.forEach((x) => { if (x.start < t.end && x.end > t.start) E(`edit at ${fmt(x.start)} overlaps the transition at ${fmt(t.at)}`); }));
  if (e.cta) [...all, ...e.trans].forEach((x) => { if (x.start < e.cta.end && x.end > e.cta.start) E(`edit at ${fmt(x.start)} overlaps the like/share/subscribe graphic`); });
  const inside = (a, b) => a.start >= b.start && a.end <= b.end;
  const beats = [...e.trans, ...all.filter((x) => !e.zooms.some((z) => z !== x && inside(x, z)))].sort((a, b) => a.start - b.start);
  for (let i = 3; i < beats.length; i++) if (beats[i].start - beats[i - 3].start < 60) { K(`more than 3 edits within a minute around ${fmt(beats[i].start)}`); i += 2; }
  const focus = [...e.zooms, ...e.highlights].sort((a, b) => a.start - b.start);
  for (const r of an?.static || []) {
    const hit = focus.filter((x) => x.start < r.end && x.end > r.start);
    if (!hit.length) { E(`static screen ${fmt(r.start)} to ${fmt(r.end)} has no zoom or highlight`); continue; }
    let at = r.start;
    for (const x of [...hit, { start: r.end, end: r.end }]) { if (x.start - at > 60) K(`static screen has nothing for ${Math.round(x.start - at)}s from ${fmt(at)}`); at = Math.max(at, x.end); }
  }
  return { e, errors, warns };
}
function mustLoad(p) {
  const r = load(p);
  r.warns.forEach((w) => console.log("WARN  " + w)); r.errors.forEach((w) => console.log("ERROR " + w));
  if (r.errors.length) process.exit(1);
  return r.e;
}

// ---------- overlays (ASS, drawn on a 1920x1080 canvas) ----------
const at = (t) => { const c = Math.max(0, Math.round(t * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };
const clean = (s) => String(s).replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim();
const rect = (x, y, w, h, rev) => { const p = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map((q) => q.map(Math.round).join(" ")); if (rev) p.reverse(); return `m ${p[0]} l ${p.slice(1).join(" ")}`; };
function ass(e) {
  const font = process.platform === "win32" ? "Segoe UI Semibold" : "Inter";
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\nScaledBorderAndShadow: yes\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Draw,Arial,20,&H00FFFFFF,&H00FFFFFF,&H00EED322,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1\nStyle: Panel,${font},44,&H00FFF8F4,&H00FFFFFF,&H1824120A,&H1824120A,0,0,0,0,100,100,0,0,4,0,26,1,90,90,90,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const line = (s, st, t, layer = 0) => `Dialogue: ${layer},${at(s.start)},${at(s.end)},${st},,0,0,0,,${t}\n`;
  let hl = head, ui = head;
  for (const h of e.highlights) {
    const pad = 8, x = Math.max(4, h.box.x * 1920 - pad), y = Math.max(4, h.box.y * 1080 - pad), w = Math.min(1916 - x, h.box.w * 1920 + pad * 2), hh = Math.min(1076 - y, h.box.h * 1080 + pad * 2);
    if (h.style === "spotlight") hl += line(h, "Draw", `{\\pos(0,0)\\fad(350,350)\\bord0\\1c&H1A0A04&\\1a&H70&\\p1}${rect(0, 0, 1920, 1080)} ${rect(x, y, w, hh, true)}`);
    // The outline is a filled frame (outer minus inner), so the text inside stays untouched.
    hl += line(h, "Draw", `{\\pos(0,0)\\fad(300,300)\\bord0\\1c&HEED322&\\p1}${rect(x, y, w, hh)} ${rect(x + 4, y + 4, w - 8, hh - 8, true)}`, 1);
  }
  const an = { bl: 1, br: 3, tl: 7, tr: 9 };
  const pos = (p, t) => { const cam = camAt(e.webcam, t); p = an[p] ? p : "bl"; if (cam) { const c = (cam.y + cam.h / 2 > 0.5 ? "b" : "t") + (cam.x + cam.w / 2 > 0.5 ? "r" : "l"); if (c === p) p = c === "bl" ? "br" : "bl"; } return an[p]; };
  for (const l of e.labels) ui += line(l, "Panel", `{\\an${pos(l.position, l.start)}\\fad(250,250)}${clean(l.text)}`);
  if (e.overview) ui += line(e.overview, "Panel", `{\\an${pos(e.overview.position, e.overview.start)}\\fad(350,350)\\c&HEED322&}${clean(e.overview.heading || "In this video")}{\\c&HFFF8F4&}${e.overview.items.map((i) => "\\N•  " + clean(i)).join("")}`);
  fs.writeFileSync(W("hl.ass"), hl); fs.writeFileSync(W("ui.ass"), ui);
}

// ---------- cards ----------
async function card(kind, vars, name, fps, alpha, duration) {
  const src = path.join(TEMPLATES, kind), html = fs.readFileSync(path.join(src, "index.html"), "utf8").replace(/data-duration="[\d.]+"/g, (m) => (duration ? `data-duration="${duration}"` : m));
  const key = createHash("sha1").update(html).update(JSON.stringify([vars, fps, HF])).digest("hex").slice(0, 10);
  const out = `cards/${name}-${key}.${alpha ? "mov" : "mp4"}`;
  if (fs.existsSync(W(out))) return out;
  fs.mkdirSync(W("cards"), { recursive: true });
  const dir = W("cards", `${name}-project`);
  fs.cpSync(src, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
  fs.writeFileSync(path.join(dir, "vars.json"), JSON.stringify(vars));
  const tmp = `render.${alpha ? "mov" : "mp4"}`;
  console.log(`Rendering ${name} ...`);
  await run("npx", ["--yes", HF, "render", "--output", tmp, "--format", alpha ? "mov" : "mp4", "--fps", fps, "--workers", "1", "--quality", "looks", "--variables-file", "vars.json", "--strict-variables"],
    { cwd: dir, shell: process.platform === "win32", env: { HYPERFRAMES_NO_TELEMETRY: "1" } });
  fs.renameSync(path.join(dir, tmp), W(out));
  return out;
}
async function cards(e, p, { ends = true } = {}) {
  const c = { trans: [] };
  if (ends) {
    c.title = await card("title", { title: e.title.title, subtitle: e.title.subtitle || "", channel: CHANNEL }, "title", p.fps);
    const [t1, t2, t3 = ""] = e.end.takeaways;
    c.end = await card("end", { t1, t2, t3, channel: CHANNEL }, "end", p.fps);
  }
  if (e.cta) {
    const k = e.cta, at = (t) => +(t - k.start).toFixed(2), d = +(k.end - k.start).toFixed(2);
    c.cta = await card("cta", { like: at(k.like), share: at(k.share), subscribe: at(k.subscribe), out: +(d - 0.35).toFixed(2) }, "cta", p.fps, true, d);
  }
  for (const t of e.trans) c.trans.push(await card("transition", { number: String(t.n).padStart(2, "0"), title: t.title }, `transition-${t.n}`, p.fps, true));
  return c;
}

// ---------- segments ----------
const enc = (p) => ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-g", String(Math.round(p.fpsN * 2)), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-video_track_timescale", "90000"];
const hits = (list, s, n, fps) => list.some((x) => x.start < (s + n) / fps && x.end > s / fps);
function graph(e, p, s, n, { zoom, trans, cta, still } = {}) {
  const { width: w, height: h, fpsN } = p, cam = camAt(e.webcam, s / fpsN), hl = hits(e.highlights, s, n, fpsN), ui = hits([...e.labels, ...(e.overview ? [e.overview] : [])], s, n, fpsN);
  let g = `[0:v]fps=${p.fps}:start_time=0,tpad=stop=-1:stop_mode=clone,setpts=PTS+${s},${toTv(p)}format=yuv420p`;
  if (hl || zoom) {
    const fx = [];
    // Blank the webcam in the picture being zoomed, or an enlarged second copy would slide out from under the pinned one.
    if (zoom && cam) { const m = 6; fx.push(`drawbox=x=${Math.floor(cam.x * w) - m}:y=${Math.floor(cam.y * h) - m}:w=${Math.ceil(cam.w * w) + 2 * m}:h=${Math.ceil(cam.h * h) + 2 * m}:color=${zoom.patch || "black"}:t=fill`); }
    if (hl) fx.push("ass=hl.ass");
    if (zoom) {
      const T = n / fpsN, tt = `(on/${fpsN})`, u = `clip(min(${tt}\\,${T}-${tt})/${EASE}\\,0\\,1)`;
      const k = still ? `${1 - 1 / zoom.s}` : `(1-1/(1+${zoom.s - 1}*${u}*${u}*(3-2*${u})))`;
      const X = `W*${zoom.fx}*${k}`, Y = `H*${zoom.fy}*${k}`, R = `(${X}+W*(1-${k}))`, B = `(${Y}+H*(1-${k}))`;
      fx.push(`perspective=x0=${X}:y0=${Y}:x1=${R}:y1=${Y}:x2=${X}:y2=${B}:x3=${R}:y3=${B}:interpolation=cubic:sense=source:eval=frame`);
    }
    if (cam) {
      const ev = (v) => Math.floor(v / 2) * 2, cx = ev(cam.x * w), cy = ev(cam.y * h), cw = Math.min(w - cx, ev(cam.w * w) + 2), ch = Math.min(h - cy, ev(cam.h * h) + 2);
      g += `,split[m][c];[c]crop=${cw}:${ch}:${cx}:${cy}[cam];[m]${fx.join(",")}[z];[z][cam]overlay=${cx}:${cy}`;
    } else g += "," + fx.join(",");
  }
  // Repeat the frame at the middle of the transition, while the slide covers the screen.
  if (trans) g += `,loop=loop=${holdFrames(p)}:size=1:start=${Math.round(n / 2)},setpts=N/(${p.fps}*TB)+${s}`;
  if (trans || cta) g += `[b];[1:v]fps=${p.fps},scale=${w}:${h},setpts=PTS+${s}[t];[b][t]overlay=0:0:eof_action=pass`;
  if (ui) g += ",ass=ui.ass";
  return g + `,setpts=PTS-${s},format=yuv420p[v]`;
}
// Output is standard bt709 video range; convert recordings that are full range or bt601 so contrast and colour stay the same.
const toTv = (p) => (p.full || p.sd ? `scale=in_range=${p.full ? "pc" : "tv"}:out_range=tv:in_color_matrix=${p.sd ? "bt601" : "bt709"}:out_color_matrix=bt709,` : "");
async function patches(e, p) { // most common colour just around the webcam, so the blanked area blends in
  await pool(e.zooms.filter((z) => e.webcam), 2, async (z) => {
    const c = camAt(e.webcam, z.start), w = 480, h = 270, x0 = Math.floor(c.x * w) - 6, x1 = Math.ceil((c.x + c.w) * w) + 6, y0 = Math.floor(c.y * h) - 6, y1 = Math.ceil((c.y + c.h) * h) + 6, n = {};
    const { out } = await ff(["-v", "error", "-ss", String((z.start + z.end) / 2), "-i", video, "-frames:v", "1", "-vf", `scale=${w}:${h}:in_color_matrix=bt709,format=rgb24`, "-f", "rawvideo", "-"]);
    const add = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 3, q = [0, 1, 2].map((d) => out[i + d]), key = q.map((v) => v >> 3).join(); (n[key] ||= []).push(q); };
    for (let d = 0; d < 3; d++) { for (let x = x0; x <= x1; x++) add(x, y0 + d), add(x, y1 - d); for (let y = y0; y <= y1; y++) add(x0 + d, y), add(x1 - d, y); }
    const top = Object.values(n).sort((a, b) => b.length - a.length)[0];
    z.patch = "0x" + [0, 1, 2].map((d) => Math.round(top.reduce((s, q) => s + q[d], 0) / top.length).toString(16).padStart(2, "0")).join("");
  });
}
const holdFrames = (p) => Math.round(HOLD * p.fpsN);
const seek = (s, p) => ["-ss", String(Math.max(0, (s - 0.25) / p.fpsN)), "-i", video];
function segments(e, p, c, from, to) {
  const F = (t) => clamp(Math.round(t * p.fpsN), from, to);
  const special = [...e.zooms.map((z) => ({ s: F(z.start), t: F(z.end), zoom: z })), ...e.trans.map((t, i) => ({ s: F(t.start), t: F(t.end), trans: c.trans[i] })), ...(e.cta ? [{ s: F(e.cta.start), t: F(e.cta.end), cta: c.cta }] : [])].filter((x) => x.t > x.s).sort((a, b) => a.s - b.s);
  const out = [], plain = (a, b) => { const max = Math.round(60 * p.fpsN); for (; a < b; a += max) out.push({ s: a, t: Math.min(b, a + max) }); };
  let at = from;
  for (const x of special) { plain(at, x.s); out.push(x); at = x.t; }
  plain(at, to);
  return out;
}
const st = fs.statSync(video), srcKey = `${st.size}-${st.mtimeMs}`;
async function encodeSegs(segs, e, p) {
  fs.mkdirSync(W("segments"), { recursive: true });
  const jobs = Number(opt("jobs", os.freemem() > 2.5e9 ? 2 : 1)), assText = fs.readFileSync(W("hl.ass"), "utf8") + fs.readFileSync(W("ui.ass"), "utf8");
  let done = 0;
  await pool(segs, jobs, async (g) => {
    const n = g.t - g.s, frames = n + (g.trans ? holdFrames(p) : 0), fc = graph(e, p, g.s, n, g), args = [...seek(g.s, p), ...(g.trans || g.cta ? ["-i", g.trans || g.cta] : []), "-filter_complex", fc, "-map", "[v]", "-frames:v", String(frames), ...enc(p)];
    const key = createHash("sha1").update(JSON.stringify([srcKey, args, /ass=/.test(fc) ? assText : ""])).digest("hex").slice(0, 16);
    g.file = `segments/${key}.mp4`;
    if (!fs.existsSync(W(g.file))) { await ff([...args, `segments/${key}.part.mp4`]); fs.renameSync(W(`segments/${key}.part.mp4`), W(g.file)); }
    if (++done % 5 === 0 || done === segs.length) console.log(`Video parts ${done}/${segs.length}`);
  });
}
async function conform(file, name, p) { // card -> same codec settings as the recording
  const out = file.replace(/\.\w+$/, `-${p.width}.mp4`);
  if (!fs.existsSync(W(out))) await ff(["-i", file, "-vf", `scale=${p.width}:${p.height}:out_color_matrix=bt709:out_range=tv,fps=${p.fps},format=yuv420p`, ...enc(p), out]);
  const { out: o } = await run("ffprobe", ["-v", "error", "-count_packets", "-select_streams", "v", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", out]);
  return { file: out, n: parseInt(String(o), 10) };
}

async function build() {
  const p = await probe(); guard(p); const e = mustLoad(p), t0 = Date.now(); ass(e); await patches(e, p);
  const total = Math.floor(p.duration * p.fpsN), range = opt("range");
  const [a, b] = range ? range.split(",").map((x) => clamp(Math.round(x * p.fpsN), 0, total)) : [0, total];
  if (!(b > a)) die("--range must be start,end in seconds");
  if (range) e.trans = e.trans.filter((t) => t.start * p.fpsN >= a && t.end * p.fpsN <= b), e.zooms = e.zooms.filter((z) => z.start * p.fpsN >= a && z.end * p.fpsN <= b);
  if (range && e.cta && (e.cta.start * p.fpsN < a || e.cta.end * p.fpsN > b)) e.cta = null;
  const c = await cards(e, p, { ends: !range }), body = segments(e, p, c, a, b), parts = [], sec = (n) => (n / p.fpsN).toFixed(6);
  const hook = !range && e.hook ? { s: Math.round(e.hook.start * p.fpsN), t: Math.round(e.hook.end * p.fpsN) } : null;
  const bare = { ...e, highlights: [], labels: [], overview: null };
  if (hook) { await encodeSegs([hook], bare, p); parts.push(hook.file); }
  const title = range ? null : await conform(c.title, "title", p), end = range ? null : await conform(c.end, "end", p);
  if (title) parts.push(title.file);
  await encodeSegs(body, e, p); parts.push(...body.map((s) => s.file));
  if (end) parts.push(end.file);
  fs.writeFileSync(W("parts.txt"), parts.map((f) => `file '${f}'`).join("\n"));
  // Voice: one continuous take, no filters or gain. Only silence is added under the cards.
  const { rate, channels } = p.audio, lay = channels === 1 ? "mono" : "stereo", af = `aresample=${rate}:async=1:first_pts=0`, au = [];
  let fc = `[0:a]${af},apad[src];[src]asplit=${hook ? 2 : 1}[b0]${hook ? "[h0]" : ""};`;
  const quiet = (n, l) => { fc += `anullsrc=r=${rate}:cl=${lay},atrim=duration=${sec(n)}[${l}];`; au.push(`[${l}]`); };
  if (hook) { const d = (hook.t - hook.s) / p.fpsN; fc += `[h0]atrim=start=${sec(hook.s)}:end=${sec(hook.t)},asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st=${(d - 0.08).toFixed(3)}:d=0.08[h];`; au.push("[h]"); }
  if (title) quiet(title.n, "q1");
  // Same frame as the picture hold: middle of each transition segment.
  const hf = holdFrames(p), cuts = body.filter((g) => g.trans).map((g) => g.s + Math.round((g.t - g.s) / 2)), pieces = [a, ...cuts, b];
  if (cuts.length) fc += `[b0]asplit=${pieces.length - 1}${cuts.map((_, i) => `[c${i}]`).join("")}[c${cuts.length}];`;
  for (let i = 0; i + 1 < pieces.length; i++) {
    const d = (pieces[i + 1] - pieces[i]) / p.fpsN, join = (i ? ",afade=t=in:d=0.02" : "") + (i + 2 < pieces.length ? `,afade=t=out:st=${(d - 0.02).toFixed(4)}:d=0.02` : "");
    if (i) quiet(hf, `p${i}`);
    fc += `[${cuts.length ? "c" + i : "b0"}]atrim=start=${sec(pieces[i])}:end=${sec(pieces[i + 1])},asetpts=PTS-STARTPTS${join}[b${i + 1}];`; au.push(`[b${i + 1}]`);
  }
  if (end) quiet(end.n, "q2");
  fc += `${au.join("")}concat=n=${au.length}:v=0:a=1[a]`;
  const out = range ? `preview-${a}-${b}.mp4` : `${path.parse(original).name}-enhanced.mp4`;
  console.log("Joining parts and voice ...");
  await ff(["-i", video, "-f", "concat", "-safe", "0", "-i", "parts.txt", "-filter_complex", fc, "-map", "1:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", channels === 1 ? "192k" : "320k", "-movflags", "+faststart", out]);
  const offset = ((hook ? hook.t - hook.s : 0) + (title ? title.n : 0)) / p.fpsN;
  if (!range) {
    fs.writeFileSync(W("build.json"), JSON.stringify({ out, offset, bodyFrames: b - a, frames: Math.round(offset * p.fpsN) + b - a + cuts.length * hf + end.n }));
    fs.writeFileSync(W("chapters.txt"), ["0:00 Introduction", ...e.trans.map((t, i) => `${hms(t.start + offset + i * HOLD)} ${t.title}`)].join("\n") + "\n");
  }
  console.log(`Done in ${Math.round((Date.now() - t0) / 1000)}s: ${W(out)}`);
}

async function stills() {
  const p = await probe(); guard(p); const e = mustLoad(p); ass(e); await patches(e, p);
  const c = await cards(e, p); fs.mkdirSync(W("stills"), { recursive: true });
  const jobs = [];
  const mid = (x, k) => jobs.push({ t: (x.start + x.end) / 2, k });
  e.zooms.forEach((z) => mid(z, "zoom")); e.highlights.forEach((z) => mid(z, "highlight")); e.labels.forEach((z) => mid(z, "label")); if (e.overview) mid(e.overview, "overview");
  const made = [];
  await pool(jobs, 2, async ({ t, k }) => {
    const s = Math.round(t * p.fpsN), f = `stills/${String(Math.round(t)).padStart(5, "0")}-${k}.jpg`; made.push(f);
    await ff([...seek(s, p), "-filter_complex", graph(e, p, s, 1, { zoom: e.zooms.find((z) => z.start <= t && z.end >= t), still: true }), "-map", "[v]", "-frames:v", "1", "-q:v", "2", f]);
  });
  if (e.cta) { // shown over the recording, just before it leaves
    const t = e.cta.end - 0.6, s = Math.round(t * p.fpsN), f = "stills/card-cta.jpg"; made.push(f);
    await ff([...seek(s, p), "-ss", (t - e.cta.start).toFixed(2), "-i", c.cta, "-filter_complex", graph(e, p, s, 1, { cta: true }), "-map", "[v]", "-frames:v", "1", "-q:v", "2", f]);
  }
  for (const [f, t, n] of [[c.title, 2.5, "title"], [c.end, 5, "end"], ...c.trans.map((x, i) => [x, 0.8, `transition-${i + 1}`])]) { const o = `stills/card-${n}.jpg`; await ff(["-ss", String(t), "-i", f, "-frames:v", "1", "-q:v", "2", o]); made.push(o); }
  console.log(made.sort().map((f) => W(f)).join("\n"));
}

async function verify() {
  const p = await probe(), e = mustLoad(p), b = readJson(W("build.json")), out = W(b.out), q = await probe(out), bad = [];
  const ok = (n, c, d) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}: ${d}`); if (!c) bad.push(n); };
  ok("format", q.width === p.width && q.height === p.height && Math.abs(q.fpsN - p.fpsN) < 0.01, `${q.width}x${q.height} at ${q.fpsN.toFixed(2)} fps`);
  ok("length", Math.abs(q.duration - b.frames / p.fpsN) < 0.1, `${fmt(q.duration)}, original ${fmt(p.duration)}`);
  ok("audio format", q.audio?.rate === p.audio.rate && q.audio.channels === Math.min(2, p.audio.channels), `${q.audio?.rate} Hz, ${q.audio?.channels} ch`);
  const loud = async (f, ss, t) => { const { err } = await ff(["-ss", String(ss), "-t", String(t), "-i", f, "-vn", "-af", "ebur128", "-f", "null", "-"]); return +[...err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()[1]; };
  const [l1, l2] = await Promise.all([loud(video, 0, p.duration), loud(out, b.offset, p.duration)]);
  ok("voice loudness", Math.abs(l1 - l2) < 0.3, `${l1} LUFS original, ${l2} LUFS enhanced`);
  const busy = [...e.zooms, ...e.highlights, ...e.labels, ...e.trans, ...(e.cta ? [e.cta] : []), ...(e.overview ? [e.overview] : [])];
  const place = (t) => b.offset + t + HOLD * e.trans.filter((x) => x.at <= t).length; // recording time -> finished video time
  const pcm = async (f, ss) => { const { out: o } = await ff(["-ss", String(ss), "-t", "4", "-i", f, "-vn", "-ac", "1", "-ar", "4000", "-f", "s16le", "-"]); return new Int16Array(o.buffer.slice(o.byteOffset, o.byteOffset + (o.length & ~1))); };
  for (const g of [0.05, 0.5, 0.92]) {
    let t = p.duration * g; for (let i = 0; i < p.duration && (busy.some((x) => t > x.start - 1 && t < x.end + 1) || e.trans.some((x) => t > x.start - 6 && t < x.end + 1)); i++) t = (t + 1) % (p.duration - 1);
    const fr = Math.round(t * p.fpsN), s1 = (fr - 0.25) / p.fpsN, s2 = place(s1);
    const { err } = await ff(["-ss", String(s1), "-i", video, "-ss", String(s2), "-i", out, "-filter_complex", `[0:v]${toTv(p)}format=yuv420p,settb=AVTB,setpts=0[a];[1:v]format=yuv420p,settb=AVTB,setpts=0[b];[a][b]ssim`, "-frames:v", "1", "-f", "null", "-"]);
    const ssim = +(/All:([\d.]+)/.exec(err)?.[1] ?? 0); ok(`picture unchanged at ${fmt(t)}`, ssim > 0.95, `SSIM ${ssim}`);
    const a0 = Math.min(t, p.duration - 5), [x, y] = await Promise.all([pcm(video, a0), pcm(out, place(a0))]);
    let best = -2, lag = 0; for (let L = -800; L <= 800; L++) { let xy = 0, xx = 1, yy = 1; for (let i = 800; i < Math.min(x.length, y.length) - 800; i++) { xy += x[i] * y[i + L]; xx += x[i] ** 2; yy += y[i + L] ** 2; } const r = xy / Math.sqrt(xx * yy); if (r > best) { best = r; lag = L; } }
    if (Math.max(...x.map(Math.abs)) < 200) console.log(`SKIP  voice sync at ${fmt(a0)}: silent there`); else ok(`voice sync at ${fmt(a0)}`, best > 0.9 && Math.abs(lag / 4) <= 25, `${(lag / 4).toFixed(0)} ms, match ${best.toFixed(3)}`);
  }
  if (bad.length) process.exit(1);
}

const cmds = {
  probe: async () => { const p = await probe(); console.log(JSON.stringify(p, null, 1) + `\nWork folder: ${work}`); guard(p); if (p.duration > 2) await frames([0.05, 0.35, 0.65, 0.95].map((x) => Math.round(p.duration * x)), "probe"); },
  prepare, words, analyze, stills, build, verify,
  frames: async () => { const s = opt("at"); if (!s || s === true) die("--at 12,45.5,..."); await frames(s.split(",").map(Number)); },
  check: async () => { const p = await probe(); guard(p); const e = mustLoad(p); console.log(`OK: ${e.zooms.length} zooms, ${e.highlights.length} highlights, ${e.labels.length} labels, ${e.trans.length} transitions`); },
};
if (!cmds[cmd]) die("unknown command " + cmd);
await cmds[cmd]().catch((x) => die(x.message));
