/*
   Builds the small WebP thumbnails and the photo manifest the public
   galleries load instead of the full-size originals.

   Run after adding or removing photos under assets/images/gallery/<folder>/
   (files named "<prefix> (<number>).jpg"):

       npm i --no-save sharp
       node scripts/build-gallery-assets.mjs

   Writes:
     assets/images/thumbs/<folder>/<name>.webp   640px-wide thumbnails
     assets/data/gallery-manifest.json           { "<folder>/<prefix>": [[n, thumbW, thumbH], ...] }

   Originals are never modified. Unchanged thumbnails are skipped.
*/
import { readdir, mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let sharp;
try {
    ({ default: sharp } = await import('sharp'));
} catch {
    console.error('The "sharp" package is required. Run: npm i --no-save sharp');
    process.exit(1);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GALLERY_DIR = path.join(ROOT, 'assets', 'images', 'gallery');
const THUMBS_DIR = path.join(ROOT, 'assets', 'images', 'thumbs');
const MANIFEST_PATH = path.join(ROOT, 'assets', 'data', 'gallery-manifest.json');

const THUMB_WIDTH = 640;
const THUMB_QUALITY = 72;
const CONCURRENCY = 8;
const NAME_PATTERN = /^(.+) \((\d+)\)\.jpg$/i;

const jobs = [];
for (const folder of (await readdir(GALLERY_DIR, { withFileTypes: true })).filter(d => d.isDirectory())) {
    for (const file of await readdir(path.join(GALLERY_DIR, folder.name))) {
        const match = NAME_PATTERN.exec(file);
        if (!match) continue;
        jobs.push({ folder: folder.name, prefix: match[1], n: Number(match[2]), file });
    }
}

async function buildThumb({ folder, file }) {
    const source = path.join(GALLERY_DIR, folder, file);
    const target = path.join(THUMBS_DIR, folder, file.replace(/\.jpg$/i, '.webp'));

    const targetStat = await stat(target).catch(() => null);
    if (targetStat && targetStat.mtimeMs >= (await stat(source)).mtimeMs) {
        const { width, height } = await sharp(target).metadata();
        return { width, height, built: false };
    }

    await mkdir(path.dirname(target), { recursive: true });
    const info = await sharp(source)
        .rotate()
        .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
        .webp({ quality: THUMB_QUALITY })
        .toFile(target);
    return { width: info.width, height: info.height, built: true };
}

const manifest = {};
let built = 0;
let next = 0;

async function worker() {
    while (next < jobs.length) {
        const job = jobs[next++];
        const result = await buildThumb(job);
        if (result.built) built++;
        const key = `${job.folder}/${job.prefix}`;
        (manifest[key] ||= []).push([job.n, result.width, result.height]);
    }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const sorted = {};
for (const key of Object.keys(manifest).sort()) {
    sorted[key] = manifest[key].sort((a, b) => a[0] - b[0]);
}

await mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
const lines = Object.entries(sorted).map(([key, rows]) => `${JSON.stringify(key)}:${JSON.stringify(rows)}`);
await writeFile(MANIFEST_PATH, `{\n${lines.join(',\n')}\n}\n`);

console.log(`${jobs.length} photos, ${built} thumbnails built, manifest written (${Object.keys(sorted).length} folders).`);
