import { mkdir, copyFile, readdir, rename, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = new URL('../prototypes/vertical/', import.meta.url);
const output = new URL('../public/', import.meta.url);
const assets = {
  '': ['art', 'reactions', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'],
  'art/': [
    'frame0.webp',
    'frame1.webp',
    'frame2.webp',
    'paper.webp',
    'dictionary.webp',
    'scroll.webp',
    'plum.webp',
    'hills.webp',
  ],
  'reactions/': (await readdir(new URL('reactions/', source))).filter((name) =>
    /^[a-zA-Z0-9_-]+\.png$/.test(name),
  ),
};

// Retire generated assets from the previous build without deleting local files.
let backup: string | undefined;
for (const [dir, names] of Object.entries(assets)) {
  await mkdir(new URL(dir, output), { recursive: true });
  for (const file of await readdir(new URL(dir, output))) {
    if (names.includes(file)) continue;
    if (dir || !['app.js', 'content.js', 'style.css', 'reactions.js', 'sw.js'].includes(file)) {
      throw Error('Unexpected Next public asset: ' + dir + file);
    }
    const tmp = new URL('../tmp/', import.meta.url);
    await mkdir(tmp, { recursive: true });
    backup ??= await mkdtemp(fileURLToPath(new URL('old-public-', tmp)));
    await rename(new URL(file, output), backup + '/' + file);
  }
  for (const file of names) {
    if (file === 'art' || file === 'reactions') continue;
    await copyFile(new URL(dir + file, source), new URL(dir + file, output));
  }
}
