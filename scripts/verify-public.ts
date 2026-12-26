import { readFile, readdir } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const files = [
  '.env.example',
  '.gitignore',
  '.vercelignore',
  'AGENT.md',
  'AGENTS.md',
  'README.md',
  'package.json',
  'package-lock.json',
  'vercel.json',
  'tsconfig.json',
  'next.config.ts',
  'eslint.config.mjs',
  '.prettierrc.json',
];
async function collect(path: string): Promise<void> {
  for (const entry of await readdir(new URL(path, root), { withFileTypes: true })) {
    const relative = path + '/' + entry.name;
    if (entry.isDirectory()) await collect(relative);
    else files.push(relative);
  }
}
for (const dir of [
  'app',
  'api',
  'shared',
  'prototypes',
  'server',
  'scripts',
  'evaluation',
  'tests',
  'docs',
  'supabase',
])
  await collect(dir);
const target = process.argv.includes('--legacy') ? 'dist' : 'public';
const required = [
  'art',
  'reactions',
  'manifest.webmanifest',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
];
if (target === 'dist')
  required.push(
    'index.html',
    'legacy.js',
    'app.js',
    'content.js',
    'style.css',
    'reactions.js',
    'sw.js',
  );
const built = await readdir(new URL(target + '/', root));
if (built.length !== required.length || built.some((name) => !required.includes(name)))
  throw new Error('Unexpected public output');
await collect(target);
if (target === 'public') await collect('.next/static');
const art = await readdir(new URL(target + '/art/', root));
if (
  art.length !== 8 ||
  art.some(
    (name) =>
      ![
        'frame0.webp',
        'frame1.webp',
        'frame2.webp',
        'paper.webp',
        'dictionary.webp',
        'scroll.webp',
        'plum.webp',
        'hills.webp',
      ].includes(name),
  )
)
  throw new Error('Unexpected artwork');
const assets = await readdir(new URL(target + '/reactions/', root));
if (assets.some((name) => !/^[a-zA-Z0-9_-]+\.png$/.test(name))) throw new Error('Unexpected asset');
const secrets = ['TYPESAFE_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY']
  .map((key) => process.env[key])
  .filter((value): value is string => typeof value === 'string' && value.length > 12);
for (const path of files) {
  const text = await readFile(new URL(path, root), 'utf8');
  if (secrets.some((secret) => text.includes(secret)))
    throw new Error(
      'Server secret found in a shared file; inspect locally without printing values',
    );
}
console.log('Public output allowlist and shared-source secret checks passed.');
