/**
 * The browser behind `ctx.browse` and `ctx.browseText`. Started only when a plugin browses:
 * a local Playwright Chromium, or the browser at `PLUGINS_BROWSER_URL` (CDP) when one is set.
 * Closed again once nothing has used it for a while. Knows nothing about any site.
 */
import { existsSync } from 'node:fs';
import type { BrowseOptions } from '@dnd/plugin-sdk';
import { config } from '../config.js';
import { BOT_CHECK, solveWithFlareSolverr, solutionHeaders } from './flaresolverr.js';

/** How long the browser stays up with nothing to do. */
const IDLE_MS = 60_000;

/** The user agent the browser presents. */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type { BrowseOptions };

export interface BrowseAnswer {
  url: string;
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ArrayBuffer | null;
}

interface PwResponse {
  status(): number;
  statusText(): string;
  url(): string;
  headers(): Record<string, string>;
  body(): Promise<Buffer>;
}
interface PwPage {
  goto(url: string, o?: { waitUntil?: string; timeout?: number }): Promise<{ status(): number } | null>;
  content(): Promise<string>;
  close(): Promise<void>;
}
interface PwContext {
  request: {
    get(url: string, o?: { headers?: Record<string, string>; timeout?: number }): Promise<PwResponse>;
  };
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}
interface PwBrowser {
  contexts(): PwContext[];
  newContext(o?: { userAgent?: string }): Promise<PwContext>;
  close(): Promise<void>;
}
interface PwChromium {
  launch(o: { headless: boolean }): Promise<PwBrowser>;
  connectOverCDP(url: string): Promise<PwBrowser>;
  executablePath(): string;
}

/** Playwright, loaded only when a plugin browses. A variable specifier keeps it out of the bundle. */
async function playwright(): Promise<PwChromium> {
  const name = 'playwright';
  const mod = (await import(name)) as { chromium: PwChromium };
  return mod.chromium;
}

let session: Promise<{ browser: PwBrowser; context: PwContext }> | undefined;
let busy = 0;
let idleTimer: NodeJS.Timeout | undefined;

async function open(): Promise<{ browser: PwBrowser; context: PwContext }> {
  const chromium = await playwright();
  const browser = config.pluginsBrowserUrl
    ? await chromium.connectOverCDP(config.pluginsBrowserUrl)
    : await chromium.launch({ headless: true });
  // A connected browser may refuse new contexts (some light engines): use the one it has.
  const context = config.pluginsBrowserUrl
    ? (browser.contexts()[0] ?? (await browser.newContext({ userAgent: BROWSER_UA })))
    : await browser.newContext({ userAgent: BROWSER_UA });
  return { browser, context };
}

/** Runs `work` with the browser up, and closes it after the idle delay once nothing uses it. */
async function withBrowser<T>(work: (context: PwContext) => Promise<T>): Promise<T> {
  clearTimeout(idleTimer);
  busy++;
  try {
    session ??= open().catch((error: unknown) => {
      session = undefined;
      throw error;
    });
    const { context } = await session;
    return await work(context);
  } finally {
    busy--;
    if (busy === 0) idleTimer = setTimeout(() => void closeBrowser(), IDLE_MS);
  }
}

/** Closes the browser now (idle, reload, shutdown). */
export async function closeBrowser(): Promise<void> {
  clearTimeout(idleTimer);
  const current = session;
  session = undefined;
  if (!current) return;
  try {
    await (await current).browser.close();
  } catch {
    // Already gone.
  }
}

/** One request through the browser (its cookies and fingerprint), whole body at once. */
export function browse(url: string, options: BrowseOptions = {}): Promise<BrowseAnswer> {
  return withBrowser(async (context) => {
    const answer = await context.request.get(url, {
      ...(options.headers ? { headers: options.headers } : {}),
      timeout: options.timeoutMs ?? config.pluginRequestTimeoutMs,
    });
    const status = answer.status();
    const empty = status === 204 || status === 205 || status === 304;
    const bytes = empty ? null : await answer.body();
    return {
      url: answer.url(),
      status,
      statusText: answer.statusText(),
      headers: Object.entries(answer.headers()),
      body: bytes ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer : null,
    };
  });
}

/** A page's HTML, once it has reached the asked-for state. */
export function browseText(url: string, options: BrowseOptions = {}): Promise<string> {
  return withBrowser(async (context) => {
    const page = await context.newPage();
    let html: string;
    try {
      await page.goto(url, {
        waitUntil: options.waitFor ?? 'domcontentloaded',
        timeout: options.timeoutMs ?? config.pluginRequestTimeoutMs,
      });
      html = await page.content();
    } finally {
      await page.close();
    }
    // A bot-check interstitial: ask FlareSolverr for the clearance, retry once with it.
    // Only when one is configured; otherwise the page is returned as-is.
    if (BOT_CHECK.test(html)) {
      const solution = await solveWithFlareSolverr(url);
      if (solution) {
        const answer = await context.request.get(url, {
          headers: { ...solutionHeaders(solution), ...(options.headers ?? {}) },
          timeout: options.timeoutMs ?? config.pluginRequestTimeoutMs,
        });
        html = await answer.body().then((b) => b.toString('utf8'));
      }
    }
    return html;
  });
}

/** Whether browsing can run here: a browser address is set, or a local Chromium is installed. */
export async function browserAvailable(): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (config.pluginsBrowserUrl) return { ok: true };
  try {
    const binary = (await playwright()).executablePath();
    if (!existsSync(binary)) {
      return { ok: false, reason: 'no browser: set PLUGINS_BROWSER_URL, or run "npx playwright install chromium"' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'no browser: set PLUGINS_BROWSER_URL, or install Playwright' };
  }
}
