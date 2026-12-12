/**
 * The admin "rules languages" setting: the languages the server rules can be written in.
 *
 * Like the other route suites, this file runs against one in-memory database (the Vitest
 * setup picks `:memory:` when NODE_ENV is "test"), so the setting a test writes is seen by
 * the next one; `afterEach` puts the default back.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { buildApp } from '../app.js';

import {
  DEFAULT_RULE_LANGUAGES,
  ruleLanguages,
  setRuleLanguages,
  writeSetting,
} from '../settings.js';

import { call, expectError, signUp, type TestUser } from '../test/helpers.js';

/** The default `ADMIN_EMAIL`; signing up with it is how the tests fake an admin. */
const ADMIN_EMAIL = 'admin@roleplay-tunes.local';

let app: FastifyInstance;
let admin: TestUser;

beforeAll(async () => {
  app = await buildApp();
  admin = await signUp(app, ADMIN_EMAIL);
});
afterEach(() => {
  setRuleLanguages(DEFAULT_RULE_LANGUAGES);
});
afterAll(async () => {
  setRuleLanguages(DEFAULT_RULE_LANGUAGES);
  await app.close();
});

const getSettings = () => call(app, admin, 'GET', '/api/admin/settings');

const putLanguages = (user: TestUser | null, languages: unknown) =>
  call(app, user, 'PUT', '/api/admin/settings/languages', { languages });

describe('GET /api/admin/settings', () => {
  it('returns English as the rule language by default', async () => {
    const res = await getSettings();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().languages).toEqual(['en']);
  });
});

describe('PUT /api/admin/settings/languages', () => {
  it('accepts known languages and a following GET shows them', async () => {
    const res = await putLanguages(admin, ['en', 'es', 'pt']);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().languages).toEqual(['en', 'es', 'pt']);
    expect((await getSettings()).json().languages).toEqual(['en', 'es', 'pt']);
  });

  it('rejects an unknown language with a 400 validation error', async () => {
    expectError(await putLanguages(admin, ['xx']), 400, 'validation');
    // The stored setting is untouched.
    expect((await getSettings()).json().languages).toEqual(['en']);
  });

  it('rejects an empty list with a 400 validation error', async () => {
    expectError(await putLanguages(admin, []), 400, 'validation');
  });

  it('refuses a non-admin with 403 and a signed-out caller with 401', async () => {
    const user = await signUp(app);
    expectError(await putLanguages(user, ['en']), 403, 'forbidden');
    expectError(await putLanguages(null, ['en']), 401, 'unauthorized');
    expect((await getSettings()).json().languages).toEqual(['en']);
  });

  it('makes the admin terms cover exactly the enabled rule languages', async () => {
    expect((await putLanguages(admin, ['en', 'es'])).statusCode).toBe(200);
    const terms = await call(app, admin, 'GET', '/api/admin/settings/terms');
    expect(terms.statusCode, terms.body).toBe(200);
    expect(Object.keys(terms.json().rules).sort()).toEqual(['en', 'es']);
  });
});

describe('ruleLanguages fallback', () => {
  it('falls back to the default when the stored value is not JSON', () => {
    writeSetting('rulesLanguages', 'not json');
    expect(ruleLanguages()).toEqual(['en']);
  });

  it('falls back to the default when the stored list holds an unknown language', () => {
    writeSetting('rulesLanguages', JSON.stringify(['en', 'xx']));
    expect(ruleLanguages()).toEqual(DEFAULT_RULE_LANGUAGES);
  });
});
