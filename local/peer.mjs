import { createServer as httpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

export async function readRecords() {
  return JSON.parse(await readFile(new URL('../data/records.json', import.meta.url), 'utf8'));
}

export function readObject(file) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(file)) throw new Error('资料名无效');
  return readFile(new URL('../data/objects/' + file, import.meta.url));
}

async function bodyOf(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 65536) throw new Error('观察请求超过 64 KiB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function startPeer({ peer = 'observer', view = 'default', port = 0 } = {}) {
  const records = await readRecords();
  const observations = [];
  const waiters = new Map();
  const resources = new Map((records.resources ?? [])
    .filter(item => item.peer === peer && item.view === view)
    .map(item => [item.path, item]));
  const server = httpServer(async (request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    try {
      let queryBody;
      if (path === '/observations' && request.method === 'GET') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(observations));
        return;
      }
      const resource = resources.get(path);
      if (request.method === 'POST') {
        queryBody = await bodyOf(request);
        observations.push({ path, body: queryBody.toString('base64') });
        if (!resource) {
          response.writeHead(path === '/observe' ? 202 : 404).end();
          return;
        }
      } else if (request.method !== 'GET' || !resource) {
        response.writeHead(404).end();
        return;
      } else {
        observations.push({ path, body: null });
      }
      if (resource.hold) {
        await new Promise(resolve => {
          waiters.set(response, { path, resolve });
          response.once('close', () => {
            waiters.delete(response);
            resolve();
          });
        });
      }
      if (response.destroyed) return;
      const data = await readObject(resource.file);
      response.writeHead(200, { 'content-type': resource.mime }).end(data);
    } catch {
      if (!response.destroyed) response.writeHead(400).end();
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return {
    base: 'http://127.0.0.1:' + server.address().port,
    release(path) {
      for (const [response, waiter] of waiters) {
        if (waiter.path === path) {
          waiters.delete(response);
          waiter.resolve();
        }
      }
    },
    async close() {
      for (const waiter of waiters.values()) waiter.resolve();
      waiters.clear();
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [peer, view, rawPort] = process.argv.slice(2);
  const port = rawPort === undefined ? 0 : Number(rawPort);
  const endpoint = await startPeer({ peer, view, port });
  console.log(JSON.stringify({ 地址: endpoint.base }));
  const input = createInterface({ input: process.stdin });
  input.on('line', line => {
    const path = line.trim();
    if (path.startsWith('/')) endpoint.release(path);
  });
  process.once('SIGINT', async () => {
    input.close();
    await endpoint.close();
  });
}
