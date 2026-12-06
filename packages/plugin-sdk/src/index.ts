/**
 * `@dnd/plugin-sdk`: the contract between Roleplay Tunes and its downloader plugins. The manifest
 * a plugin folder holds, and the functions its entry module exports. How a server runs plugins
 * (workers, rate limits, cache, browser) is the server's own.
 */
export * from './manifest.js';
export * from './plugin.js';
