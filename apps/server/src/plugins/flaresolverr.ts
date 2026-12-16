/**
 * FlareSolverr, when one is configured (`FLARESOLVERR_URL`): asks it to clear a bot-check
 * page in its own headless browser, and hands back the User-Agent and cookies (typically
 * `cf_clearance`) that make the next request pass. Returns null when no instance is
 * configured or the solve fails, so callers can fall back to plain browsing.
 */
import { config } from '../config.js';

export interface FlareSolverrCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
}

export interface FlareSolverrSolution {
  userAgent: string;
  cookies: FlareSolverrCookie[];
}

/** A bot-check interstitial, from Cloudflare and friends. */
export const BOT_CHECK = /cf-challenge|challenge-platform|Just a moment|Checking your browser/i;

/** The `cf_clearance` cookie and the User-Agent it is bound to, as a Cookie header and headers. */
export function solutionHeaders(solution: FlareSolverrSolution): Record<string, string> {
  return {
    'user-agent': solution.userAgent,
    cookie: solution.cookies.map((c) => `${c.name}=${c.value}`).join('; '),
  };
}

interface FlareSolverrResponse {
  status: string;
  solution?: {
    userAgent?: string;
    cookies?: FlareSolverrCookie[];
  };
}

/**
 * Solves `url` through FlareSolverr's `request.get` command. Null when `FLARESOLVERR_URL`
 * is unset or the instance does not answer, never an exception.
 */
export async function solveWithFlareSolverr(url: string): Promise<FlareSolverrSolution | null> {
  const base = config.flaresolverrUrl;
  if (!base) return null;
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}/v1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cmd: 'request.get', url, maxTimeout: 60_000 }),
      signal: AbortSignal.timeout(70_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as FlareSolverrResponse;
    if (data.status !== 'ok' || !data.solution?.userAgent || !data.solution.cookies?.length)
      return null;
    return { userAgent: data.solution.userAgent, cookies: data.solution.cookies };
  } catch {
    return null;
  }
}
