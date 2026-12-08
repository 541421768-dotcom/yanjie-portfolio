import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { createDocuments } from '../db/documents.ts';
import { authorizedIdentity, verifyOwner } from '../netlify/server/owner.ts';
import { createPortfolioHandler } from '../netlify/server/portfolio.ts';
import { selectedProjects } from '../public/curation.mjs';

const origin = 'https://portfolio.test';
const spoofed = { 'oai-authenticated-user-id': 'spoofed', 'oai-authenticated-user-email': 'yanyongjie1991@gmail.com' };

test('owner policy requires a verified Identity account and a server-managed role', async context => {
  const account = { id: 'owner', email: 'yanyongjie1991@gmail.com', confirmed_at: '2026-01-02T00:00:00Z', app_metadata: { roles: ['portfolio-owner'] } };
  assert.equal(authorizedIdentity(account), 'owner');
  assert.equal(authorizedIdentity({ ...account, email: 'another@example.com' }), null);
  assert.equal(authorizedIdentity({ ...account, confirmed_at: null }), null);
  assert.equal(authorizedIdentity({ ...account, app_metadata: {}, user_metadata: account.app_metadata }), null);
  const identitySite = { url: origin, name: 'portfolio-test' };
  const identityContext = { url: new URL(origin), site: identitySite, deploy: { id: 'test-deploy' }, cookies: { get: () => null } };
  assert.equal(await verifyOwner(identityContext), null);
  let called = 0;
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(String(url), `${origin}/.netlify/identity/user`);
    assert.equal(options.redirect, 'error');
    called++;
    return called === 1 ? Response.json({}, { status: 401 }) : Response.json(account);
  });
  const withCookie = { ...identityContext, url: new URL('https://untrusted.example'), cookies: { get: () => 'test.jwt.value' } };
  assert.equal(await verifyOwner(withCookie), null);
  assert.equal(await verifyOwner(withCookie), 'owner');
});

test('published migration, owner-only routes, atomic revisions and restart persistence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'yanjie-pg-'));
  let client = new PGlite(directory);
  try {
    const migrations = new URL('../netlify/database/migrations/', import.meta.url);
    const files = (await readdir(migrations, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name));
    for (const file of files) {
      await client.exec(await readFile(new URL(file.isDirectory() ? `${file.name}/migration.sql` : file.name, migrations), 'utf8'));
    }
    const load = async () => createPortfolioHandler({
      documents: createDocuments(statement => drizzle({ client }).execute(statement)),
      templates: Object.fromEntries(await Promise.all(['home', 'admin', 'login'].map(async name => [name,
        await readFile(new URL(`../netlify/server/templates/${name}.html`, import.meta.url), 'utf8'),
      ]))),
      putImage: async (key, value) => {
        await client.query('INSERT INTO test_blobs VALUES ($1, $2)', [key, new Uint8Array(value)]);
      },
      getImage: async (key, imported, head) => {
        if (imported) return null;
        const result = await client.query('SELECT bytes FROM test_blobs WHERE key = $1', [key]);
        const bytes = result.rows[0]?.bytes;
        return bytes && { body: head ? null : new Blob([bytes]).stream(), bytes: bytes.length };
      },
    });
    await client.exec('CREATE TABLE test_blobs (key text PRIMARY KEY, bytes bytea NOT NULL)');
    let handler = await load();
    const request = (path, { method = 'GET', data, owner = false, headers = {} } = {}) => handler(
      new Request(origin + path, {
        method,
        headers: { Origin: origin, ...spoofed, ...(data instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: data instanceof FormData ? data : data === undefined ? undefined : JSON.stringify(data),
      }), origin, async () => owner ? 'verified-owner' : null,
    );
    const get = async (path, owner = false) => (await request(path, { owner })).json();
    const save = (path, data, owner = true, headers) => request(path, { method: 'PUT', owner, data, headers });
    const publicPortfolio = await get('/api/portfolio');
    assert.equal(publicPortfolio.projects.length, 21);
    assert.equal(selectedProjects(publicPortfolio.projects).length, 12);
    assert.equal(publicPortfolio.projects.flatMap(project => project.details).length, 137);
    assert.equal(publicPortfolio.canManage, false);
    assert.ok((await (await request('/')).text()).includes('拥有10年品牌与视觉设计经验'));
    for (const path of ['/admin', '/api/portfolio?admin=1', '/api/intro', '/api/footer']) {
      assert.equal((await request(path)).status, 403);
    }
    assert.equal((await request('/admin', { owner: true })).status, 200);
    for (const path of ['/api/portfolio', '/api/intro', '/api/footer']) {
      assert.equal((await save(path, {}, false)).status, 403);
      assert.equal((await save(path, {}, true, { Origin: 'https://foreign.example' })).status, 403);
    }
    assert.equal((await request('/api/upload', { method: 'POST' })).status, 403);
    const initial = await get('/api/portfolio?admin=1', true);
    assert.equal(initial.revision, 0);
    const update = { projects: initial.projects.map((project, index) => index ? project : { ...project, published: false }), revision: 0 };
    const results = await Promise.all([save('/api/portfolio', update), save('/api/portfolio', update)]);
    assert.deepEqual(results.map(response => response.status).sort(), [200, 409]);
    assert.equal((await get('/api/portfolio')).projects.length, 20);
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
    const upload = (bytes, owner) => {
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: 'image/png' }), 'image.png');
      return request('/api/upload', { method: 'POST', owner, data: form });
    };
    assert.equal((await upload(image, false)).status, 403);
    assert.equal((await upload('not an image', true)).status, 415);
    const uploaded = await upload(image, true);
    assert.equal(uploaded.status, 200);
    const { url } = await uploaded.json();
    assert.equal((await request(url)).status, 404);
    assert.equal((await request(url, { owner: true })).headers.get('cache-control'), 'private, no-store');
    const original = await get('/api/intro', true);
    const intro = { ...original.intro, greeting: 'HELLO', introduction: '<script>not executable</script>', portrait: { url, width: 1, height: 1 } };
    assert.equal((await save('/api/intro', { intro, revision: 0 })).status, 200);
    assert.equal((await save('/api/intro', { intro, revision: 0 })).status, 409);
    const { footer } = await get('/api/footer', true);
    footer.highlight = '谢谢';
    assert.equal((await save('/api/footer', { footer, revision: 0 })).status, 200);
    assert.equal((await save('/api/footer', { footer, revision: 0 })).status, 409);
    await client.close();
    client = new PGlite(directory);
    handler = await load();
    const page = await (await request('/')).text();
    assert.ok(page.includes('&lt;script&gt;not executable&lt;/script&gt;'));
    assert.ok(page.includes('谢谢'));
    assert.ok(page.includes(`src="${url}"`));
    assert.equal((await get('/api/portfolio?admin=1', true)).revision, 1);
    assert.deepEqual(Buffer.from(await (await request(url)).arrayBuffer()), image);
    assert.equal((await request(url, { method: 'HEAD' })).headers.get('content-length'), String(image.length));
    assert.equal((await save('/api/intro', { intro: { ...intro, portrait: null }, revision: 1 })).status, 200);
    assert.equal((await request(url)).status, 404);
  } finally {
    await client.close();
    await rm(directory, { recursive: true, force: true });
  }
});
