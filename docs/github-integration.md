# GitHub integration

ZHUDDLE is an independent learning project. GitHub does not sponsor or endorse it.
For help, email [pcteja2000@gmail.com](mailto:pcteja2000@gmail.com).
Keep tokens, student IDs and secret gist links out of support messages and issues.

## Save notebook to GitHub Gist

1. From Achievements, choose **Save notebook to GitHub Gist**. Keep the course
   open until the snapshot appears in a separate tab at `/github-export/`.
   Check the site address before entering a token. This requires HTTPS or
   localhost, new tabs and BroadcastChannel support.
2. Expand **Review the notebook before sharing**. The preview shows the exact
   notebook JSON, including the chapter title, source, attribution, prompts,
   setup code, sample files, starter or edited code and quiz choices.
   The app omits profile fields, scores, check results, output, grading feedback
   and reflection. Remove any secrets or personal details you typed yourself.
   To include edits, close this tab and open a fresh snapshot from Achievements.
3. Create a short-lived [fine-grained personal access token](https://github.com/settings/tokens?type=beta)
   with only **Account permissions → Gists → Read and write**. No repository
   access is needed. The app checks the token prefix and rejects classic tokens.
   It cannot verify the exact permissions or expiration from the token text.
4. Submit the form once. The browser sends a bearer token and a single
   `_Portfolio.ipynb` file directly to
   [GitHub’s create-gist endpoint](https://docs.github.com/en/rest/gists/gists#create-a-gist)
   with `POST https://api.github.com/gists` and `public: false`.
   The app verifies a 201 response, secret visibility and a matching gist URL
   before displaying the link. Revoke the token in GitHub settings afterward.
5. Close the export tab when finished, especially on shared devices. Each save
   creates a new gist. If the connection drops, the save times out, the tab
   closes during a save or the result is unclear, check
   [your gists](https://gist.github.com/mine) before trying again.
   The app never retries the POST automatically.

**Secret means unlisted.** Anyone with the link can read the gist and its
revision history. GitHub associates it with your account. Delete it on GitHub
to take it down. Copies others have made may remain.

Lessons and local downloads work without GitHub credentials. The local
`_Submission.ipynb` download includes personal and grading information.
Automatic code help is enabled by default and sends failed code, errors and
check details to the assistant endpoint. Guide questions include the chapter
and up to six earlier messages independently of that toggle. The endpoint
forwards requests to Groq when configured. See [assistant privacy](ai-assistant.md).

## Isolation and deployment

[Achievements](../src/components/App.jsx) builds a [portfolio](../src/lib/progress.js)
in memory and opens the [export page](../src/pages/github-export.astro) with
`noopener,noreferrer`. A random, single-use channel name travels in a URL
fragment and is removed on load. The channel carries a readiness message and
one snapshot, then closes. It expires after 30 seconds if unused. The token
and gist link never travel over that channel. The export tab owns the result,
so a late response cannot label edited course work as saved.

The export page loads a local module with the [GitHub client](../src/lib/github-gist.js).
It has no analytics, visitor counter, assistant, React island or Python worker.
The password field clears synchronously on submit and on pagehide. The app
does not log or persist the token, send it to its server or follow redirects.
The browser holds the token during the request. Browser extensions, password
managers and developer tools are outside the app’s control.

Production builds use Astro CSP hashes for hydration. The course permits
runtime styles for CodeMirror, the same-origin assistant and Python worker,
and configured analytics and visitor services. Pyodide loads inside its
worker under the worker response policy. The export page restricts connections
to the gist endpoint and blocks workers and form navigation. Hosting headers
also deny framing and restrict export scripts to the same origin. Preserve
these headers on other hosts and exclude the export route from script injection.
The development server is for testing with synthetic credentials only.

These tabs share an origin. The deployment, local scripts, build dependencies
and any same-origin service worker must be trusted. Analytics on the course
page has access to that page’s content and could alter its UI or the snapshot
if compromised. A separate tab prevents direct access through the opener,
but cannot authenticate a compromised site. Review the snapshot and address
before submitting. Use a trusted deployment and browser.

## Verification

Run `pnpm test:github`, then `pnpm build` and
`node scripts/check-github-build.mjs`. Repeat the build and policy checks with
the optional traffic variables set to test those integrations. Run
`pnpm exec playwright test tests/github-gist.spec.js` for the browser flow.
The tests use synthetic credentials and mock GitHub responses.
