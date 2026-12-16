/**
 * Server settings, read once from the environment and validated. The server refuses to
 * start on an invalid value, and in production on a missing secret. See `.env.example`.
 */
import { resolve } from 'node:path';
import { z } from 'zod';

const DEV_SECRET = 'dev-only-secret-never-use-in-production-0123456789';

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? fallback : v === 'true' || v === '1'));

/** An email address, or nothing (an empty value counts as nothing). */
const optionalEmail = z.email().optional().or(z.literal('').transform(() => undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** Holds the database, audio files and images. Back this directory up. */
  DATA_DIR: z
    .string()
    .min(1)
    // Dev default: the team's canonical dev database, so a plain `pnpm dev`
    // from the root serves the same data as the documented `DATA_DIR=../../tmp/dev-data`
    // runs. Tests and production always set DATA_DIR explicitly.
    .default('../../tmp/dev-data'),
  /** Public address of the app, as users type it (scheme and host, no trailing slash). */
  PUBLIC_URL: z.url().default('http://localhost:3000'),
  /** Extra browser origins allowed to call the API, comma separated (the dev web server). */
  TRUSTED_ORIGINS: z.string().default('http://localhost:5173'),
  AUTH_SECRET: z.string().min(32).optional(),
  /**
   * The account with this email is an admin. The default is an unrouteable
   * placeholder; production should set its own — see the sign-up race note in
   * `.env.example`.
   */
  ADMIN_EMAIL: z.email().default('admin@roleplay-tunes.local'),
  /** Folder of the built web app to serve. Empty: API only. */
  WEB_DIST: z.string().optional(),
  /** Folder of the built icon sets. Defaults to the web app's `icons` folder. */
  ICONS_DIR: z.string().optional(),
  /**
   * Folder of downloader plugins, one sub-folder each, loaded at server start. Gitignored: the
   * host brings its own. Defaults to `plugins/` at the repository root.
   */
  PLUGINS_DIR: z.string().optional(),
  /** Abort one network request made for a plugin after this many milliseconds. */
  PLUGIN_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  /** Give up on one plugin call (and restart its worker if it is stuck) after this long. */
  PLUGIN_CALL_TIMEOUT_MS: z.coerce.number().int().min(1000).default(120000),
  /**
   * A browser to connect to for plugins that browse (a CDP address such as
   * `ws://browser:9222`). Empty: a local Playwright Chromium is launched when one is needed.
   */
  PLUGINS_BROWSER_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  /**
   * A FlareSolverr instance (`http://flaresolverr:8191`) used to clear bot-check pages for the
   * downloader plugins. Empty: bot-checked pages are reported as such.
   */
  FLARESOLVERR_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  /**
   * The server's cache. `node-cache` (the default): in-process, gone with the process. `redis`:
   * an external store reached over the Redis protocol (Redis, Valkey, KVRocks). See CACHE_STORE_URL.
   */
  CACHE_MODE: z.enum(['node-cache', 'redis']).optional(),
  /** Where the external store lives (`redis://` or `rediss://`). Required in `redis` mode. */
  CACHE_STORE_URL: z.string().trim().optional(),
  /** Namespace every cache key carries, so one store can be shared between applications. */
  CACHE_KEY_PREFIX: z.string().default('discover:'),
  /** Default TTL, in seconds, when nothing more specific sets one (such as a manifest's cachePolicy). 0 disables caching. */
  CACHE_TTL_SEC: z.coerce.number().int().min(0).default(3600),
  /** In-process store only: the most keys kept before the oldest are evicted. */
  CACHE_MAX_KEYS: z.coerce.number().int().min(1).default(10000),
  /** Set when running behind a reverse proxy, so client addresses are read correctly. */
  TRUST_PROXY: bool(false),
  RATE_LIMIT: bool(true),
  /**
   * How the contact form works. `local`: this server stores the messages, and an
   * administrator reads them in the admin page. `smtp`: this server emails each message to
   * CONTACT_FORM_TO through the SMTP_* server, and keeps nothing. Empty (the default): no
   * contact form at all.
   */
  CONTACT_FORM_MODE: z.enum(['', 'local', 'smtp']).optional(),
  /** Who receives the contact messages, in `smtp` mode. */
  CONTACT_FORM_TO: optionalEmail,
  /** The mail server that sends them, in `smtp` mode. */
  SMTP_HOST: z.string().trim().optional(),
  /** 587 by default (submission, upgraded to TLS); 465 for TLS from the first byte. */
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  /** TLS from the first byte. Defaults to true on port 465, false otherwise. */
  SMTP_SECURE: z.enum(['true', 'false', '1', '0']).optional(),
  /** The account the server signs in with. Leave both empty for a server that needs none. */
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  /** The sender of the messages: an address the mail server lets SMTP_USER send from. */
  SMTP_FROM: optionalEmail,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  isTest: boolean;
  host: string;
  port: number;
  dataDir: string;
  /** `:memory:` under test, a file in the data directory otherwise. */
  databasePath: string;
  audioDir: string;
  imageDir: string;
  /** Covers read from the files of local folders, one per distinct picture. */
  localCoversDir: string;
  tmpDir: string;
  publicUrl: string;
  trustedOrigins: string[];
  authSecret: string;
  adminEmail: string;
  webDist: string | undefined;
  iconsDir: string;
  /** Folder the downloader plugins are read from. */
  pluginsDir: string;
  /** Timeout of one network request made for a plugin, in milliseconds. */
  pluginRequestTimeoutMs: number;
  /** Timeout of one plugin call, in milliseconds. */
  pluginCallTimeoutMs: number;
  /** CDP address of a browser to connect to, or undefined to launch a local one. */
  pluginsBrowserUrl: string | undefined;
  /** Base URL of a FlareSolverr instance, or undefined to leave bot checks to the browser alone. */
  flaresolverrUrl: string | undefined;
  /** The server's cache (used by the downloader plugins' requests, among others). */
  cache: CacheSettings;
  trustProxy: boolean;
  rateLimit: boolean;
  logLevel: string;
  /** How the contact form runs; `off` hides it. */
  contactFormMode: 'off' | 'local' | 'smtp';
  /** Where and how `smtp` mode sends the messages. Null in any other mode. */
  smtp: SmtpSettings | null;
}

export interface CacheSettings {
  mode: 'node-cache' | 'redis';
  /** Set only in `redis` mode. */
  storeUrl: string | undefined;
  /** The namespace every cache key carries. */
  keyPrefix: string;
  /** Default TTL, in seconds; a manifest's cachePolicy overrides it per request type. */
  ttlSec: number;
  /** In-process store only: the most keys kept before the oldest are evicted. */
  maxKeys: number;
}

export interface SmtpSettings {
  host: string;
  port: number;
  /** TLS from the first byte (port 465); otherwise the connection is upgraded with STARTTLS. */
  secure: boolean;
  /** Null for a mail server that takes mail without signing in. */
  auth: { user: string; pass: string } | null;
  from: string;
  to: string;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid server settings:\n${lines.join('\n')}`);
  }
  const env = parsed.data;
  const isProduction = env.NODE_ENV === 'production';
  const isTest = env.NODE_ENV === 'test';

  // Vitest started without `apps/server/vitest.config.ts` (from the repo root, say) skips
  // `src/test/setup.ts`, which isolates the suite: files would land in the development data
  // folder, or the database would be a file. Only that setup sets the marker.
  if (source.VITEST && (!isTest || source.DND_SERVER_TEST_ISOLATED !== '1')) {
    throw new Error(
      'Server tests must run through apps/server/vitest.config.ts (`pnpm --filter @dnd/server ' +
        'test`), which keeps the development data out of reach',
    );
  }

  if (isProduction && !env.AUTH_SECRET) {
    throw new Error('Invalid server settings:\n  AUTH_SECRET: required in production');
  }
  if (isProduction && env.AUTH_SECRET === DEV_SECRET) {
    throw new Error('Invalid server settings:\n  AUTH_SECRET: the development secret is refused');
  }

  const contactFormMode =
    env.CONTACT_FORM_MODE === 'local' || env.CONTACT_FORM_MODE === 'smtp'
      ? env.CONTACT_FORM_MODE
      : 'off';
  let smtp: SmtpSettings | null = null;
  if (contactFormMode === 'smtp') {
    const missing = (
      [
        ['SMTP_HOST', env.SMTP_HOST],
        ['SMTP_FROM', env.SMTP_FROM],
        ['CONTACT_FORM_TO', env.CONTACT_FORM_TO],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([name]) => `  ${name}: required when CONTACT_FORM_MODE=smtp`);
    if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
      missing.push('  SMTP_USER, SMTP_PASSWORD: set both, or neither');
    }
    if (missing.length > 0) throw new Error(`Invalid server settings:\n${missing.join('\n')}`);
    const port = env.SMTP_PORT ?? 587;
    smtp = {
      host: env.SMTP_HOST!,
      port,
      secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' || env.SMTP_SECURE === '1' : port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD! } : null,
      from: env.SMTP_FROM!,
      to: env.CONTACT_FORM_TO!,
    };
  }

  const cacheMode: 'node-cache' | 'redis' = env.CACHE_MODE === 'redis' ? 'redis' : 'node-cache';
  if (cacheMode === 'redis' && !env.CACHE_STORE_URL) {
    throw new Error('Invalid server settings:\n  CACHE_STORE_URL: required when CACHE_MODE=redis');
  }

  const dataDir = resolve(env.DATA_DIR);
  const webDist = env.WEB_DIST ? resolve(env.WEB_DIST) : undefined;
  return {
    env: env.NODE_ENV,
    isProduction,
    isTest,
    host: env.HOST,
    port: env.PORT,
    dataDir,
    databasePath: isTest ? ':memory:' : resolve(dataDir, 'app.db'),
    audioDir: resolve(dataDir, 'audio'),
    imageDir: resolve(dataDir, 'images'),
    localCoversDir: resolve(dataDir, 'local-covers'),
    tmpDir: resolve(dataDir, 'tmp'),
    publicUrl: env.PUBLIC_URL.replace(/\/+$/, ''),
    trustedOrigins: env.TRUSTED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    authSecret: env.AUTH_SECRET ?? DEV_SECRET,
    adminEmail: env.ADMIN_EMAIL.toLowerCase(),
    webDist,
    iconsDir: env.ICONS_DIR
      ? resolve(env.ICONS_DIR)
      : webDist
        ? resolve(webDist, 'icons')
        : resolve('../web-v2/public/icons'),
    // Tests never pick up the real plugins: their default is a folder of their own data.
    pluginsDir: env.PLUGINS_DIR
      ? resolve(env.PLUGINS_DIR)
      : isTest
        ? resolve(dataDir, 'plugins')
        : resolve('../../plugins'),
    pluginRequestTimeoutMs: env.PLUGIN_REQUEST_TIMEOUT_MS,
    pluginCallTimeoutMs: env.PLUGIN_CALL_TIMEOUT_MS,
    pluginsBrowserUrl: env.PLUGINS_BROWSER_URL || undefined,
    flaresolverrUrl: env.FLARESOLVERR_URL || undefined,
    cache: {
      mode: cacheMode,
      storeUrl: env.CACHE_STORE_URL || undefined,
      keyPrefix: env.CACHE_KEY_PREFIX,
      ttlSec: env.CACHE_TTL_SEC,
      maxKeys: env.CACHE_MAX_KEYS,
    },
    trustProxy: env.TRUST_PROXY,
    rateLimit: isTest ? source.RATE_LIMIT === 'true' : env.RATE_LIMIT,
    logLevel: env.LOG_LEVEL ?? (isTest ? 'silent' : 'info'),
    contactFormMode,
    smtp,
  };
}

export const config = loadConfig();
