/**
 * Helpers for the downloader plugin tests: fixture plugin folders written at test time under
 * the per-worker data folder, and a local HTTP server on 127.0.0.1 standing in for a provider,
 * so nothing reaches the internet.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { config } from '../config.js';

/** A fresh, empty plugins folder inside the test data folder, made the server's plugins folder. */
export function usePluginsDir(): string {
  const dir = join(config.dataDir, `plugins-${randomUUID()}`);
  mkdirSync(dir, { recursive: true });
  config.pluginsDir = dir;
  return dir;
}

/** A manifest that loads, with `overrides` on top. */
export function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Fixture',
    version: '1.0.0',
    pluginApi: 1,
    developer: 'Tests',
    entry: { kind: 'mjs', path: 'index.mjs' },
    ...overrides,
  };
}

/**
 * Writes one plugin folder: its manifest (an object, or raw text written as it is, or null for
 * none) and its entry `index.mjs` (skipped when `code` is null). Returns the folder path.
 */
export function writePlugin(
  dir: string,
  folder: string,
  options: { manifest?: Record<string, unknown> | string | null; code?: string | null } = {},
): string {
  const base = join(dir, folder);
  mkdirSync(base, { recursive: true });
  const m = options.manifest === undefined ? manifest() : options.manifest;
  if (m !== null) {
    writeFileSync(join(base, 'manifest.json'), typeof m === 'string' ? m : JSON.stringify(m));
  }
  const code = options.code === undefined ? 'export default { ping() { return "pong"; } };' : options.code;
  if (code !== null) writeFileSync(join(base, 'index.mjs'), code);
  return base;
}

export interface SeenRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

export interface TestServer {
  /** `http://127.0.0.1:<port>`, without a trailing slash. */
  url: string;
  /** Every request received, in order. */
  requests: SeenRequest[];
  close(): Promise<void>;
}

type Handler = (req: IncomingMessage & { body: Buffer }, res: ServerResponse) => void;

/** A local HTTP server answering with `handler`, listening on a free port of 127.0.0.1. */
export async function startServer(handler: Handler): Promise<TestServer> {
  const requests: SeenRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      requests.push({ method: req.method ?? 'GET', url: req.url ?? '/', headers: req.headers, body: body.toString() });
      handler(Object.assign(req, { body }), res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Sends `bytes`, honouring a single `bytes=a-b` Range with a 206 and its content-range. */
export function sendBytes(
  req: IncomingMessage,
  res: ServerResponse,
  bytes: Buffer,
  contentType: string,
): void {
  const match = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (match) {
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
    const part = bytes.subarray(start, end + 1);
    res.writeHead(206, {
      'content-type': contentType,
      'content-length': String(part.length),
      'content-range': `bytes ${start}-${end}/${bytes.length}`,
      'accept-ranges': 'bytes',
    });
    res.end(part);
    return;
  }
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': String(bytes.length),
    'accept-ranges': 'bytes',
  });
  res.end(bytes);
}
