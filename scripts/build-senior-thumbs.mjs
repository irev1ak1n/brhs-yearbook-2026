/* Builds small WebP versions of the senior photos so the seniors page
   does not download full-size JPEGs for every card.

   Usage (from the project root):
     npm i --no-save sharp
     node scripts/build-senior-thumbs.mjs

   - assets/images/seniors/*.jpg            -> assets/images/thumbs/seniors/*.webp
   - assets/images/seniors-2027/cropped/*.jpg -> same folder, .webp next to the .jpg

   The original JPEGs are never changed. Files that are already up to date
   are skipped, so it is safe to run again after adding photos. */

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');

const JOBS = [
    {
        from: 'assets/images/seniors',
        to: 'assets/images/thumbs/seniors',
        width: 640,
        quality: 76,
    },
    {
        from: 'assets/images/seniors-2027/cropped',
        to: 'assets/images/seniors-2027/cropped',
        width: 640,
        quality: 80,
    },
];

let built = 0;
let skipped = 0;

for (const job of JOBS) {
    const fromDir = path.join(ROOT, job.from);
    const toDir = path.join(ROOT, job.to);
    fs.mkdirSync(toDir, { recursive: true });

    for (const file of fs.readdirSync(fromDir)) {
        if (!/\.jpe?g$/i.test(file)) continue;

        const src = path.join(fromDir, file);
        const out = path.join(toDir, file.replace(/\.jpe?g$/i, '.webp'));

        if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) {
            skipped++;
            continue;
        }

        await sharp(src)
            .rotate()
            .resize({ width: job.width, withoutEnlargement: true })
            .webp({ quality: job.quality })
            .toFile(out);
        built++;
    }
}

console.log(`${built} built, ${skipped} already up to date`);
