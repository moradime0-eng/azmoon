'use strict';

const fs   = require('fs');
const path = require('path');

const SECRETS_DIR = process.env.DOCKER_SECRETS_DIR || '/run/secrets';

// ─── Cache ────────────────────────────────────────────────
const _cache = new Map();

/**
 * Resolve a configuration value:
 * 1. <NAME>_FILE env var
 * 2. Docker Secret file at <SECRETS_DIR>/<name>
 * 3. <NAME> env var
 * 4. defaultValue
 */
function getSecret(name, defaultValue) {
  if (_cache.has(name)) return _cache.get(name);

  // 1. Explicit *_FILE env var
  const filePath = process.env[`${name}_FILE`];
  if (filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const val = fs.readFileSync(filePath, 'utf8').trim();
        _cache.set(name, val);
        return val;
      }
      console.warn(`Warning: ${name}_FILE points to "${filePath}" but file does not exist`);
    } catch (err) {
      console.warn(`Warning: Could not read ${name}_FILE ("${filePath}"): ${err.message}`);
    }
  }

  // 2. Docker Secrets directory
  const secretFile = path.join(SECRETS_DIR, name);
  try {
    if (fs.existsSync(secretFile)) {
      const val = fs.readFileSync(secretFile, 'utf8').trim();
      _cache.set(name, val);
      return val;
    }
  } catch (err) {
    console.warn(`Warning: Could not read Docker secret "${name}": ${err.message}`);
  }

  // 3. Environment variable
  if (process.env[name] !== undefined) {
    _cache.set(name, process.env[name]);
    return process.env[name];
  }

  // 4. Default
  return defaultValue;
}

module.exports = { getSecret };