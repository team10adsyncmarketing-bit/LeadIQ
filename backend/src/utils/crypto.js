/**
 * Edge-Safe Web Crypto Utility
 * Compatible with Cloudflare Workers, Next.js Edge Runtime, and Node.js 18+
 */

// Helper to encode string to Uint8Array
function textEncode(str) {
  return new TextEncoder().encode(str);
}

// Helper to convert ArrayBuffer to Hex string
function bufferToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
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
 * Generate a cryptographically secure random token
 */
export function generateSecureToken(prefix = "lq_sec", byteLength = 24) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${bufferToHex(bytes.buffer)}`;
}

// Convert Hex string to Uint8Array
function hexToUint8Array(hexString) {
  if (!hexString || hexString.length % 2 !== 0) return new Uint8Array(0);
  const array = new Uint8Array(hexString.length / 2);
  for (let i = 0; i < hexString.length; i += 2) {
    array[i / 2] = parseInt(hexString.substring(i, i + 2), 16);
  }
  return array;
}

/**
 * AES-GCM Encryption for OAuth tokens at rest (Cloudflare Workers Web Crypto compatible)
 */
export async function encryptTokenAES(plainToken, secretKey = process.env.ENCRYPTION_KEY || "leadiq_super_secret_master_key_2026") {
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
 * AES-GCM Decryption for OAuth tokens at rest
 */
export async function decryptTokenAES(encryptedToken, secretKey = process.env.ENCRYPTION_KEY || "leadiq_super_secret_master_key_2026") {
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

