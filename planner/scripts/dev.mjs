// Runs the planner on this computer, with photos kept in planner/.local instead
// of Vercel. Set PLANNER_USERNAME and PLANNER_PASSWORD, then: npm run dev
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
process.env.PLANNER_LOCAL_DIR ??= join(root, '.local');
const port = Number(process.env.PORT) || 3000;
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const VERCEL_BODY_LIMIT = 4.5 * 1024 * 1024;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    const api = url.pathname.match(/^\/api\/([a-z]+)$/);
    if (api) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (body.length > VERCEL_BODY_LIMIT) return res.writeHead(413).end('FUNCTION_PAYLOAD_TOO_LARGE');
      const handler = (await import(`../api/${api[1]}.js`))[req.method];
      if (!handler) return res.writeHead(405).end();
      const answer = await handler(
        new Request(url, { method: req.method, headers: req.headers, body: body.length ? body : undefined }),
      );
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      return res.end(Buffer.from(await answer.arrayBuffer()));
    }
    const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = await readFile(join(root, 'public', path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(file);
  } catch (error) {
    if (!['ENOENT', 'EISDIR', 'ERR_MODULE_NOT_FOUND'].includes(error.code)) console.error(error);
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`Planner on http://localhost:${port}`));
