import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // The workspace packages are TypeScript source: compile them into the bundle. Every other
  // dependency stays external and is installed normally.
  noExternal: ['@dnd/shared', '@dnd/plugin-sdk'],
  // The migrations SQL lives in `apps/server/drizzle/`, read at start; it is not bundled.
  external: ['drizzle-kit'],
});
