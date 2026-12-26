import { readBrowserModule, browserModules } from './browser-modules.ts';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { createAssessmentHandler } from '../server/assessment.ts';
import { createBackendHandler } from '../server/backend.ts';

const root = new URL('../prototypes/vertical/', import.meta.url);
const files = new Map([
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/sw.js', ['sw.js', 'text/javascript']],
  ['/icon-180.png', ['icon-180.png', 'image/png']],
  ['/icon-192.png', ['icon-192.png', 'image/png']],
  ['/icon-512.png', ['icon-512.png', 'image/png']],
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/legacy.js', ['legacy.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['../../shared/style.css', 'text/css; charset=utf-8']],
]);
for (const [url, name] of browserModules)
  files.set('/' + url, [name, 'text/javascript; charset=utf-8']);
for (const name of ['frame0', 'frame1', 'frame2', 'paper', 'dictionary', 'scroll', 'plum', 'hills'])
  files.set('/art/' + name + '.webp', ['art/' + name + '.webp', 'image/webp']);
const port = Number(process.env.PORT || 3000);
const assess = createAssessmentHandler();
const backend = createBackendHandler();
const server = createServer(async (request, response) => {
  const host = request.headers.host;
  if (
    !host ||
    !request.method ||
    !request.url ||
    ![`localhost:${port}`, `127.0.0.1:${port}`].includes(host)
  ) {
    response.writeHead(403).end();
    return;
  }
  let url;
  try {
    url = new URL(request.url, `http://${host}`);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    try {
      const headersIn = new Headers();
      for (let i = 0; i < request.rawHeaders.length; i += 2)
        headersIn.append(request.rawHeaders[i], request.rawHeaders[i + 1]);
      const init: RequestInit = { method: request.method, headers: headersIn };
      if (!['GET', 'HEAD'].includes(request.method))
        Object.assign(init, { body: Readable.toWeb(request), duplex: 'half' });
      const apiRequest = new Request(url, init);
      const result = await backend(apiRequest, assess);
      const headers: Record<string, string | string[]> = Object.fromEntries(result.headers);
      const cookies = result.headers.getSetCookie();
      if (cookies.length) headers['set-cookie'] = cookies;
      response.writeHead(result.status, headers);
      response.end(await result.text());
    } catch {
      response
        .writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end('{"error":"invalid-input"}');
    }
    return;
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405).end();
    return;
  }
  const png = /^\/reactions\/[a-zA-Z0-9_-]+\.png$/.test(url.pathname);
  const adminPage = /^\/admin\/(?:categories|posts(?:\/[^/]+)?)\/?$/.test(url.pathname);
  const file =
    files.get(adminPage ? '/' : url.pathname) ||
    (png ? [url.pathname.slice(1), 'image/png'] : null);
  if (!file) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = file[0].endsWith('.ts')
      ? await readBrowserModule(file[0])
      : await readFile(fileURLToPath(new URL(file[0], root)));
    response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end('Could not read prototype file');
  }
});
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    `試作サーバーを起動できませんでした (${error.code})。ポートの使用状況と実行環境の通信制限を確認してください。`,
  );
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Kobunlog: http://localhost:${port}`);
});
