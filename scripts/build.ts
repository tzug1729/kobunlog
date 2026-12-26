import { readBrowserModule, browserModules } from './browser-modules.ts';
import { mkdir, writeFile, copyFile, readdir } from 'node:fs/promises';
const source = new URL('../prototypes/vertical/', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const allowed = [
  'art',
  'index.html',
  'legacy.js',
  'app.js',
  'content.js',
  'style.css',
  'reactions.js',
  'reactions',
  'manifest.webmanifest',
  'sw.js',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
];
await mkdir(output, { recursive: true });
for (const name of await readdir(output))
  if (!allowed.includes(name)) throw new Error('Unexpected output file');
for (const name of allowed.filter((name) => !['art', 'reactions'].includes(name))) {
  const browserModule = browserModules.get(name);
  const target = new URL(name, output);
  if (browserModule) await writeFile(target, await readBrowserModule(browserModule));
  else
    await copyFile(
      name === 'style.css'
        ? new URL('../shared/style.css', import.meta.url)
        : new URL(name, source),
      target,
    );
}
await mkdir(new URL('reactions/', output), { recursive: true });
const pngs = (await readdir(new URL('reactions/', source))).filter((name) =>
  /^[a-zA-Z0-9_-]+\.png$/.test(name),
);
for (const name of await readdir(new URL('reactions/', output)))
  if (!pngs.includes(name)) throw new Error('Unexpected reaction asset');
for (const name of pngs)
  await copyFile(new URL('reactions/' + name, source), new URL('reactions/' + name, output));
const art = [
  'frame0.webp',
  'frame1.webp',
  'frame2.webp',
  'paper.webp',
  'dictionary.webp',
  'scroll.webp',
  'plum.webp',
  'hills.webp',
];
await mkdir(new URL('art/', output), { recursive: true });
for (const name of await readdir(new URL('art/', output)))
  if (!art.includes(name)) throw new Error('Unexpected artwork');
for (const name of art)
  await copyFile(new URL('art/' + name, source), new URL('art/' + name, output));
console.log(
  'Built allowlisted app files, artwork and reaction PNGs; server and environment files excluded.',
);
