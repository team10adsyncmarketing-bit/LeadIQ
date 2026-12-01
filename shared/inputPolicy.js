/**
 * Shared Strict Allow-List Input Policy (Frontend React + Backend Cloudflare Worker)
 * Principle: ALLOW-LIST ONLY. Disallowed inputs are REJECTED (never silently stripped).
 */

export const FORBIDDEN_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200D\uFEFF\u2060\u202A-\u202E\u2066-\u2069]/u;
export const EMOJI_REGEX = /[\p{Extended_Pictographic}\u{FE0F}]/u;

// Person Name: Unicode letters (\p{L} + combining vowel marks \p{M} for Indian scripts), spaces, underscore. 2-60 chars, >= 2 letters.
export const PERSON_NAME_REGEX = /^[\p{L}\p{M} _]{2,60}$/u;
export const LETTER_COUNT_REGEX = /[\p{L}]/gu;

// Label / Title / Company / Team / Source / Campaign / Tag / City: Unicode letters/marks, digits, spaces, underscore. 1-80 chars.
export const LABEL_REGEX = /^[\p{L}\p{M}0-9 _]{1,80}$/u;

// Search / Filter text: same charset as label, max 60 chars.
export const SEARCH_REGEX = /^[\p{L}\p{M}0-9 _]{0,60}$/u;

// Notes / Messages / Descriptions / Call Notes: letters, digits, spaces, underscore, period, comma only. Max 1000 chars.
export const NOTE_REGEX = /^[\p{L}\p{M}0-9 _.,]{1,1000}$/u;

// Email: strict charset (a-zA-Z0-9._-) and single @, no plus-addressing, no quotes, no spaces, max 254.
export const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

// Phone: digits only, optional single leading +, 10-15 digits total. No spaces/dashes/brackets.
export const STRICT_PHONE_REGEX = /^\+?\d{10,15}$/;

// Positive decimal / integer number string
export const NUMBER_STRING_REGEX = /^\d+(?:\.\d{1,4})?$/;

// API Tokens / Provider Secrets pasted by admins
export const API_TOKEN_REGEX = /^[A-Za-z0-9._-]{8,512}$/;

// IDs (route/query IDs)
export const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{2,80}$/;

// Dates & Times
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const ISO_TIME_REGEX = /^\d{2}:\d{2}(?::\d{2})?$/;

export const POLICY_RULES = {
  name: {
    label: "Person Name",
    maxLength: 60,
    minLength: 2,
    hint: "Only letters, spaces, and underscores (2-60 chars, at least 2 letters; no digits, punctuation, or emoji).",
    charRegex: /^[\p{L}\p{M} _]+$/u
  },
  label: {
    label: "Label / Title",
    maxLength: 80,
    minLength: 1,
    hint: "Only letters, numbers, spaces, and underscores (1-80 chars).",
    charRegex: /^[\p{L}\p{M}0-9 _]+$/u
  },
  search: {
    label: "Search",
    maxLength: 60,
    minLength: 0,
    hint: "Only letters, numbers, spaces, and underscores (max 60 chars).",
    charRegex: /^[\p{L}\p{M}0-9 _]*$/u
  },
  note: {
    label: "Notes / Messages",
    maxLength: 1000,
    minLength: 1,
    hint: "Only letters, numbers, spaces, underscores, periods (.), and commas (,) (max 1000 chars).",
    charRegex: /^[\p{L}\p{M}0-9 _.,]+$/u
  },
  email: {
    label: "Email",
    maxLength: 254,
    minLength: 3,
    hint: "Valid email using letters, numbers, dots, underscores, hyphens, and one @ (no plus-addressing).",
    charRegex: /^[a-zA-Z0-9._@-]+$/
  },
  phone: {
    label: "Phone",
    maxLength: 16,
    minLength: 10,
    hint: "Digits only (10-15 digits) with an optional leading +. No spaces, dashes, or brackets.",
    charRegex: /^[+\d]+$/
  },
  number: {
    label: "Number",
    maxLength: 20,
    minLength: 1,
    hint: "Positive digits with at most one decimal point.",
    charRegex: /^[\d.]+$/
  },
  url: {
    label: "HTTPS URL",
    maxLength: 300,
    minLength: 8,
    hint: "Valid https:// URL (max 300 chars; localhost, private IPs, and credentials blocked).",
    charRegex: /^[^\s\u0000-\u001F]+$/
  },
  token: {
    label: "API Token",
    maxLength: 512,
    minLength: 8,
    hint: "Only letters, numbers, dashes (-), underscores (_), and dots (.).",
    charRegex: /^[A-Za-z0-9._-]+$/
  },
  date: {
    label: "Date",
    maxLength: 10,
    minLength: 10,
    hint: "Valid YYYY-MM-DD date.",
    charRegex: /^[\d-]+$/
  },
  time: {
    label: "Time",
    maxLength: 8,
    minLength: 5,
    hint: "Valid HH:MM time.",
    charRegex: /^[\d:]+$/
  },
  password: {
    label: "Password",
    maxLength: 64,
    minLength: 8,
    hint: "8-64 chars with uppercase, lowercase, digit, and special character; no leading/trailing spaces.",
    charRegex: null
  }
};

export function checkForbiddenChars(raw) {
  if (typeof raw !== "string") return "Expected text value";
  if (raw.includes("\0")) return "Null bytes are not permitted";
  if (FORBIDDEN_CHARS_REGEX.test(raw)) return "Control, zero-width, or bidi override characters are not permitted";
  if (EMOJI_REGEX.test(raw)) return "Emoji characters are not permitted";
  return null;
}

export function normalizeStrictText(raw, { allowNewlineAsSpace = false } = {}) {
  let str = String(raw ?? "");
  if (allowNewlineAsSpace) {
    str = str.replace(/\r?\n/g, " ");
  }
  const forbidden = checkForbiddenChars(str);
  if (forbidden) {
    return { ok: false, error: forbidden, value: "" };
  }
  const nfkc = str.normalize("NFKC").trim().replace(/ {2,}/g, " ");
  // Re-check after NFKC so lookalike/fullwidth transformations can't smuggle forbidden glyphs
  if (FORBIDDEN_CHARS_REGEX.test(nfkc) || EMOJI_REGEX.test(nfkc)) {
    return { ok: false, error: "Disallowed Unicode characters detected after normalization", value: "" };
  }
  return { ok: true, value: nfkc };
}

export function isPrivateOrInternalHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (host === "::1" || host === "0:0:0:0:0:0:0:1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function validateStrictUrl(raw) {
  const norm = normalizeStrictText(raw);
  if (!norm.ok) return norm;
  if (norm.value.length > 300) {
    return { ok: false, error: "URL must be 300 characters or fewer", rule: "url" };
  }
  let parsed;
  try {
    parsed = new URL(norm.value);
  } catch {
    return { ok: false, error: "Invalid URL format", rule: "url" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "URL must use https://", rule: "url" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in URL are not permitted", rule: "url" };
  }
  if (isPrivateOrInternalHost(parsed.hostname)) {
    return { ok: false, error: "Internal, localhost, or private IP URLs are not permitted", rule: "url" };
  }
  return { ok: true, value: parsed.toString() };
}

export function validateFieldByType(type, rawValue, { required = true, max = 1_000_000_000 } = {}) {
  const raw = rawValue === undefined || rawValue === null ? "" : String(rawValue);
  if (!raw.trim()) {
    if (!required) return { ok: true, value: "" };
    return { ok: false, error: `${POLICY_RULES[type]?.label || "Field"} is required`, rule: type };
  }

  if (type === "password") {
    if (raw.includes("\0") || /[\u0000-\u001F\u007F-\u009F]/.test(raw)) {
      return { ok: false, error: "Control characters are not permitted in password", rule: "password" };
    }
    if (raw !== raw.trim()) {
      return { ok: false, error: "Password must not have leading or trailing spaces", rule: "password" };
    }
    if (raw.length < 8 || raw.length > 64) {
      return { ok: false, error: "Password must be 8 to 64 characters", rule: "password" };
    }
    return { ok: true, value: raw };
  }

  if (type === "url") {
    return validateStrictUrl(raw);
  }

  const norm = normalizeStrictText(raw, { allowNewlineAsSpace: type === "note" });
  if (!norm.ok) {
    return { ok: false, error: norm.error, rule: type };
  }
  const val = norm.value;

  if (type === "name") {
    if (!PERSON_NAME_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.name.hint, rule: "name" };
    }
    const letters = val.match(LETTER_COUNT_REGEX) || [];
    if (letters.length < 2) {
      return { ok: false, error: "Name must contain at least 2 letters", rule: "name" };
    }
    return { ok: true, value: val };
  }

  if (type === "label") {
    if (!LABEL_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.label.hint, rule: "label" };
    }
    return { ok: true, value: val };
  }

  if (type === "search") {
    if (!SEARCH_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.search.hint, rule: "search" };
    }
    return { ok: true, value: val };
  }

  if (type === "note") {
    if (!NOTE_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.note.hint, rule: "note" };
    }
    return { ok: true, value: val };
  }

  if (type === "email") {
    const lower = val.toLowerCase();
    if (lower.length > 254 || !STRICT_EMAIL_REGEX.test(lower)) {
      return { ok: false, error: POLICY_RULES.email.hint, rule: "email" };
    }
    return { ok: true, value: lower };
  }

  if (type === "phone") {
    if (!STRICT_PHONE_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.phone.hint, rule: "phone" };
    }
    return { ok: true, value: val };
  }

  if (type === "number") {
    if (!NUMBER_STRING_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.number.hint, rule: "number" };
    }
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > max) {
      return { ok: false, error: `Number must be between 0 and ${max}`, rule: "number" };
    }
    return { ok: true, value: num };
  }

  if (type === "token") {
    if (!API_TOKEN_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.token.hint, rule: "token" };
    }
    return { ok: true, value: val };
  }

  if (type === "date") {
    if (!ISO_DATE_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.date.hint, rule: "date" };
    }
    return { ok: true, value: val };
  }

  if (type === "time") {
    if (!ISO_TIME_REGEX.test(val)) {
      return { ok: false, error: POLICY_RULES.time.hint, rule: "time" };
    }
    return { ok: true, value: val };
  }

  return { ok: true, value: val };
}

/**
 * Checks whether a single character / pasted delta contains only characters permitted for `type`.
 */
export function isDeltaAllowed(type, delta) {
  if (!delta) return true;
  if (type === "password") {
    return !delta.includes("\0") && !/[\u0000-\u001F\u007F-\u009F]/.test(delta);
  }
  if (FORBIDDEN_CHARS_REGEX.test(delta) || EMOJI_REGEX.test(delta)) {
    return false;
  }
  const rule = POLICY_RULES[type];
  if (!rule || !rule.charRegex) return true;
  const candidate = type === "note" ? delta.replace(/\r?\n/g, " ") : delta;
  return rule.charRegex.test(candidate);
}
