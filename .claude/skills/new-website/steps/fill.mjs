// Shared by the website checklist, the doc renderer and the tests. Plain JS (with .d.mts types) so Node and Vite can both import it.

const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
const EMAIL = /^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/

/**
 * Turn a site name into a valid Firebase project id (6-30 chars, lowercase letters/digits/hyphens, starts with a letter).
 * Spaces and punctuation are dropped, not turned into hyphens, so "Pied Piper" becomes piedpiper.web.app.
 */
export function toProjectId(name) {
  let id = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
  if (!/^[a-z]/.test(id)) id = id === '' ? 'mysite' : `site${id}`
  if (id.length < 6) id = `${id}site`
  return id.slice(0, 30)
}

export function isValidProjectId(id) {
  return typeof id === 'string' && PROJECT_ID.test(id)
}

/** Lower-cased and trimmed: Google's token email is lower-case and the rules compare exactly. */
export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase()
}

export function isValidEmail(email) {
  return EMAIL.test(normalizeEmail(email))
}

export function secretNameFor(projectId) {
  return `FIREBASE_SERVICE_ACCOUNT_${String(projectId).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
}

const REPO_NAME = /^[a-z0-9][a-z0-9-]{0,99}$/
const GITHUB_USER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/

export function isValidRepoName(name) {
  return typeof name === 'string' && REPO_NAME.test(name)
}

export function isValidGithubUser(name) {
  return typeof name === 'string' && GITHUB_USER.test(name)
}

/**
 * Everything the steps can mention, from the few things the user types. Values that are missing or invalid are
 * left OUT (never half-built into a link), so the steps simply ask the user to fill them in.
 */
export function deriveValues(input) {
  const values = {}
  if (input.siteName) values.siteName = String(input.siteName).trim()
  const typedId = input.projectId ? String(input.projectId).trim().toLowerCase() : ''
  const projectId = typedId !== '' ? typedId : values.siteName ? toProjectId(values.siteName) : ''
  if (isValidProjectId(projectId)) {
    values.projectId = projectId
    values.secretName = secretNameFor(projectId)
    values.liveUrl = `https://${projectId}.web.app`
    values.consoleUrl = `https://console.firebase.google.com/project/${projectId}`
    values.firestoreUrl = `${values.consoleUrl}/firestore`
    values.authUrl = `${values.consoleUrl}/authentication/providers`
    values.serviceAccountsUrl = `${values.consoleUrl}/settings/serviceaccounts/adminsdk`
    values.iamUrl = `https://console.cloud.google.com/iam-admin/iam?project=${projectId}`
  }
  if (input.ownerEmail && isValidEmail(input.ownerEmail)) values.ownerEmail = normalizeEmail(input.ownerEmail)
  // The repo can have any name (it need not match the project id), so it is only known when it was given. Never guessed.
  const typedRepo = input.repoName ? String(input.repoName).trim().toLowerCase() : ''
  if (isValidRepoName(typedRepo)) values.repoName = typedRepo
  if (input.githubUser && isValidGithubUser(String(input.githubUser).trim())) values.githubUser = String(input.githubUser).trim()
  // A link straight to the secret form only when both are known; otherwise the person's repo list.
  if (values.githubUser && values.repoName) {
    values.secretsUrl = `https://github.com/${values.githubUser}/${values.repoName}/settings/secrets/actions/new`
  } else if (values.siteName || values.projectId || values.githubUser || values.repoName) {
    values.secretsUrl = 'https://github.com/settings/repositories'
  }
  return values
}

const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g

/** Replace {{name}} with its value; unknown names are left as-is so missing input is visible. */
export function fill(text, values) {
  return String(text).replace(PLACEHOLDER, (whole, key) => (typeof values[key] === 'string' && values[key] !== '' ? values[key] : whole))
}

/** The {{names}} in `text` that have no value yet. */
export function missing(text, values) {
  const out = new Set()
  for (const m of String(text).matchAll(PLACEHOLDER)) {
    const key = m[1]
    if (!(typeof values[key] === 'string' && values[key] !== '')) out.add(key)
  }
  return [...out]
}

/** For printed docs: {{projectId}} becomes the catalogue's placeholder text, like <project-id>. */
export function docForm(text, catalog) {
  return String(text).replace(PLACEHOLDER, (whole, key) => catalog[key]?.placeholder ?? whole)
}

/** Index of the quote that closes the string starting at `from` (or the end of the text if it never closes). */
function endOfString(raw, from) {
  const quote = raw[from]
  for (let i = from + 1; i < raw.length; i++) {
    if (raw[i] === '\\') i++
    else if (raw[i] === quote) return i
  }
  return raw.length
}

/** A comment starts at the beginning of the text or after a space or new line, so `https://x` and `src/*.ts` are not comments. */
function startsComment(raw, i) {
  return i === 0 || /\s/.test(raw[i - 1])
}

/**
 * The first `{` outside any comment that `opens` accepts: `opens(raw, i)` returns the index of the brace when one opens
 * at `i`, else -1. Text in quotes is not skipped here, because prose before the settings can hold a stray apostrophe.
 * A `/*` that never closes is just text. Returns -1 when there is no such brace.
 */
function firstBraceOutsideComments(raw, opens) {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '/' && raw[i + 1] === '/' && startsComment(raw, i)) {
      const lineEnd = raw.indexOf('\n', i)
      if (lineEnd === -1) return -1
      i = lineEnd
    } else if (raw[i] === '/' && raw[i + 1] === '*' && startsComment(raw, i) && raw.includes('*/', i + 2)) {
      i = raw.indexOf('*/', i + 2) + 1
    } else {
      const found = opens(raw, i)
      if (found !== -1) return found
    }
  }
  return -1
}

/** The brace of `firebaseConfig = {` when one starts at `i`. */
function opensAnchor(raw, i) {
  const match = /^\bfirebaseConfig\s*=\s*\{/.exec(raw.slice(i))
  return match === null || (i > 0 && /\w/.test(raw[i - 1])) ? -1 : i + match[0].length - 1
}

/** Any `{`. */
function opensBrace(raw, i) {
  return raw[i] === '{' ? i : -1
}

/**
 * Finds the `{ ... }` block that holds the Firebase settings inside whatever was pasted, which may be the whole snippet
 * from the console: an `import { initializeApp } ...` line first, comments, then `const firebaseConfig = { ... };`, then
 * `const app = initializeApp(firebaseConfig);`. It starts at the `{` after `firebaseConfig =` (the first `{` when there
 * is no such word; either way, not one inside a comment) and ends at the `}` that matches it, skipping braces inside
 * strings and comments.
 * Returns the positions of the two braces and whether the `firebaseConfig =` start was used (`anchored`), or null when
 * there is no complete block. Never evaluates code.
 */
export function locateFirebaseConfig(text) {
  const raw = String(text)
  const anchorAt = firstBraceOutsideComments(raw, opensAnchor)
  const anchored = anchorAt !== -1
  const start = anchored ? anchorAt : firstBraceOutsideComments(raw, opensBrace)
  if (start === -1) return null
  let depth = 0
  for (let i = start; i < raw.length; i++) {
    const char = raw[i]
    if (char === '"' || char === "'" || char === '`') {
      i = endOfString(raw, i)
    } else if (char === '/' && raw[i + 1] === '/') {
      const lineEnd = raw.indexOf('\n', i)
      if (lineEnd === -1) return null
      i = lineEnd
    } else if (char === '/' && raw[i + 1] === '*') {
      const close = raw.indexOf('*/', i + 2)
      if (close === -1) return null
      i = close + 1
    } else if (char === '{') {
      depth++
    } else if (char === '}') {
      depth--
      if (depth === 0) return { start, end: i, anchored }
    }
  }
  return null
}

/**
 * Reads the Firebase web config from JSON, or from the JavaScript object the Firebase console shows
 * (bare keys, single quotes, trailing commas, a `const firebaseConfig =` prefix, and the import, comment and
 * `initializeApp` lines around it). Never evaluates code.
 * Throws if it can't be read as an object.
 */
export function parseFirebaseConfig(text) {
  const raw = String(text).trim()
  try {
    return asObject(JSON.parse(raw))
  } catch (error) {
    if (error instanceof NotAnObject) throw error
    // fall through to the JavaScript form
  }
  const found = locateFirebaseConfig(raw)
  if (found === null) throw new Error('no { ... } object found in the config file')
  const body = raw
    .slice(found.start, found.end + 1)
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
    .replace(/'([^'\\]*)'/g, '"$1"')
    .replace(/,(\s*[}\]])/g, '$1')
  return asObject(JSON.parse(body))
}

class NotAnObject extends Error {}

/** Valid JSON such as null, 5 or a list is not a config: only an object is. */
function asObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new NotAnObject('the config is not an object')
  }
  return value
}
