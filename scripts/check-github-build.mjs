import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function inspectPage(path) {
  const html = read('dist/' + path + 'index.html');
  const policy = html.match(/<meta http-equiv="content-security-policy" content="([^"]+)"/)?.[1];
  assert.ok(policy, 'Build the production site before checking its policy');
  const scripts = policy.match(/script-src ([^;]+)/)[1];
  assert.doesNotMatch(scripts, /unsafe-inline|unsafe-eval/);
  for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const [, attrs, code] = match;
    if (attrs.includes('application/ld+json')) continue;
    assert.ok(match.index > html.indexOf(policy));
    if (attrs.includes('src=')) continue;
    const hash = createHash('sha256').update(code).digest('base64');
    assert.ok(scripts.includes(`'sha256-${hash}'`), 'Inline script must be allowed by hash');
  }
  return { html, policy, scripts };
}

test('built token page is isolated from analytics and assistant scripts', () => {
  const { html, policy, scripts } = inspectPage('github-export/');
  assert.doesNotMatch(html, /cloudflareinsights|data-cf-beacon|astro-island|api\/assistant/);
  assert.match(policy, /connect-src https:\/\/api\.github\.com\/gists;/);
  assert.match(policy, /form-action 'none'/);
  assert.match(policy, /worker-src 'none'/);
  assert.match(scripts.trim(), /^'self'( 'sha256-[^']+')*$/);
  const tags = [...html.matchAll(/<script[^>]*>/g)];
  assert.equal(tags.length, 1);
  assert.match(tags[0][0], /src="\/_astro\/github-export[^"]+\.js"/);
  for (const file of ['public/_headers', 'netlify.toml', 'vercel.json']) {
    const config = read(file);
    assert.match(config, /frame-ancestors 'none'/);
    assert.match(config, /github-export[\s\S]*script-src 'self'; connect-src https:\/\/api.github.com\/gists;/);
  }
});

test('course policy permits hydration, the local worker, assistant and configured traffic services', () => {
  const { html, policy, scripts } = inspectPage('');
  assert.match(html, /astro-island/);
  assert.match(policy, /worker-src 'self'/);
  assert.match(policy, /connect-src 'self'/);
  assert.doesNotMatch(policy, /api\.github\.com/);
  if (html.includes('data-cf-beacon')) {
    assert.match(scripts, /https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/);
    assert.match(policy, /connect-src [^;]*https:\/\/cloudflareinsights\.com/);
  }
  if (process.env.PUBLIC_VISITOR_STATS_URL) {
    const origin = new URL(process.env.PUBLIC_VISITOR_STATS_URL, 'https://zhuddle.com').origin;
    assert.ok(policy.match(/connect-src ([^;]+)/)[1].includes(origin));
  }
});
