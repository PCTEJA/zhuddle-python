import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGistPayload, saveNotebookToGist } from '../src/lib/github-gist.js';
import { freshState, portfolioNotebook, portfolioFilename, submissionNotebook, notebookFilename } from '../src/lib/progress.js';
import { readFileSync } from 'node:fs';
const additions = JSON.parse(readFileSync(new URL('../src/data/chapters.json', import.meta.url), 'utf8'));
const functionsQuestions = JSON.parse(readFileSync(new URL('../src/data/questions.json', import.meta.url), 'utf8'));
const chapters = [...additions, { id: 'functions', number: '04', title: 'Functions', source: 'https://www.py4e.com/html3/04-functions', questions: functionsQuestions }];

const chapter = { number: '04', title: 'Functions' };
const filename = 'ZHUDDLE_Chapter_04_Functions_Portfolio.ipynb';
const notebook = portfolioNotebook(freshState(functionsQuestions), functionsQuestions);
const okResponse = (overrides = {}) => ({
  ok: true,
  status: 201,
  headers: { get: () => null },
  json: async () => ({ id: 'abc123', public: false, html_url: 'https://gist.github.com/PCTEJA/abc123', ...overrides }),
});
const errorResponse = (status, headers = {}) => ({
  ok: false,
  status,
  headers: { get: name => headers[name.toLowerCase()] ?? null },
  json: async () => ({}),
});
const save = (fetchImpl, extra = {}) => saveNotebookToGist({ token: 'github_pat_synthetic', filename, notebook, chapter, fetchImpl, ...extra });

test('builds a secret gist payload containing the notebook', () => {
  const payload = buildGistPayload({ filename, notebook, chapter });
  assert.equal(payload.public, false);
  assert.match(payload.description, /Chapter 04: Functions/);
  assert.equal(payload.files[filename].content, notebook);
});

test('posts the notebook to the GitHub gists API with the learner token', async () => {
  let request;
  const fetchImpl = async (url, options) => { request = { url, options }; return okResponse(); };
  const result = await saveNotebookToGist({ token: ' github_pat_synthetic ', filename, notebook, chapter, fetchImpl });
  assert.equal(request.url, 'https://api.github.com/gists');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer github_pat_synthetic');
  assert.equal(request.options.headers.Accept, 'application/vnd.github+json');
  assert.equal(request.options.headers['X-GitHub-Api-Version'], '2026-03-10');
  assert.equal(request.options.credentials, 'omit');
  assert.ok(!request.options.body.includes('github_pat_synthetic'));
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.referrerPolicy, 'no-referrer');
  assert.equal(JSON.parse(request.options.body).files[filename].content, notebook);
  assert.deepEqual(result, { id: 'abc123', url: 'https://gist.github.com/PCTEJA/abc123' });
});

test('rejects a missing token before calling GitHub', async () => {
  await assert.rejects(
    saveNotebookToGist({ token: ' ', filename, notebook, chapter, fetchImpl: async () => { throw new Error('must not be called'); } }),
    /Gists permission/,
  );
});

test('rejects malformed notebook data before calling GitHub', async () => {
  await assert.rejects(
    save(async () => { throw new Error('must not be called'); }, { notebook: '' }),
    /could not be prepared/,
  );
  await assert.rejects(
    save(async () => { throw new Error('must not be called'); }, { chapter: {} }),
    /chapter details/,
  );
});

test('explains each GitHub failure distinctly', async () => {
  await assert.rejects(save(async () => errorResponse(401)), /invalid, expired, or revoked/);
  await assert.rejects(save(async () => errorResponse(403)), /Gists, Read and write/);
  await assert.rejects(save(async () => errorResponse(404)), /gists are available/);
  await assert.rejects(save(async () => errorResponse(422)), /rejected the notebook/);
  await assert.rejects(save(async () => errorResponse(503)), /may have created the gist/);
});

test('explains rate limits with a waiting period', async () => {
  await assert.rejects(
    save(async () => errorResponse(429, { 'retry-after': '120' })),
    /rate limit reached\. Wait about 2 minute/,
  );
  await assert.rejects(
    save(async () => errorResponse(403, { 'x-ratelimit-remaining': '0' })),
    /rate limit reached/,
  );
});

test('treats network failure and timeout as uncertain results', async () => {
  await assert.rejects(save(async () => { throw new TypeError('offline'); }), /Check your GitHub gists/);
  const hanging = (url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  await assert.rejects(save(hanging, { timeoutMs: 10 }), /timed out.*uncertain/);
});

test('rejects unverifiable success responses', async () => {
  await assert.rejects(save(async () => okResponse({ public: true })), /could not be verified/);
  await assert.rejects(save(async () => okResponse({ html_url: 'https://example.com/abc123' })), /could not be verified/);
  await assert.rejects(save(async () => okResponse({ html_url: 'https://gist.github.com/other' })), /could not be verified/);
  await assert.rejects(
    save(async () => ({ ...okResponse(), json: async () => { throw new Error('bad json'); } })),
    /could not be verified/,
  );
  await assert.rejects(
    save(async () => ({ ...okResponse(), status: 200 })),
    /may have created the gist/,
  );
  await assert.rejects(
    save(async () => okResponse({ html_url: 'https://gist.github.com:444/a/b/abc123?test=1' })),
    /could not be verified/,
  );
});

test('portfolio notebook excludes identity, scores, and reflection in every chapter', () => {
  for (const item of chapters) {
    const state = freshState(item.questions);
    state.student = { name: 'Synthetic Learner', untId: 'SYNTHETIC-ID-123' };
    state.reflection = 'private reflection text';
    for (const q of item.questions) {
      state.results[q.id] = { source: q.kind === 'code' ? state.code[q.id] : state.choices[q.id],
        earned: q.points, possible: q.points, error: 'synthetic grading error',
        checks: [{ earned: q.points, label: 'synthetic check label' }], stdout: 'synthetic stdout' };
    }
    const exported = portfolioNotebook(state, item.questions, item);
    assert.match(portfolioFilename(item), /_Portfolio\.ipynb$/);
    assert.match(notebookFilename(item), /_Submission\.ipynb$/);
    buildGistPayload({ filename: portfolioFilename(item), notebook: exported, chapter: item });
    assert.ok(!exported.includes('Synthetic Learner'), item.id);
    assert.ok(!exported.includes('SYNTHETIC-ID-123'), item.id);
    assert.ok(!exported.includes('private reflection text'), item.id);
    assert.ok(!exported.includes('synthetic grading error'), item.id);
    assert.ok(!exported.includes('synthetic check label'), item.id);
    assert.ok(!exported.includes('synthetic stdout'), item.id);
    const parsed = JSON.parse(exported);
    assert.deepEqual(Object.keys(parsed.metadata.zhuddle).sort(), ['chapterId', 'chapterNumber'], item.id);
    assert.ok(parsed.cells.every(cell => cell.cell_type !== 'code' || cell.outputs.length === 0), item.id);
    assert.equal(JSON.parse(exported).nbformat, 4, item.id);
  }
});

test('recognizes secondary rate limits', async () => {
  await assert.rejects(
    save(async () => errorResponse(403, { 'retry-after': '120', 'x-ratelimit-remaining': '40' })),
    /rate limit reached\. Wait about 2 minute/,
  );
  const secondary = { ...errorResponse(403), json: async () => ({ message: 'You have exceeded a secondary rate limit' }) };
  await assert.rejects(save(async () => secondary), /rate limit reached\. Wait at least a minute/);
});

test('timeout covers a stalled response body', async () => {
  const stalled = (url, options) => Promise.resolve({
    ...okResponse(),
    json: () => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }),
  });
  await assert.rejects(save(stalled, { timeoutMs: 10 }), /timed out.*uncertain/);
});

test('rejects malformed notebooks and classic tokens before calling GitHub', async () => {
  const never = async () => { throw new Error('must not be called'); };
  await assert.rejects(save(never, { notebook: 'not json' }), /could not be prepared/);
  await assert.rejects(save(never, { notebook: '{"nbformat":3,"metadata":{},"cells":[]}' }), /could not be prepared/);
  await assert.rejects(save(never, { filename: '  ' }), /no notebook/);
  await assert.rejects(save(never, { token: 'ghp_classictoken' }), /classic token/);
});

test('rejects invalid portfolio structures, local submissions and embedded tokens without posting', async () => {
  let calls = 0;
  const post = async () => { calls++; return okResponse(); };
  for (const mutate of [
    book => { book.metadata = []; },
    book => { book.metadata.profile = 'private'; },
    book => { book.metadata.kernelspec = {}; },
    book => { book.reflection = 'private'; },
    book => { book.cells = []; },
    book => { book.cells[0].id = ''; },
    book => { book.cells.push(book.cells[0]); },
    book => { book.cells[0].source = null; },
    book => { book.cells[0].metadata = []; },
    book => { book.metadata.zhuddle.student = {}; },
    book => { book.cells.find(cell => cell.cell_type === 'code').outputs = ['private']; },
    book => { book.cells[0].source = 'github_pat_synthetic'; },
  ]) {
    const book = JSON.parse(notebook);
    mutate(book);
    await assert.rejects(save(post, { notebook: JSON.stringify(book) }), /could not be prepared|Remove your token/);
  }
  const local = submissionNotebook(freshState(functionsQuestions), functionsQuestions);
  await assert.rejects(save(post, { notebook: local }), /could not be prepared/);
  await assert.rejects(save(post, { filename: '../private_Portfolio.ipynb' }), /no notebook/);
  await assert.rejects(save(post, { token: 'unknown' }), /fine-grained/);
  assert.equal(calls, 0);
});

test('only accepts canonical, matching secret gist links', async () => {
  const origin = 'https://gist.github.com';
  const result = await save(async () => okResponse({ html_url: origin + '/abc123' }));
  assert.equal(result.url, origin + '/abc123');
  for (const html_url of [
    'http://gist.github.com/abc123', 'https://user@gist.github.com/abc123',
    origin + ':443/abc123', origin + '/a/../abc123', origin + '/a/b/abc123',
    origin + '/abc123?', origin + '/abc123#', origin + '/other/def456', [origin + '/abc123'],
  ]) {
    await assert.rejects(save(async () => okResponse({ html_url })), /could not be verified/);
  }
});

test('a stalled secondary-limit response times out and unexpected failures never echo credentials', async () => {
  await assert.rejects(save(async (_, { signal }) => ({
    ...errorResponse(403),
    json: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  }), { timeoutMs: 10 }), /timed out.*Check your GitHub gists/);
  await assert.rejects(save(async () => { throw new Error('github_pat_synthetic'); }),
    error => !error.message.includes('github_pat_synthetic') && error.message.includes('Check your GitHub gists'));
  await assert.rejects(save(async () => errorResponse(408)), /Check your GitHub gists/);
});
