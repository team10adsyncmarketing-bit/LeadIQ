/**
 * E.164 Phone Normalization & Validation Utility
 * Formats phone numbers to international E.164 (+[country][number])
 */

const COUNTRY_DIAL_CODES = {
  US: "1",
  CA: "1",
  IN: "91",
  UK: "44",
  GB: "44",
  AU: "61",
  AE: "971",
  SG: "65",
  DE: "49",
  FR: "33"
};

/**
 * Normalizes phone numbers to E.164 format
 * @param {string} rawPhone 
 * @param {string} defaultCountry - default 'US' or 'IN'
 * @returns {string} E.164 formatted phone number or cleaned digits
 */
export function normalizePhoneE164(rawPhone, defaultCountry = process.env.DEFAULT_COUNTRY || "IN") {
  if (!rawPhone || typeof rawPhone !== "string") return "";

  // Trim whitespace
  const trimmed = rawPhone.trim();
  if (!trimmed) return "";

  // Check if starts with +
  const hasPlus = trimmed.startsWith("+");

  // Strip everything except digits
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (!digitsOnly) return "";

  if (hasPlus) {
    return `+${digitsOnly}`;
  }

  // Prefix based on default country
  const targetCountry = (defaultCountry || "IN").toUpperCase();
  const countryCode = COUNTRY_DIAL_CODES[targetCountry] || "91";

  // Indian standard cases:
  if (countryCode === "91" || targetCountry === "IN") {
    // 1. Domestic dialing with leading 0 (e.g. 09876543210 -> +919876543210)
    if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
      return `+91${digitsOnly.slice(1)}`;
    }
    // 2. Already starts with 91 (12 digits e.g. 919876543210)
    if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
      return `+${digitsOnly}`;
    }
    // 3. Standard 10-digit Indian mobile (starts with 6, 7, 8, or 9)
    if (digitsOnly.length === 10) {
      return `+91${digitsOnly}`;
    }
  }

  // Other country standard 10 digits
  if (digitsOnly.length === 10) {
    return `+${countryCode}${digitsOnly}`;
  }

  // If 11 digits starting with country code (e.g. 15551234567)
  if (digitsOnly.length === 11 && digitsOnly.startsWith(countryCode)) {
    return `+${digitsOnly}`;
  }

  // UK leading 0 (e.g. 07123456789 -> +447123456789)
  if (countryCode === "44" && digitsOnly.startsWith("0")) {
    return `+44${digitsOnly.slice(1)}`;
  }

  // Fallback: If 11-15 digits, assume country code is already included
  if (digitsOnly.length >= 11 && digitsOnly.length <= 15) {
    return `+${digitsOnly}`;
  }

  return `+${countryCode}${digitsOnly}`;
}

/**
 * Normalizes email address
 */
export function normalizeEmail(email) {
  if (!email || typeof email !== "string") return "";
  return email.trim().toLowerCase();
}
