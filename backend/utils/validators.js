'use strict';

// ─── Normalize ────────────────────────────────────────────

function normalizePhoneNumber(phone) {
  let cleaned = String(phone || '').trim().replace(/[^\d+]/g, '');

  if (cleaned.startsWith('+98')) {
    cleaned = '0' + cleaned.slice(3);
  } else if (cleaned.startsWith('98') && cleaned.length === 12) {
    cleaned = '0' + cleaned.slice(2);
  } else if (cleaned.length === 10 && cleaned.startsWith('9')) {
    cleaned = '0' + cleaned;
  }

  return cleaned;
}

function normalizeNationalCode(code) {
  return String(code || '')
    .replace(/\D/g, '')
    .padStart(10, '0');
}

// ─── Validate ─────────────────────────────────────────────

function validatePhoneNumber(phone) {
  const normalized = normalizePhoneNumber(phone);
  return /^09\d{9}$/.test(normalized);
}

function validateNationalCode(code) {
  const normalized = normalizeNationalCode(code);

  if (!/^\d{10}$/.test(normalized)) return false;
  if (/^(\d)\1{9}$/.test(normalized)) return false;

  let check = 0;
  for (let i = 0; i < 9; i++) {
    check += parseInt(normalized.charAt(i)) * (10 - i);
  }
  const remainder = check % 11;
  const digit     = parseInt(normalized.charAt(9));

  return (
    (remainder < 2  && digit === remainder)     ||
    (remainder >= 2 && digit === 11 - remainder)
  );
}

function validateNationalCodeLoose(code) {
  const normalized = normalizeNationalCode(code);
  if (!/^\d{10}$/.test(normalized)) return false;
  if (/^(\d)\1{9}$/.test(normalized)) return false;
  return true;
}

function validateFullName(name) {
  return (
    typeof name === 'string' &&
    name.trim().length >= 2  &&
    name.trim().length <= 100
  );
}

function validateUsername(username) {
  if (!username) return false;
  return /^[a-zA-Z0-9_]{3,20}$/.test(username);
}

function validatePassword(password) {
  return typeof password === 'string' && password.length >= 6;
}

/**
 * Escape special regex characters to prevent ReDoS attacks.
 */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build a safe case-insensitive regex from user input.
 */
function buildSafeRegex(str) {
  return new RegExp(escapeRegex(str.trim()), 'i');
}

module.exports = {
  normalizePhoneNumber,
  normalizeNationalCode,
  validatePhoneNumber,
  validateNationalCode,
  validateNationalCodeLoose,
  validateFullName,
  validateUsername,
  validatePassword,
  escapeRegex,
  buildSafeRegex,
};