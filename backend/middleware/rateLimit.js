"use strict";

const { getSecret } = require("../utils/dockerSecrets");

// ─── Config helpers ───────────────────────────────────────
function num(name, fallback) {
  const v = getSecret(name);
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const GLOBAL_WINDOW  = num("RATE_GLOBAL_WINDOW",   60_000);
const GLOBAL_MAX     = num("RATE_GLOBAL_MAX",       2000);  
const AUTH_WINDOW    = num("RATE_AUTH_WINDOW",      60_000);
const AUTH_MAX       = num("RATE_AUTH_MAX",         100);   
const SESSION_WINDOW = num("RATE_SESSION_WINDOW",   60_000);
const SESSION_MAX    = num("RATE_SESSION_MAX",       300);  

// ─── In-memory fallback store ─────────────────────────────
const buckets = new Map();

const CLEANUP_INTERVAL = num("RATE_CLEANUP_INTERVAL", 60_000);
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of buckets.entries()) {
    if (now > rec.resetAt) buckets.delete(key);
  }
}, CLEANUP_INTERVAL);
if (cleanupTimer.unref) cleanupTimer.unref();

// ─── Redis client (fully optional) ───────────────────────
let redisClient  = null;
let useRedis     = false;

function buildRedisClient() {
  const redisUrl = getSecret("REDIS_URL") || process.env.REDIS_URL;

  if (!redisUrl) {
    console.log(
      "ℹ️  Rate limiter: using in-memory store (set REDIS_URL to enable Redis)"
    );
    return null;
  }

  let Redis;
  try {
    Redis = require("ioredis");
  } catch (err) {
    console.warn("⚠️  ioredis not installed — using in-memory rate limiter");
    return null;
  }

  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 0,
    enableOfflineQueue:   false,
    connectTimeout:       3_000,
    lazyConnect:          true,
    retryStrategy(times) {
      if (times >= 3) {
        useRedis = false;
        return null;
      }
      return Math.min(times * 500, 2000);
    },
    reconnectOnError() {
      return false;
    },
  });

  client.on("connect", () => {
    useRedis = true;
    console.log("✅ Redis connected — rate limiter using Redis");
  });

  client.on("error", (err) => {
    if (useRedis) {
      console.warn(
        "⚠️  Redis error — falling back to in-memory:",
        err.message
      );
    }
    useRedis = false;
  });

  client.on("close", () => { useRedis = false; });
  client.on("end",   () => { useRedis = false; });

  client.connect().catch(() => { useRedis = false; });

  return client;
}

redisClient = buildRedisClient();


function getIp(req) {
  return req.ip || req.connection?.remoteAddress || "unknown";
}

/**
 * Build a composite key that includes user identity when available.
 * This prevents shared-IP users from blocking each other.
 *
 * Priority:
 *   1. Authenticated user ID (best — unique per user)
 *   2. Request body identifiers (nationalCode, phoneNumber)
 *   3. IP address (fallback only)
 *
 * @param {string} prefix - bucket prefix (e.g. "auth", "sess")
 * @param {object} req    - Express request
 * @returns {string} rate limit key
 */
function buildUserAwareKey(prefix, req) {
  // 1) Authenticated user (JWT decoded)
  if (req.user?.id) {
    return `${prefix}:user:${req.user.id}`;
  }

  // 2) Registry user (from registryAuthMiddleware)
  if (req.registryUser?.id) {
    return `${prefix}:user:${req.registryUser.id}`;
  }

  // 3) Body identifiers (login/register requests)
  const body = req.body || {};

  // nationalCode is unique per user in Iran
  if (body.nationalCode) {
    return `${prefix}:nc:${String(body.nationalCode).replace(/\D/g, "")}`;
  }

  // phoneNumber is also unique
  if (body.phoneNumber) {
    return `${prefix}:ph:${String(body.phoneNumber).replace(/\D/g, "")}`;
  }

  // username for admin login
  if (body.username) {
    return `${prefix}:un:${String(body.username).toLowerCase()}`;
  }

  // 4) Fallback: IP + User-Agent (slightly better than IP alone)
  const ua  = req.get("User-Agent") || "";
  const uaHash = simpleHash(ua);
  return `${prefix}:ip:${getIp(req)}:${uaHash}`;
}


function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const chr = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + chr;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

// ─── Redis rate check ─────────────────────────────────────
async function redisRateCheck(key, windowMs, max) {
  try {
    const now      = Date.now();
    const redisKey = `rl:${key}`;

    const luaScript = `
      local current = redis.call('INCR', KEYS[1])
      if current == 1 then
        redis.call('PEXPIRE', KEYS[1], ARGV[1])
      end
      local pttl = redis.call('PTTL', KEYS[1])
      return {current, pttl}
    `;

    const [count, pttl] = await redisClient.eval(
      luaScript, 1, redisKey, windowMs
    );

    return {
      allowed:    count <= max,
      count,
      resetAt:    now + (pttl > 0 ? pttl : windowMs),
      retryAfter: pttl > 0 ? Math.ceil(pttl / 1000) : Math.ceil(windowMs / 1000),
    };
  } catch (err) {
    useRedis = false;
    return memoryRateCheck(key, windowMs, max);
  }
}

// ─── In-memory rate check ────────────────────────────────
function memoryRateCheck(key, windowMs, max) {
  const now = Date.now();
  let rec   = buckets.get(key);

  if (!rec || now > rec.resetAt) {
    rec = { count: 1, resetAt: now + windowMs };
    buckets.set(key, rec);
    return {
      allowed:    true,
      count:      1,
      resetAt:    rec.resetAt,
      retryAfter: Math.ceil(windowMs / 1000),
    };
  }

  rec.count++;
  return {
    allowed:    rec.count <= max,
    count:      rec.count,
    resetAt:    rec.resetAt,
    retryAfter: Math.max(1, Math.ceil((rec.resetAt - now) / 1000)),
  };
}

// ─── Core factory ────────────────────────────────────────
function createRateLimiter({
  windowMs,
  max,
  keyGenerator,
  skip,
  message,
  statusCode = 429,
}) {
  return async (req, res, next) => {
    try {
      if (skip && skip(req)) return next();

      const key = keyGenerator ? keyGenerator(req) : getIp(req);
      if (!key) return next();

      let result;

      if (useRedis && redisClient && redisClient.status === "ready") {
        result = await redisRateCheck(key, windowMs, max);
      } else {
        result = memoryRateCheck(key, windowMs, max);
      }

      if (!result.allowed) {
        res.set("Retry-After",           String(result.retryAfter));
        res.set("X-RateLimit-Limit",     String(max));
        res.set("X-RateLimit-Remaining", "0");
        res.set("X-RateLimit-Reset",     String(Math.ceil(result.resetAt / 1000)));

        return res.status(statusCode).json({
          success:    false,
          message:    message || "درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کنید.",
          retryAfter: result.retryAfter,
        });
      }

      res.set("X-RateLimit-Limit",     String(max));
      res.set("X-RateLimit-Remaining", String(Math.max(0, max - result.count)));
      res.set("X-RateLimit-Reset",     String(Math.ceil(result.resetAt / 1000)));

      return next();
    } catch (err) {
      return next();
    }
  };
}

// ═══════════════════════════════════════════════════════════
// Pre-built limiters
// ═══════════════════════════════════════════════════════════

/**
 * GLOBAL rate limit:
 *   - IP-based (acceptable for global)
 *   - 2000 req/min per IP
 *   - Skips OPTIONS and exam-session endpoints
 */
const globalRateLimit = createRateLimiter({
  windowMs:     GLOBAL_WINDOW,
  max:          GLOBAL_MAX,
  keyGenerator: getIp,
  skip: (req) =>
    req.method === "OPTIONS" ||
    req.path.startsWith("/api/exam-sessions"),
  message: "ترافیک بیش از حد مجاز است. لطفاً کمی صبر کنید.",
});


const authRateLimit = createRateLimiter({
  windowMs:     AUTH_WINDOW,
  max:          AUTH_MAX,
  keyGenerator: (req) => buildUserAwareKey("auth", req),
  message:
    "تلاش‌های ورود بیش از حد مجاز است. لطفاً کمی صبر کنید و دوباره تلاش کنید.",
});


const sessionRateLimit = createRateLimiter({
  windowMs: SESSION_WINDOW,
  max:      SESSION_MAX,
  keyGenerator: (req) => {
    if (req.user?.id) return `sess:user:${req.user.id}`;

    const token = req.body?.sessionToken;
    if (token) return `sess:token:${token}`;

    const body = req.body || {};
    if (body.nationalCode) {
      return `sess:nc:${String(body.nationalCode).replace(/\D/g, "")}`;
    }
    if (body.phoneNumber) {
      return `sess:ph:${String(body.phoneNumber).replace(/\D/g, "")}`;
    }

    return `sess:ip:${getIp(req)}:${simpleHash(req.get("User-Agent") || "")}`;
  },
  message: "ذخیره پیشرفت بیش از حد مجاز است. لطفاً کمی صبر کنید.",
});


const examStartRateLimit = createRateLimiter({
  windowMs:  60_000,
  max:       10,
  keyGenerator: (req) => {
    if (req.user?.id) return `examstart:user:${req.user.id}`;
    return `examstart:ip:${getIp(req)}:${simpleHash(req.get("User-Agent") || "")}`;
  },
  message: "تعداد درخواست‌های شروع آزمون بیش از حد مجاز است.",
});

// ─── Graceful shutdown ────────────────────────────────────
async function closeRateLimiter() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch (err) {
      // ignore
    }
  }
}

module.exports = {
  createRateLimiter,
  globalRateLimit,
  authRateLimit,
  sessionRateLimit,
  examStartRateLimit,
  closeRateLimiter,
  buildUserAwareKey,
  getIp,
};