#!/usr/bin/env node
/**
 * Turns the clips and photos listed in media/loops.json into the files the site plays.
 *
 *   node tools/make-loops.mjs --from <folder> [--from <folder>] [--only name,name] [--force]
 *
 * Needs FFmpeg on the PATH, or its folder in the FFMPEG_DIR environment variable.
 *
 * Each clip becomes:  name.mp4         640px on the long side, for home and phones
 *                     name-large.mp4   up to 1280px, for big full-colour tiles
 *                     name.webp        animated copy for phones that refuse to play video
 *                     name.jpg         its first frame, shown while the video loads
 * Each photo becomes: name.jpg and name-large.jpg
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const SMALL = 640;
const LARGE = 1280;
const WEBP_FPS = 12;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const listFile = join(root, 'media/loops.json');
const outDir = join(root, 'media/loops');

const { values: args } = parseArgs({
  options: {
    from: { type: 'string', multiple: true, default: [] },
    only: { type: 'string' },
    force: { type: 'boolean', default: false },
  },
});

if (process.env.FFMPEG_DIR) process.env.PATH = process.env.FFMPEG_DIR + delimiter + process.env.PATH;

function run(program, argv) {
  const result = spawnSync(program, argv, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.error) throw new Error(`Could not run ${program}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${program} failed:\n${result.stderr}`);
  return result.stdout;
}

const ffmpeg = (...argv) => run('ffmpeg', ['-y', '-v', 'error', ...argv]);

function probe(file) {
  const out = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate', '-of', 'json', file]);
  const { width, height, avg_frame_rate: rate } = JSON.parse(out).streams[0];
  const [top, bottom] = rate.split('/').map(Number);
  return { width, height, fps: bottom ? top / bottom : 30 };
}

/** The scale filter that makes the long side `size`, never enlarging, with even dimensions. */
const fit = (size) => `scale='trunc(iw*min(1,${size}/max(iw,ih))/2)*2':'trunc(ih*min(1,${size}/max(iw,ih))/2)*2':flags=lanczos`;

const crop = ([x, y, w, h]) => `crop=${w}:${h}:${x}:${y}`;

/**
 * Builds the filter that cuts a clip and makes it loop.
 *
 * With a fade, the seconds just before the in-point are dissolved over the clip's ending,
 * so the last frame runs straight into the first. Without one, the clip is trusted to
 * start and end on a cut of its own.
 */
function loopFilter(entry, fps) {
  const { cut, fade = 0 } = entry;
  const clean = [`fps=${fps}`, entry.crop && crop(entry.crop), 'setsar=1', 'format=yuv420p'].filter(Boolean).join(',');
  const part = (from, to, name) => `[0:v]trim=start=${from}:end=${to},setpts=PTS-STARTPTS,${clean},settb=AVTB[${name}]`;

  if (!fade) {
    const parts = cut.map(([from, to], i) => part(from, to, `p${i}`));
    return `${parts.join(';')};${cut.map((_, i) => `[p${i}]`).join('')}concat=n=${cut.length}:v=1:a=0[loop]`;
  }
  if (cut.length !== 1) throw new Error('A fade only works with a single cut');
  const [[from, to]] = cut;
  return [
    part(from, to, 'main'),
    part(from - fade, from, 'before'),
    `[main][before]xfade=transition=fade:duration=${fade}:offset=${(to - from - fade).toFixed(3)}[loop]`,
  ].join(';');
}

function makeClip(name, entry, source) {
  const { fps: sourceFps } = probe(source);
  const fps = Math.min(30, Math.round(sourceFps));
  // Seek close to the cut first so FFmpeg does not decode the whole file.
  const seek = Math.max(0, Math.floor(entry.cut[0][0]) - 3);
  const shifted = { ...entry, cut: entry.cut.map(([a, b]) => [+(a - seek).toFixed(3), +(b - seek).toFixed(3)]) };
  const filter = loopFilter(shifted, fps);
  const out = (suffix) => join(outDir, name + suffix);

  const video = (size, quality, file) =>
    ffmpeg('-ss', String(seek), '-i', source, '-filter_complex', `${filter};[loop]${fit(size)}[v]`, '-map', '[v]', '-an',
      '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(quality), '-profile:v', 'high', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', '-map_metadata', '-1', file);

  // Lower is sharper and bigger. Leafy, shaky clips can set a higher number in the list.
  const quality = entry.quality ?? 27;
  video(SMALL, quality + 1, out('.mp4'));
  video(entry.large ?? LARGE, quality, out('-large.mp4'));
  ffmpeg('-i', out('-large.mp4'), '-vf', `fps=${WEBP_FPS},${fit(SMALL)}`, '-c:v', 'libwebp_anim', '-lossless', '0',
    '-compression_level', '6', '-q:v', entry.quality > 30 ? '20' : '45', '-loop', '0', out('.webp'));
  ffmpeg('-i', out('.mp4'), '-frames:v', '1', '-q:v', '5', out('.jpg'));
}

function makePhoto(name, entry, source) {
  const before = entry.crop ? `${crop(entry.crop)},` : '';
  for (const [size, suffix] of [[SMALL, '.jpg'], [LARGE, '-large.jpg']]) {
    ffmpeg('-i', source, '-vf', before + fit(size), '-frames:v', '1', '-q:v', '4', '-map_metadata', '-1', join(outDir, name + suffix));
  }
}

const list = JSON.parse(readFileSync(listFile, 'utf8'));
const only = args.only?.split(',');
const unknown = only?.filter((name) => !list[name]) ?? [];
if (unknown.length) throw new Error(`Not in media/loops.json: ${unknown.join(', ')}`);

let missing = 0;
for (const [name, entry] of Object.entries(list)) {
  if (only && !only.includes(name)) continue;
  const main = join(outDir, name + (entry.photo ? '.jpg' : '.mp4'));
  if (existsSync(main) && !args.force) continue;

  const file = entry.photo ?? entry.from;
  const source = args.from.map((folder) => join(folder, file)).find(existsSync);
  if (!source) {
    console.warn(`skipped ${name}: "${file}" is not in any --from folder`);
    missing++;
    continue;
  }
  (entry.photo ? makePhoto : makeClip)(name, entry, source);
  const { width, height } = probe(main);
  entry.size = [width, height];
  const sizes = ['.mp4', '-large.mp4', '.webp', '.jpg', '-large.jpg']
    .map((suffix) => [suffix, join(outDir, name + suffix)])
    .filter(([, path]) => existsSync(path))
    .map(([suffix, path]) => `${suffix} ${Math.round(statSync(path).size / 1024)}KB`);
  console.log(`${name.padEnd(20)} ${width}x${height}  ${sizes.join('  ')}`);
}

// One clip per line keeps the file easy to read and edit.
const lines = Object.entries(list).map(([name, entry]) => `  ${JSON.stringify(name)}: ${JSON.stringify(entry)}`);
writeFileSync(listFile, `{\n${lines.join(',\n')}\n}\n`);
if (missing) process.exitCode = 1;
