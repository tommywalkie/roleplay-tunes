/**
 * The code each plugin worker runs, kept as source text so it starts the same way under the dev
 * server, the tests and the bundled build (`new Worker(source, { eval: true })`).
 *
 * In the worker: the plugin's global `fetch` is replaced, before the plugin loads, by the one
 * that asks the server — so a plugin calling `fetch` itself is still rate limited. The worker is
 * the plugin's alone, so the swap is permanent and never races another call.
 *
 * Messages, server → worker: `call` { id, fn, args, env }, `host-result` / `host-error` { id }.
 * Worker → server: `ready` { functions }, `load-error` { message }, `result` / `error` { id },
 * `host` { id, op, payload } for what only the server does (fetch, browse, log).
 */
export const WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');

let seq = 0;
const pending = new Map();

function host(op, payload, transfer) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    parentPort.postMessage({ type: 'host', id, op, payload }, transfer || []);
  });
}

function toResponse(answer) {
  const empty = answer.status === 204 || answer.status === 205 || answer.status === 304;
  const response = new Response(empty ? null : answer.body, {
    status: answer.status,
    statusText: answer.statusText,
    headers: answer.headers,
  });
  Object.defineProperty(response, 'url', { value: answer.url });
  return response;
}

async function serverFetch(input, init) {
  const request = new Request(input, init);
  const body = request.body ? await request.arrayBuffer() : undefined;
  const answer = await host(
    'fetch',
    { url: request.url, method: request.method, headers: [...request.headers], body },
    body ? [body] : [],
  );
  return toResponse(answer);
}

async function serverBrowse(url, options) {
  return toResponse(await host('browse', { url: String(url), options: options || {} }));
}

async function serverBrowseText(url, options) {
  return host('browseText', { url: String(url), options: options || {} });
}

async function fetchText(url, init) {
  const response = await serverFetch(url, init);
  if (!response.ok) throw new Error('Provider answered ' + response.status + ' for ' + url);
  return response.text();
}

globalThis.fetch = serverFetch;

function log(...args) {
  const text = args
    .map((a) => (typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()))
    .join(' ');
  parentPort.postMessage({ type: 'host', id: 0, op: 'log', payload: { text } });
}

function ctxFor(env) {
  return Object.freeze({
    fetch: serverFetch,
    fetchText,
    browse: serverBrowse,
    browseText: serverBrowseText,
    env: Object.freeze({ ...env }),
    log,
  });
}

/** What a call answers, made safe to send back: a Response is read into bytes. */
async function portable(value) {
  if (value instanceof Response) {
    const data = await value.arrayBuffer();
    return { value: { data, mimeType: value.headers.get('content-type') || undefined }, transfer: [data] };
  }
  if (value && typeof value === 'object' && value.response instanceof Response) {
    const data = await value.response.arrayBuffer();
    return {
      value: {
        data,
        mimeType: value.response.headers.get('content-type') || undefined,
        filename: value.filename || value.name,
      },
      transfer: [data],
    };
  }
  if (value && typeof value === 'object' && value.data instanceof ArrayBuffer) {
    return { value, transfer: [value.data] };
  }
  if (value && typeof value === 'object' && ArrayBuffer.isView(value.data)) {
    const data = value.data.buffer.slice(value.data.byteOffset, value.data.byteOffset + value.data.byteLength);
    return { value: { ...value, data }, transfer: [data] };
  }
  return { value, transfer: [] };
}

let plugin;

parentPort.on('message', async (message) => {
  if (message.type === 'host-result' || message.type === 'host-error') {
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.type === 'host-result') waiting.resolve(message.value);
    else waiting.reject(new Error(message.message));
    return;
  }
  if (message.type !== 'call') return;
  try {
    const fn = plugin && plugin[message.fn];
    if (typeof fn !== 'function') throw new Error('The plugin has no function ' + message.fn);
    const answer = await fn.call(plugin, ctxFor(message.env || {}), message.args || {});
    const { value, transfer } = await portable(answer);
    parentPort.postMessage({ type: 'result', id: message.id, value }, transfer);
  } catch (error) {
    parentPort.postMessage({
      type: 'error',
      id: message.id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

(async () => {
  try {
    const mod = await import(workerData.entryUrl);
    const exported = mod.default;
    if (!exported || typeof exported !== 'object') throw new Error('the default export is not an object');
    const functions = Object.keys(exported).filter((key) => typeof exported[key] === 'function');
    if (functions.length === 0) throw new Error('the default export has no functions');
    plugin = exported;
    parentPort.postMessage({ type: 'ready', functions });
  } catch (error) {
    parentPort.postMessage({
      type: 'load-error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
})();
`;
