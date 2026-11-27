/**
 * Edge-Safe Web Crypto Utility
 * Compatible with Cloudflare Workers, Next.js Edge Runtime, and Node.js 18+
 */

function textEncode(str) {
  return new TextEncoder().encode(str);
}

function bufferToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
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

function getDefaultMasterKey() {
  return (
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.TOKEN_ENCRYPTION_KEY ||
    process.env.ENCRYPTION_KEY ||
    "leadiq_super_secret_master_key_2026"
  );
}

function getDefaultStateSecret() {
  return (
    process.env.OAUTH_STATE_SECRET ||
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.TOKEN_ENCRYPTION_KEY ||
    "leadiq_oauth_state_secret_2026"
  );
}

/**
 * SHA-256 Hash using standard Web Crypto API
 */
export async function sha256(message) {
  const data = textEncode(message);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", data);
  return bufferToHex(hashBuffer);
}

/**
 * HMAC-SHA256 calculation using Web Crypto API
 */
export async function hmacSha256(secret, message) {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    textEncode(message)
  );
  return bufferToHex(signatureBuffer);
}

/**
 * Constant-time string equality check to prevent timing attacks
 */
export function timingSafeEqualWeb(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Verify Meta / WhatsApp X-Hub-Signature-256 header using Web Crypto HMAC-SHA256
 */
export async function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true; // Developer sandbox when secret is not configured
  if (!signatureHeader || typeof signatureHeader !== "string") return false;
  const expected = `sha256=${await hmacSha256(appSecret, rawBody || "")}`;
  return timingSafeEqualWeb(signatureHeader.trim(), expected);
}

/**
 * Generate a cryptographically secure random token
 */
export function generateSecureToken(prefix = "whsec", lengthBytes = 16) {
  const randomBytes = new Uint8Array(lengthBytes);
  globalThis.crypto.getRandomValues(randomBytes);
  return `${prefix}_${bufferToHex(randomBytes)}`;
}

function hexToUint8Array(hexString) {
  if (!hexString || hexString.length % 2 !== 0) return new Uint8Array(0);
  const array = new Uint8Array(hexString.length / 2);
  for (let i = 0; i < hexString.length; i += 2) {
    array[i / 2] = parseInt(hexString.substring(i, i + 2), 16);
  }
  return array;
}

/**
 * AES-GCM Encryption for OAuth/Integration tokens at rest (Cloudflare Workers Web Crypto compatible)
 */
export async function encryptTokenAES(plainToken, secretKey = getDefaultMasterKey()) {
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

  return `${bufferToHex(iv)}:${bufferToHex(ciphertext)}`;
}

/**
 * AES-GCM Decryption for OAuth/Integration tokens at rest
 */
export async function decryptTokenAES(encryptedToken, secretKey = getDefaultMasterKey()) {
  if (!encryptedToken || !encryptedToken.includes(":")) return "";
  try {
    const [ivHex, cipherHex] = encryptedToken.split(":");
    const keyDigest = await globalThis.crypto.subtle.digest("SHA-256", textEncode(secretKey));
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      keyDigest,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );

    const iv = hexToUint8Array(ivHex);
    const cipher = hexToUint8Array(cipherHex);

    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      cipher
    );

    return new TextDecoder().decode(decrypted);
  } catch (err) {
    console.error("[crypto] Failed to decrypt token:", err.message);
    return "";
  }
}

/**
 * Sign a short-lived CSRF-safe OAuth state token (stateless, Workers-safe).
 */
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

/**
 * Verify and decode a signed OAuth state token. Returns null if invalid or expired.
 */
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
