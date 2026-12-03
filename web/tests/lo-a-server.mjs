import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({ root, server: { host: '127.0.0.1', port: 5183, strictPort: true, proxy: { '/api': 'http://127.0.0.1:5083', '/uploads': 'http://127.0.0.1:5083' } } });
await server.listen();
console.log(`Owned lot A Vite pid=${process.pid} http://127.0.0.1:5183 (fixture API5083)`);
let closing = false;
async function close() { if (closing) return; closing = true; await server.close(); process.exitCode = 0; }
process.once('SIGINT', close);
process.once('SIGTERM', close);
setTimeout(close, 15 * 60_000).unref();
