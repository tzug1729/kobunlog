import { readFile, readdir } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const files = ['.env.example','.gitignore','.vercelignore','AGENT.md','AGENTS.md','README.md','package.json','package-lock.json','vercel.json','tsconfig.json','next.config.ts','eslint.config.mjs','.prettierrc.json'];
async function collect(path) {
  for (const entry of await readdir(new URL(path,root),{withFileTypes:true})) {
    const relative = path + '/' + entry.name;
    if (entry.isDirectory()) await collect(relative); else files.push(relative);
  }
}
for (const dir of ['app','api','prototypes','server','scripts','evaluation','tests','docs','supabase']) await collect(dir);
const publicFiles = ['art','index.html','app.js','content.js','style.css','reactions.js','reactions','manifest.webmanifest','sw.js','icon-180.png','icon-192.png','icon-512.png'];
const built = await readdir(new URL('dist/',root));
if (built.length !== publicFiles.length || built.some(name=>!publicFiles.includes(name))) throw new Error('Unexpected public output');
await collect('dist');
const art = await readdir(new URL('dist/art/',root));
if (art.length !== 8 || art.some(name=>!['frame0.webp','frame1.webp','frame2.webp','paper.webp','dictionary.webp','scroll.webp','plum.webp','hills.webp'].includes(name))) throw new Error('Unexpected artwork');
const assets = await readdir(new URL('dist/reactions/',root));
if (assets.some(name=>!/^[a-zA-Z0-9_-]+\.png$/.test(name))) throw new Error('Unexpected asset');
const secrets = ['TYPESAFE_API_KEY','SUPABASE_SERVICE_ROLE_KEY'].map(key=>process.env[key]).filter(value=>value && value.length>12);
for (const path of files) {
  const text = await readFile(new URL(path,root),'utf8');
  if (secrets.some(secret=>text.includes(secret))) throw new Error('Server secret found in a shared file; inspect locally without printing values');
}
console.log('Public output allowlist and shared-source secret checks passed.');
