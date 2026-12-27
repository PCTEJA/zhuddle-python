import { test, expect } from '@playwright/test';

const api = 'https://api.github.com/gists';
const token = 'github_pat_synthetic';
const gist = { id: 'abc123', public: false, html_url: 'https://gist.github.com/PCTEJA/abc123' };
const save = page => page.getByRole('button', { name: 'Save notebook to GitHub Gist', exact: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('zhuddle-active-chapter', 'functions'));
  await page.goto('/');
  await page.locator('.cm-content').waitFor();
});

async function openExport(page) {
  await page.getByRole('button', { name: 'Achievements', exact: true }).click();
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  const opened = page.context().waitForEvent('page');
  await save(page).click();
  const tab = await opened;
  await expect(tab.getByLabel('Fine-grained GitHub token')).toBeVisible();
  await expect(tab).toHaveURL(/\/github-export\/$/);
  expect(await tab.evaluate(() => window.opener === null)).toBe(true);
  await expect(tab.locator('script[src*="cloudflareinsights"]')).toHaveCount(0);
  return tab;
}

test('saves a secret portfolio snapshot without sending profile fields or storing credentials', async ({ page }) => {
  await page.getByRole('button', { name: 'Join the quest', exact: true }).click();
  await page.getByLabel('Full name').fill('Synthetic Learner');
  await page.getByLabel('UNT ID', { exact: true }).fill('SYNTHETIC-ID-123');
  await page.getByRole('button', { name: 'Let’s build something' }).click();
  const tab = await openExport(page);
  let request;
  await tab.route(api, route => {
    request = route.request();
    return route.fulfill({ status: 201, json: gist });
  });
  const input = tab.getByLabel('Fine-grained GitHub token');
  await input.fill(token);
  await save(tab).click();
  await expect(tab.getByRole('link', { name: 'Open your secret gist' })).toHaveAttribute('href', gist.html_url);
  await expect(input).toHaveValue('');
  expect(request.headers().authorization).toBe('Bearer ' + token);
  expect(request.postData()).not.toMatch(/Synthetic Learner|SYNTHETIC-ID-123|github_pat_synthetic/);
  const body = request.postDataJSON();
  expect(body.public).toBe(false);
  expect(Object.keys(body.files)).toEqual(['ZHUDDLE_Chapter_04_Functions_Portfolio.ipynb']);
  expect(Object.values(body.files)[0].content).toBe(await tab.locator('pre').textContent());
  for (const view of [page, tab]) {
    const stored = await view.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    expect(stored).not.toContain(token);
    expect(stored).not.toContain(gist.html_url);
  }
});

test('clears the field on pagehide, validation failure and GitHub refusal', async ({ page }) => {
  const tab = await openExport(page);
  let posts = 0;
  await tab.route(api, route => {
    posts++;
    return route.fulfill({ status: 401, json: {} });
  });
  const input = tab.getByLabel('Fine-grained GitHub token');
  await input.fill(token);
  await tab.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(input).toHaveValue('');
  await input.fill('ghp_classic');
  await save(tab).click();
  await expect(tab.getByRole('alert')).toContainText('classic token');
  await expect(input).toHaveValue('');
  expect(posts).toBe(0);
  await input.fill(token);
  await save(tab).click();
  await expect(tab.getByRole('alert')).toContainText('invalid, expired, or revoked');
  await expect(input).toHaveValue('');
  await expect(save(tab)).toBeEnabled();
  expect(posts).toBe(1);
});

test('a delayed response belongs only to the reviewed snapshot after course edits', async ({ page }) => {
  const tab = await openExport(page);
  const pending = Promise.withResolvers();
  await tab.route(api, route => pending.resolve(route));
  const input = tab.getByLabel('Fine-grained GitHub token');
  await input.fill(token);
  await save(tab).click();
  const route = await pending.promise;
  await expect(input).toHaveValue('');
  await expect(save(tab)).toBeDisabled();
  await page.getByRole('button', { name: 'Learn', exact: true }).click();
  await page.locator('.cm-content').press('End');
  await page.keyboard.insertText(' # changed after export');
  const updated = await openExport(page);
  await expect(updated.locator('pre')).toContainText('changed after export');
  await route.fulfill({ status: 201, json: gist });
  await expect(tab.locator('#gist')).toBeVisible();
  await expect(tab.locator('pre')).not.toContainText('changed after export');
  await expect(updated.locator('#gist')).toBeHidden();
  await expect(updated.locator('#gist')).not.toHaveAttribute('href', gist.html_url);
});

test('a direct visit cannot submit a token', async ({ page }) => {
  await page.goto('/github-export/');
  await expect(page.getByLabel('Fine-grained GitHub token')).toBeHidden();
  await expect(page.locator('#waiting')).toBeVisible();
});
