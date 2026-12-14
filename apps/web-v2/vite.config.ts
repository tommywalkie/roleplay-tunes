/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

// Shown next to the product name: read in the app as import.meta.env.VITE_APP_VERSION.
process.env.VITE_APP_VERSION = pkg.version;

/** One library as authored above: how it is named, and the packages it stands for. */
interface LibraryEntry {
  /** Names the logo under `/libraries`, when the app ships one. */
  id: string;
  name: string;
  /** The package the version, licence and home page are read from, in order of preference. */
  packages: string[];
}

/** One library as the credits show it, with its facts read from the installed package. */
interface Library {
  id: string;
  name: string;
  version: string;
  licence: string;
  home: string;
}

/**
 * The libraries the credits show, in the order they are shown. Authored by hand: only the
 * ones worth naming are here, each taken from the manifest of the package in `packages`
 * (the first one that is installed), so a version never drifts.
 */
const LIBRARIES: LibraryEntry[] = [
  // Front end
  { id: 'react', name: 'React', packages: ['react'] },
  { id: 'react-router', name: 'React Router', packages: ['react-router'] },
  { id: 'tanstack', name: 'TanStack Query', packages: ['@tanstack/react-query'] },
  { id: 'tiptap', name: 'TipTap', packages: ['@tiptap/react'] },
  { id: 'react-toastify', name: 'React-Toastify', packages: ['react-toastify'] },
  { id: 'js-tiktoken', name: 'js-tiktoken', packages: ['js-tiktoken'] },
  { id: 'tailwind', name: 'Tailwind CSS', packages: ['tailwindcss'] },
  { id: 'vite', name: 'Vite', packages: ['vite'] },
  { id: 'vitest', name: 'Vitest', packages: ['vitest'] },
  // Back end
  { id: 'fastify', name: 'Fastify', packages: ['fastify'] },
  { id: 'drizzle-orm', name: 'Drizzle ORM', packages: ['drizzle-orm'] },
  { id: 'better-sqlite3', name: 'SQLite 3', packages: ['better-sqlite3'] },
  { id: 'zod', name: 'Zod', packages: ['zod'] },
  { id: 'sharp', name: 'sharp', packages: ['sharp'] },
  { id: 'marked', name: 'Marked', packages: ['marked'] },
  { id: 'ioredis', name: 'ioredis', packages: ['ioredis'] },
  // Browser automation, last
  { id: 'playwright', name: 'Playwright', packages: ['playwright'] },
];

/**
 * The libraries above, each with the version, licence and home page of the first of its
 * packages that is installed in either app.
 */
function readLibraries(): Library[] {
  const apps = ['web-v2', 'server'].map((app) => {
    const dir = fileURLToPath(new URL(`../${app}/`, import.meta.url));
    return { dir, resolve: createRequire(path.join(dir, 'package.json')) };
  });
  return LIBRARIES.flatMap((library) => {
    for (const { dir, resolve } of apps) {
      for (const name of library.packages) {
        const meta = readManifest(dir, resolve, name);
        if (meta) return [{ ...libraryOf(meta), id: library.id, name: library.name }];
      }
    }
    // Not installed (e.g. an optional one left out): the credits simply skip it.
    return [];
  });
}

/** A dependency's own manifest: from its folder, else through its `exports` map. */
function readManifest(dir: string, resolve: ReturnType<typeof createRequire>, name: string) {
  try {
    return JSON.parse(readFileSync(path.join(dir, 'node_modules', name, 'package.json'), 'utf8'));
  } catch {
    try {
      return JSON.parse(readFileSync(resolve.resolve(`${name}/package.json`), 'utf8'));
    } catch {
      return null;
    }
  }
}

/** The version, licence and home page a dependency's manifest carries. */
function libraryOf(meta: Record<string, unknown>) {
  const repository = meta.repository as { url?: string } | string | undefined;
  const home =
    (typeof meta.homepage === 'string' && meta.homepage) ||
    (typeof repository === 'string' ? repository : repository?.url) ||
    '';
  return {
    version: typeof meta.version === 'string' ? meta.version : '',
    licence: typeof meta.license === 'string' ? meta.license : '',
    home: home.replace(/^git\+/, '').replace(/\.git$/, ''),
  };
}

// Shown in the credits as the libraries the app is built on: the list above, with each
// version, licence and home page read from the installed package.
process.env.VITE_LIBRARIES = JSON.stringify(readLibraries());

// The API server trusts http://localhost:5173 by default (TRUSTED_ORIGINS), and the session
// cookie is same-origin through this proxy, so the port is fixed.
export default defineConfig({
  // No env files read by Vite: Node loads apps/web-v2/.env for the dev server only (see
  // the `dev` script), and Vite still exposes `VITE_*` variables from the environment. A
  // setting the server owns reaches the app at runtime instead (see contact.js).
  envDir: false,
  plugins: [
    react(),
    tailwindcss(),
    // In production the server fills in PUBLIC_URL; the build keeps the placeholder for it.
    {
      name: 'dev-public-url',
      apply: 'serve',
      transformIndexHtml: (html) => html.replaceAll('__PUBLIC_URL__', 'http://localhost:5173'),
    },
  ],
  build: {
    rolldownOptions: {
      output: {
        // A minified build drops every comment by default, and with them the copyright and
        // licence notices (`@license`, `/*!`) that MIT and ISC ask to keep in each copy.
        comments: { legal: true },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://localhost:3000' },
    // A file written in pieces, or replaced by an atomic rename, is read only once its
    // write has settled: Vite never serves a half-written or intermediate version of it.
    watch: { awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 } },
    // Development modules are never cached, so a plain reload refetches the current file
    // instead of replaying a transform the browser already holds.
    headers: { 'Cache-Control': 'no-store' },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
