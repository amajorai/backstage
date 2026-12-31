/**
 * Takes out what a problem report or a log must never carry: keys of AI
 * providers and other services, tokens, passwords, email addresses and the
 * paths of a person's files (which hold their user name and file names).
 *
 * The same file is in apps/web/src/lib and apps/desktop/src/lib: the desktop
 * app redacts before anything is written or sent, and the site redacts again
 * what it receives. A test in the desktop app keeps the two copies equal.
 */

const GONE = "[redacted]";

/** The key shapes of the services the app talks to, and of common others. */
const KEYS = new RegExp(
  [
    "sk-[\\w-]{8,}", // OpenAI, Anthropic, OpenRouter, DeepSeek
    "AIza[\\w-]{10,}", // Google
    "AQ\\.[\\w-]{20,}", // Google, new form
    "(?:ya29\\.|1\\/\\/0)[\\w.-]{10,}", // Google OAuth access and refresh
    "GOCSPX-[\\w-]{8,}", // Google OAuth client secret
    "(?:gsk|hf|r8|fw|csk|tgp|nvapi|xai|pplx|glpat|xaat|xapt)[-_][\\w-]{20,}",
    "(?:sk|pk|rk|whsec|ghp|gho|ghu|ghs|ghr|github_pat|phc|phx)_[\\w-]{12,}",
    "xox[a-z]-[\\w-]{8,}", // Slack
    "polar_[a-z]+_[\\w-]{8,}",
    "(?:AKIA|ASIA)[A-Z0-9]{12,}", // AWS
    "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9a-f]{20,}", // fal
  ]
    .map((shape) => `\\b${shape}`)
    .join("|"),
  "g"
);
const JWT = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g;
const SCHEME = /\b(Bearer|Basic|Key|Token)\s+[\w.~+/=:-]{16,}/gi;
const URL_LOGIN = /:\/\/[^\s/@:"']{0,200}:[^\s/@"']{1,200}@/g;
const URL_VALUE =
  /([?&#][\w-]{0,40}(?:key|code|state|sig|signature|auth|session|credential)=)[^&\s"'#]+/gi;

const SECRET_NAME =
  "(?:password|passwd|passphrase|pwd|token|secret|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?[\\w-]{0,20}";
const SEPARATOR = "\\\\{0,4}[\"']?\\s{0,3}[:=]\\s{0,3}";
const QUOTED_SECRET = new RegExp(
  `(${SECRET_NAME}${SEPARATOR})(\\\\{0,4}["'])[^"'\\r\\n]*`,
  "gi"
);
const PLAIN_SECRET = new RegExp(
  `(${SECRET_NAME}${SEPARATOR})(?!\\[redacted)[^\\s"'\\\\&,;}\\])]+`,
  "gi"
);
const HEADER = new RegExp(
  `\\b((?:set-)?cookie|authorization)(${SEPARATOR}\\\\{0,4}["']?)[^"'\\\\\\r\\n]+`,
  "gi"
);
const EMAIL = /[\w.%+-]{1,64}(?:@|%40)[A-Za-z0-9.-]{1,200}\.[A-Za-z]{2,24}/g;
const LONG_WORD = /[\w-]{40,}/g;

const HEX_ONLY = /^[0-9a-f]+$/i;
const LOWER = /[a-z]/;
const UPPER = /[A-Z]/;
const DIGIT = /\d/;

/** A long word no person wrote: mixed letters and digits, or all hex. */
function redactLongWord(word: string): string {
  const random =
    HEX_ONLY.test(word) ||
    (LOWER.test(word) && UPPER.test(word) && DIGIT.test(word));
  return random ? GONE : word;
}

/** Keys, tokens, passwords and email addresses out of `text`. */
export function redactSecrets(text: string): string {
  return text
    .replace(URL_LOGIN, `://${GONE}@`)
    .replace(HEADER, `$1$2${GONE}`)
    .replace(JWT, GONE)
    .replace(KEYS, GONE)
    .replace(SCHEME, `$1 ${GONE}`)
    .replace(URL_VALUE, `$1${GONE}`)
    .replace(QUOTED_SECRET, `$1$2${GONE}`)
    .replace(PLAIN_SECRET, `$1${GONE}`)
    .replace(EMAIL, "[email]")
    .replace(LONG_WORD, redactLongWord);
}

// What a path goes on with: folders (names may hold spaces), then a file
// name up to its extension, or else everything up to a character no file
// name has. Too much taken out is fine here; a user name left in is not.
const NAME = '[^\\\\/:*?"<>|\\r\\n]';
const REST = `(?:${NAME}+[\\\\/]+)*(?:${NAME}*\\.[A-Za-z][A-Za-z0-9]{1,7}\\b|${NAME}*)`;
const BEFORE = "(^|[^A-Za-z0-9])";

/** `C:\...`, also with the backslashes of JSON. */
const WINDOWS_PATH = new RegExp(`${BEFORE}[A-Za-z]:[\\\\/]+${REST}`, "gm");
/** `\\server\share\...` */
const NETWORK_PATH = new RegExp(
  `${BEFORE}\\\\{2,4}[\\w.$-]+[\\\\]+${REST}`,
  "gm"
);
/** A person's folders, other disks and temporary files on macOS and Linux. */
const UNIX_PATH = new RegExp(
  `(^|[^\\w.:/-])/(?:Users|home|root|Volumes|mnt|media|run/media|tmp|var/folders|private/(?:var|tmp))/${REST}`,
  "gm"
);
/** Addresses that carry a path: file:, and the app's own asset addresses. */
const PATH_ADDRESS =
  /(?:file:\/\/|https?:\/\/(?:asset|bscap)\.localhost\/|(?:asset|bscap):\/\/(?:localhost\/)?)[^\s"'<>)]+/gi;
const ENCODED_PATH = /\b[A-Za-z]%3A(?:%5C|%2F)[^\s"'<>)&]*/gi;

const EXTENSION = /\.([A-Za-z0-9]{1,8})$/;

/** "[path]", with the kind of file when the path names one. */
function pathMark(path: string): string {
  const extension = EXTENSION.exec(path)?.[1];
  return extension ? `[path].${extension}` : "[path]";
}

const markAfter = (match: string, before: string): string =>
  before + pathMark(match.slice(before.length));

/** The paths of a person's files and folders out of `text`. */
export function redactPaths(text: string): string {
  return text
    .replace(PATH_ADDRESS, pathMark)
    .replace(ENCODED_PATH, pathMark)
    .replace(WINDOWS_PATH, markAfter)
    .replace(NETWORK_PATH, markAfter)
    .replace(UNIX_PATH, markAfter);
}

/**
 * A place in the app's own scripts, as its stacks name them on Windows
 * (`http://tauri.localhost/...`) and elsewhere (`tauri://localhost/...`). It
 * says nothing about a person, but a script's long name can look like a key.
 */
const OWN_PLACE =
  /((?:tauri:\/\/|https?:\/\/tauri\.)localhost\/[\w./-]{1,200}\.js:\d{1,9}(?::\d{1,9})?)/;

/**
 * Everything private out of `text`: secrets, addresses and paths. The places
 * in the app's own scripts stay, for the site to find the source line.
 */
export function redactPrivate(text: string): string {
  return text
    .split(OWN_PLACE)
    .map((part, index) =>
      index % 2 === 1 ? part : redactPaths(redactSecrets(part))
    )
    .join("");
}
