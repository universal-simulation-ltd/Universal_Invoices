#!/usr/bin/env node
// Universal Business's own icon (James, 2026-12-31: "Make one", after three
// drafts; this is draft A, the job track). The line every job has in the app:
// two stops passed, the third one paid, on the app's ink navy. Drawn once,
// below; every phone file is rendered from it.
//
//   node scripts/app-icon.mjs        (needs sharp, a dev dependency)
//
// What it writes:
//   iOS      AppIcon (1024, opaque) and the launch splash (2732, the icon on
//            the app's paper)
//   Android  legacy ic_launcher / ic_launcher_round, the adaptive icon's front
//            layer (its back layer is the navy, in values/), and the splash
//   App      src/native/app-icon.png (192, rounded): the welcome card's icon
//
// No lettering, and every stroke is 48/1024 or more, so it reads at 40 px.
//
// ADAPTIVE LAYERS ARE 108dp, AND A LAUNCHER SHOWS ONLY THE MIDDLE ~72dp. The
// front layer draws the art with the viewBox widened (1660 for 1024, as the
// other suite apps do), so what a launcher shows matches the iPhone icon.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const INK = '#14213a';
const PAPER = '#f6f4ee';
const CREAM = '#fffdf8';
const MINT = '#2fa98c';

// The art alone, on a 1024 grid, centred on 512.
const ART = `
<path d="M224 512H734" stroke="${CREAM}" stroke-opacity=".35" stroke-width="48" stroke-linecap="round"/>
<path d="M224 512H486" stroke="${CREAM}" stroke-width="48" stroke-linecap="round"/>
<circle cx="224" cy="512" r="74" fill="${CREAM}"/>
<circle cx="486" cy="512" r="74" fill="${CREAM}"/>
<circle cx="734" cy="512" r="140" fill="${MINT}"/>
<path d="M674 516l42 44 82-92" fill="none" stroke="${CREAM}" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"/>`;

const svg = (size, inner, viewBox = '0 0 1024 1024') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}">${inner}</svg>`);
const full = `<rect width="1024" height="1024" fill="${INK}"/>${ART}`;
const rounded = `<clipPath id="r"><rect width="1024" height="1024" rx="229"/></clipPath><g clip-path="url(#r)">${full}</g>`;
const round = `<clipPath id="c"><circle cx="512" cy="512" r="512"/></clipPath><g clip-path="url(#c)">${full}</g>`;

async function write(path, image) {
  const file = join(ROOT, path);
  mkdirSync(dirname(file), { recursive: true });
  await image.png().toFile(file);
}

/** The rounded icon in the middle of a sheet of the app's paper. */
async function splash(path, width, height) {
  const mark = Math.round(Math.min(width, height) * 0.22);
  const icon = await sharp(svg(mark, rounded)).png().toBuffer();
  await write(path, sharp({ create: { width, height, channels: 3, background: PAPER } }).composite([{ input: icon, gravity: 'centre' }]));
}

// iOS
await write('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', sharp(svg(1024, full)).flatten({ background: INK }));
for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
  await splash(`ios/App/App/Assets.xcassets/Splash.imageset/${name}`, 2732, 2732);
}

// Android
const RES = 'android/app/src/main/res';
for (const [density, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  await write(`${RES}/mipmap-${density}/ic_launcher.png`, sharp(svg(px, rounded)));
  await write(`${RES}/mipmap-${density}/ic_launcher_round.png`, sharp(svg(px, round)));
  await write(`${RES}/mipmap-${density}/ic_launcher_foreground.png`, sharp(svg(Math.round(px * 2.25), ART, '-318 -318 1660 1660')));
}
for (const [dir, w, h] of [
  ['drawable', 480, 320],
  ['drawable-land-mdpi', 480, 320], ['drawable-land-hdpi', 800, 480], ['drawable-land-xhdpi', 1280, 720],
  ['drawable-land-xxhdpi', 1600, 960], ['drawable-land-xxxhdpi', 1920, 1280],
  ['drawable-port-mdpi', 320, 480], ['drawable-port-hdpi', 480, 800], ['drawable-port-xhdpi', 720, 1280],
  ['drawable-port-xxhdpi', 960, 1600], ['drawable-port-xxxhdpi', 1280, 1920],
]) {
  await splash(`${RES}/${dir}/splash.png`, w, h);
}

// The welcome card
await write('src/native/app-icon.png', sharp(svg(192, rounded)));

console.log('Icon written for iOS, Android and the welcome card.');
