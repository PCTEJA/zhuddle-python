export const GITHUB_GISTS_API = 'https://api.github.com/gists';

const UNCERTAIN = 'GitHub may have created the gist, but the result could not be verified. Check your GitHub gists before saving again.';

function hasKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function isPortfolio(book) {
  if (!hasKeys(book, ['nbformat', 'nbformat_minor', 'metadata', 'cells'])
      || book.nbformat !== 4 || book.nbformat_minor !== 5
      || !Array.isArray(book.cells) || !book.cells.length
      || !hasKeys(book.metadata, ['kernelspec', 'language_info', 'zhuddle'])) return false;
  const { kernelspec, language_info, zhuddle } = book.metadata;
  if (!hasKeys(kernelspec, ['display_name', 'language', 'name'])
      || kernelspec.display_name !== 'Python 3' || kernelspec.language !== 'python' || kernelspec.name !== 'python3'
      || !hasKeys(language_info, ['name']) || language_info.name !== 'python'
      || !hasKeys(zhuddle, ['chapterId', 'chapterNumber'])
      || typeof zhuddle.chapterId !== 'string' || !zhuddle.chapterId.trim()) return false;
  const ids = new Set();
  return book.cells.every(cell => {
    if (!hasKeys(cell?.metadata, [])
        || typeof cell.source !== 'string' || typeof cell.id !== 'string'
        || !/^[\w-]{1,64}$/.test(cell.id) || ids.has(cell.id)) return false;
    ids.add(cell.id);
    if (cell.cell_type === 'markdown') return Object.keys(cell).length === 4;
    return cell.cell_type === 'code' && Object.keys(cell).length === 6
      && cell.execution_count === null && Array.isArray(cell.outputs) && !cell.outputs.length;
  });
}

export function buildGistPayload({ filename, notebook, chapter }) {
  if (typeof filename !== 'string' || !/^[\w -]+_Portfolio\.ipynb$/.test(filename)) {
    throw new Error('There is no notebook to save yet.');
  }
  if (typeof chapter?.number !== 'string' || !chapter.number.trim()
      || typeof chapter.title !== 'string' || !chapter.title.trim()) {
    throw new Error('The chapter details are missing. Reload and retry.');
  }
  let parsed;
  try {
    parsed = JSON.parse(notebook);
  } catch {
    throw new Error('The notebook could not be prepared. Download it instead.');
  }
  if (typeof notebook !== 'string' || !isPortfolio(parsed) || parsed.metadata.zhuddle.chapterNumber !== chapter.number) {
    throw new Error('The notebook could not be prepared. Download it instead.');
  }
  return {
    description: `ZHUDDLE Chapter ${chapter.number}: ${chapter.title} notebook`,
    public: false,
    files: { [filename]: { content: notebook } },
  };
}

function retryWait(response) {
  const retryAfter = Number(response.headers?.get?.('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return ` Wait about ${Math.ceil(retryAfter / 60)} minute(s) and retry.`;
  }
  const reset = Number(response.headers?.get?.('x-ratelimit-reset'));
  if (response.headers?.get?.('x-ratelimit-remaining') === '0'
      && Number.isFinite(reset) && reset > 0) {
    const minutes = Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000));
    return ` Wait about ${minutes} minute(s) and retry.`;
  }
  return ' Wait at least a minute and retry.';
}

class GistRejection extends Error {}

async function failureMessage(response) {
  if (response.status === 401) return 'GitHub rejected that token. It may be invalid, expired, or revoked.';
  if (response.status === 429) return `GitHub rate limit reached.${retryWait(response)}`;
  if (response.status === 403) {
    if (response.headers?.get?.('x-ratelimit-remaining') === '0' || response.headers?.get?.('retry-after')) {
      return `GitHub rate limit reached.${retryWait(response)}`;
    }
    let message = '';
    try {
      message = String((await response.json())?.message || '');
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
    }
    if (/rate limit/i.test(message)) return `GitHub rate limit reached.${retryWait(response)}`;
    return 'GitHub refused the request. Check the token has Account permissions, Gists, Read and write, and that your account can create gists.';
  }
  if (response.status === 404) {
    return 'GitHub could not complete the request. Check the token permission and that gists are available on your account.';
  }
  if (response.status === 422) {
    return 'GitHub rejected the notebook contents. Download the notebook instead, or retry later.';
  }
  return UNCERTAIN;
}

function verifiedGist(gist) {
  if (gist?.public !== false || typeof gist.id !== 'string' || !/^[a-f0-9]+$/.test(gist.id)
      || typeof gist.html_url !== 'string') throw new Error(UNCERTAIN);
  const path = /^https:\/\/gist\.github\.com\/(?:[a-zA-Z0-9-]+\/)?([a-f0-9]+)$/.exec(gist.html_url);
  if (path?.[1] !== gist.id) throw new Error(UNCERTAIN);
  return { id: gist.id, url: gist.html_url };
}

export async function saveNotebookToGist({ token, filename, notebook, chapter, fetchImpl = fetch, timeoutMs = 20000 }) {
  const accessToken = String(token || '').trim();
  if (!accessToken) {
    throw new Error('Paste a GitHub token with the Gists permission first.');
  }
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(accessToken)) {
    throw new Error('Unsupported or classic token. Create a fine-grained token with only Account permissions, Gists, Read and write.');
  }
  const body = JSON.stringify(buildGistPayload({ filename, notebook, chapter }));
  if (body.includes(accessToken)) throw new Error('Remove your token from the notebook before saving.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(GITHUB_GISTS_API, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2026-03-10',
      },
      body,
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    if (response.status !== 201) throw new GistRejection(await failureMessage(response));
    return verifiedGist(await response.json());
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError') {
      throw new Error('Saving to GitHub timed out, so the result is uncertain. Check your GitHub gists before saving again.');
    }
    if (error instanceof GistRejection) throw error;
    throw new Error(UNCERTAIN);
  } finally {
    clearTimeout(timer);
  }
}
