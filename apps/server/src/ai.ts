import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request } from 'node:https';
import { Readable } from 'node:stream';
import { AI_PROVIDERS, AI_PROVIDER_ENDPOINTS, type AiModel, type SetAiProviderRequest } from '@dnd/shared';
import { config } from './config.js';
import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { appSettings } from './db/schema.js';
import { invalid } from './errors.js';
import { readSetting, writeSetting } from './settings.js';

export interface Integration {
  provider: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  defaultModel: string | null;
  secret: string;
}

const key = (id: string) => `assistant:${id}`;
export function removeIntegrations(id: string) {
  db.delete(appSettings)
    .where(eq(appSettings.key, key(id)))
    .run();
}
const encryptionKey = (id: string, provider: string) =>
  Buffer.from(hkdfSync('sha256', config.authSecret, id, `assistant:${provider}`, 32));

function seal(id: string, provider: string, value: string) {
  if (!value) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(id, provider), iv);
  return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString(
    'base64',
  );
}

function apiKey(id: string, p: Integration) {
  if (!p.secret) return '';
  const data = Buffer.from(p.secret, 'base64');
  const cipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(id, p.provider),
    data.subarray(0, 12),
  );
  cipher.setAuthTag(data.subarray(-16));
  try {
    return cipher.update(data.subarray(12, -16), undefined, 'utf8') + cipher.final('utf8');
  } catch {
    throw new Error('Enter the API key again. The server encryption key has changed.');
  }
}

const BUILTIN_PROVIDERS: Record<string, { name: string; baseUrl: string }> = {
  openrouter: { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  mistral: { name: 'Mistral AI', baseUrl: 'https://api.mistral.ai/v1' },
  anthropic: { name: 'Claude Platform API', baseUrl: 'https://api.anthropic.com/v1' },
  openai: { name: 'OpenAI API', baseUrl: 'https://api.openai.com/v1' },
};

export function integrations(id: string): Integration[] {
  const saved = readSetting(key(id));
  const list: Integration[] = saved ? JSON.parse(saved) : [];
  // Built-in providers added later still appear for accounts that saved their list before.
  const known = new Set(list.map((p) => p.provider));
  for (const provider of AI_PROVIDERS) {
    if (!known.has(provider)) {
      list.push({
        provider,
        enabled: false,
        defaultModel: null,
        secret: '',
        ...BUILTIN_PROVIDERS[provider],
      });
    }
  }
  return list;
}

export function updateIntegration(
  id: string,
  provider: string,
  patch: SetAiProviderRequest | null,
) {
  const list = integrations(id);
  let p = list.find((item) => item.provider === provider);
  if (!patch) {
    if (!provider.startsWith('custom-')) throw invalid('Only custom integrations can be removed');
    writeSetting(key(id), JSON.stringify(list.filter((item) => item !== p)));
    return;
  }
  if (!p) {
    if (!patch.name || !patch.baseUrl || list.length >= 12)
      throw invalid('Invalid or too many integrations');
    const url = new URL(patch.baseUrl);
    const localHttp = url.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname);
    if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || url.search || url.hash)
      throw invalid(
        'Use a public HTTPS base URL, or HTTP on localhost/127.0.0.1/[::1], without credentials, query or fragment',
      );
    p = {
      provider,
      name: patch.name,
      baseUrl: url.href.replace(/\/+$/, ''),
      enabled: false,
      defaultModel: null,
      secret: '',
    };
    list.push(p);
  } else if (patch.baseUrl || patch.name)
    throw invalid('Create a new integration to change the endpoint');
  if (patch.apiKey !== undefined) p.secret = seal(id, provider, patch.apiKey);
  if (patch.enabled !== undefined) p.enabled = patch.enabled;
  if (patch.endpoint !== undefined) {
    const allowed = AI_PROVIDER_ENDPOINTS[provider] ?? [];
    if (!allowed.includes(patch.endpoint)) throw invalid('Unknown endpoint for this provider');
    p.baseUrl = patch.endpoint;
  }
  if (patch.defaultModel !== undefined) p.defaultModel = patch.defaultModel;
  writeSetting(key(id), JSON.stringify(list));
}

// Resolve once, validate and connect to that exact public address. Keep the original
// host for TLS and HTTP. Never follow redirects, including on keyless integrations.
async function customRequest(url: URL, init: RequestInit, signal: AbortSignal) {
  const { address } = await lookup(url.hostname, { family: 4 });
  const [a, b, c] = address.split('.').map(Number);
  if (
    [0, 10].includes(a) ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
    throw new Error('Only public endpoints and loopback (127.0.0.0/8) are allowed');
  return new Promise<Response>((resolve, reject) => {
    const req = (url.protocol === 'http:' ? httpRequest : request)(
      url,
      {
        agent: false,
        family: 4,
        method: init.method,
        signal,
        lookup: (_, __, cb) => cb(null, address, 4),
        headers: init.headers as Record<string, string>,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        if (status < 200 || status >= 600 || [204, 205, 304].includes(status)) {
          res.destroy();
          reject(new Error(`Provider HTTP ${status}`));
          return;
        }
        resolve(
          new Response(Readable.toWeb(res) as ReadableStream, {
            status,
            headers: { 'content-type': res.headers['content-type'] ?? '' },
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(init.body);
  });
}

export async function providerRequest(
  id: string,
  p: Integration,
  path: string,
  signal: AbortSignal,
  body?: unknown,
) {
  const token = apiKey(id, p);
  const url = new URL(`${p.baseUrl}/${path}`);
  const init: RequestInit = {
    method: body ? 'POST' : 'GET',
    signal,
    redirect: 'error',
    headers: {
      ...(token
        ? p.provider === 'anthropic'
          ? { 'x-api-key': token, 'anthropic-version': '2023-06-01' }
          : { Authorization: `Bearer ${token}` }
        : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  };
  const res = p.provider.startsWith('custom-')
    ? await customRequest(url, init, signal)
    : await fetch(url, init);
  if (!res.ok) {
    const text = await readBody(res, 65536);
    const detail = token ? text.replaceAll(token, '[redacted]') : text;
    throw new Error(`Provider HTTP ${res.status}: ${detail}`);
  }
  return res;
}

interface ModelInfo {
  id?: string;
  name?: string;
  architecture?: { output_modalities?: string[]; input_modalities?: string[] };
  supported_parameters?: string[];
  capabilities?: { completion_chat?: boolean; function_calling?: boolean };
}

export function chatModels(data: ModelInfo[]): AiModel[] {
  const models = new Map<string, AiModel>();
  for (const m of data) {
    if (
      !m ||
      typeof m.id !== 'string' ||
      !m.id ||
      m.id.length > 200 ||
      m.capabilities?.completion_chat === false ||
      m.capabilities?.function_calling === false ||
      m.architecture?.output_modalities?.includes('text') === false ||
      m.architecture?.input_modalities?.includes('text') === false ||
      m.supported_parameters?.includes('tools') === false ||
      /(?:^|[/:_-])(embed(?:ding)?s?|rerank|moderation|tts|whisper|dall-e|image-gen|ocr)(?:$|[/:_-])/i.test(
        m.id,
      )
    )
      continue;
    models.set(m.id, { id: m.id, name: typeof m.name === 'string' && m.name ? m.name : m.id });
  }
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const { name } of models.values()) {
    if (names.has(name)) repeated.add(name);
    names.add(name);
  }
  return [...models.values()].map((m) =>
    // A repeated name (several Mistral keys sharing one pretty name) falls back to the unique
    // key alone, so each entry carries exactly one label.
    repeated.has(m.name) ? { ...m, name: m.id } : m,
  );
}

export async function probe(id: string, p: Integration, parent?: AbortSignal) {
  if (!p.enabled || (!p.secret && !p.provider.startsWith('custom-'))) return [];
  const timeout = AbortSignal.timeout(10000);
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
  if (p.provider === 'openrouter') {
    const auth = await providerRequest(id, p, 'key', signal);
    await auth.body?.cancel();
  }
  const res = await providerRequest(id, p, 'models', signal);
  const { data } = JSON.parse(await readBody(res, 8_000_000));
  if (!Array.isArray(data)) throw new Error('Expected a model list from /models');
  return chatModels(data);
}

async function readBody(res: Response, limit: number) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error(`Provider HTTP ${res.status}: response exceeds ${limit} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString();
}
