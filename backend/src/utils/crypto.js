/**
 * Edge-Safe Web Crypto Utility
 * Compatible with Cloudflare Workers, Next.js Edge Runtime, and Node.js 18+.
 * Provides AES-256-GCM token encryption, PBKDF2 password hashing, HS256 JWT sessions,
 * HMAC-SHA256 webhook signature verification, and PKCE helpers.
 */

function textEncode(str) {
  return new TextEncoder().encode(str);
}

function bufferToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToUint8Array(hexString) {
  if (!hexString || hexString.length % 2 !== 0) return new Uint8Array(0);
  const array = new Uint8Array(hexString.length / 2);
  for (let i = 0; i < hexString.length; i += 2) {
    array[i / 2] = parseInt(hexString.substring(i, i + 2), 16);
  }
  return array;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getEncryptionKeys() {
  const raw =
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.TOKEN_ENCRYPTION_KEY ||
    process.env.ENCRYPTION_KEY ||
    "leadiq_super_secret_master_key_2026";
  // Supports comma-separated rotation keys: "newKey,oldKey"
  return raw.split(",").map(k => k.trim()).filter(Boolean);
}

function getJwtSecret() {
  return (
    process.env.JWT_SECRET ||
    process.env.OAUTH_STATE_SECRET ||
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.TOKEN_ENCRYPTION_KEY ||
    "leadiq_jwt_signing_secret_2026"
  );
}

function getDefaultStateSecret() {
  return (
    process.env.OAUTH_STATE_SECRET ||
    process.env.JWT_SECRET ||
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.TOKEN_ENCRYPTION_KEY ||
    "leadiq_oauth_state_secret_2026"
  );
}

export async function sha256(message) {
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", textEncode(message));
  return bufferToHex(hashBuffer);
}

export async function hmacSha256(secret, message) {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await globalThis.crypto.subtle.sign("HMAC", key, textEncode(message));
  return bufferToHex(signatureBuffer);
}

async function hmacSha256Bytes(secret, message) {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, textEncode(message));
  return new Uint8Array(sig);
}

export function timingSafeEqualWeb(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export async function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true;
  if (!signatureHeader || typeof signatureHeader !== "string") return false;
  const expected = `sha256=${await hmacSha256(appSecret, rawBody || "")}`;
  return timingSafeEqualWeb(signatureHeader.trim(), expected);
}

export function generateSecureToken(prefix = "whsec", lengthBytes = 16) {
  const randomBytes = new Uint8Array(lengthBytes);
  globalThis.crypto.getRandomValues(randomBytes);
  return `${prefix}_${bufferToHex(randomBytes)}`;
}

// ============================================================================
// AES-256-GCM Token Encryption (versioned v1:iv:cipher, supports key rotation)
// ============================================================================
export async function encryptTokenAES(plainToken, secretKey = getEncryptionKeys()[0]) {
  if (!plainToken) return "";
  const keyDigest = await globalThis.crypto.subtle.digest("SHA-256", textEncode(secretKey));
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    "raw",
    keyDigest,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);

  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    cryptoKey,
    textEncode(plainToken)
  );

  return `v1:${bufferToHex(iv)}:${bufferToHex(ciphertext)}`;
}

export async function decryptTokenAES(encryptedToken, explicitKey = null) {
  if (!encryptedToken || typeof encryptedToken !== "string" || !encryptedToken.includes(":")) return "";
  const parts = encryptedToken.split(":");
  const ivHex = parts[0] === "v1" ? parts[1] : parts[0];
  const cipherHex = parts[0] === "v1" ? parts[2] : parts[1];
  if (!ivHex || !cipherHex) return "";

  const candidateKeys = explicitKey ? [explicitKey] : getEncryptionKeys();
  const iv = hexToUint8Array(ivHex);
  const cipher = hexToUint8Array(cipherHex);

  for (const keyCandidate of candidateKeys) {
    try {
      const keyDigest = await globalThis.crypto.subtle.digest("SHA-256", textEncode(keyCandidate));
      const cryptoKey = await globalThis.crypto.subtle.importKey(
        "raw",
        keyDigest,
        { name: "AES-GCM" },
        false,
        ["decrypt"]
      );
      const decrypted = await globalThis.crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        cryptoKey,
        cipher
      );
      return new TextDecoder().decode(decrypted);
    } catch {
      // Try next rotation key
    }
  }
  console.error("[crypto] Failed to decrypt token with configured key(s).");
  return "";
}

// ============================================================================
// Password Hashing (PBKDF2-SHA256, 100k iterations, random 16-byte salt)
// ============================================================================
export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    baseKey,
    256
  );
  return `pbkdf2$100000$${bufferToHex(salt)}$${bufferToHex(derived)}`;
}

export async function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.startsWith("pbkdf2$")) return false;
  const [, iterStr, saltHex, expectedHex] = storedHash.split("$");
  const iterations = parseInt(iterStr, 10);
  if (!iterations || !saltHex || !expectedHex) return false;
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: hexToUint8Array(saltHex), iterations, hash: "SHA-256" },
    baseKey,
    256
  );
  return timingSafeEqualWeb(bufferToHex(derived), expectedHex);
}

// ============================================================================
// Signed HS256 JWT Session Tokens (stateless, verified on Worker & Node)
// ============================================================================
export async function signSessionToken(claims, ttlSeconds = 86400, secret = getJwtSecret()) {
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = bytesToBase64Url(textEncode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = bytesToBase64Url(textEncode(JSON.stringify({
    ...claims,
    iat: now,
    exp: now + ttlSeconds
  })));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = bytesToBase64Url(await hmacSha256Bytes(secret, signingInput));
  return `${signingInput}.${sigB64}`;
}

export async function verifySessionToken(token, secret = getJwtSecret()) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;
  try {
    const expectedSigB64 = bytesToBase64Url(await hmacSha256Bytes(secret, `${headerB64}.${payloadB64}`));
    if (!timingSafeEqualWeb(sigB64, expectedSigB64)) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || now > payload.exp) return null;
    if (!payload.sub || !payload.org) return null;
    return payload;
  } catch {
    return null;
  }
}

// ============================================================================
// Signed OAuth CSRF State + PKCE (S256)
// ============================================================================
export async function signOAuthState(payload, ttlSeconds = 600, secret = getDefaultStateSecret()) {
  const nonceBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(nonceBytes);
  const envelope = {
    ...payload,
    nonce: bufferToHex(nonceBytes),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const bodyB64 = bytesToBase64Url(textEncode(JSON.stringify(envelope)));
  const sigHex = await hmacSha256(secret, bodyB64);
  return `${bodyB64}.${sigHex}`;
}

export async function verifyOAuthState(token, secret = getDefaultStateSecret()) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  try {
    const [bodyB64, sigHex] = token.split(".");
    if (!bodyB64 || !sigHex) return null;
    const expectedSig = await hmacSha256(secret, bodyB64);
    if (!timingSafeEqualWeb(sigHex, expectedSig)) return null;

    const jsonStr = new TextDecoder().decode(base64UrlToBytes(bodyB64));
    const parsed = JSON.parse(jsonStr);
    if (!parsed.exp || Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function generatePkcePair() {
  const verifierBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(verifierBytes);
  const codeVerifier = bytesToBase64Url(verifierBytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", textEncode(codeVerifier));
  const codeChallenge = bytesToBase64Url(new Uint8Array(digest));
  return { codeVerifier, codeChallenge };
}
