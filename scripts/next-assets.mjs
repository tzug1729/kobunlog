import './build.mjs';
import { mkdir, copyFile, readdir } from 'node:fs/promises';

// Share the static build allowlist without publishing the legacy HTML entry.
const dist = new URL('../dist/', import.meta.url);
const output = new URL('../public/', import.meta.url);
for (const dir of ['', 'art/', 'reactions/']) {
  await mkdir(new URL(dir, output), { recursive: true });
  const names = await readdir(new URL(dir, dist));
  for (const file of await readdir(new URL(dir, output))) {
    if (!names.includes(file) || file === 'index.html') throw Error('Unexpected Next public asset');
  }
  for (const file of names) {
    if (['art','reactions','index.html'].includes(file)) continue;
    await copyFile(new URL(dir+file, dist), new URL(dir+file, output));
  }
}
