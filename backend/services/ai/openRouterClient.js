"use strict";

const https = require("https");
const http = require("http");
const { URL } = require("url");
const { getAIConfig } = require("../../config/ai");

// ── Proxy agents (optional) ──────────────────────────────
let HttpsProxyAgent, HttpProxyAgent;
try {
  ({ HttpsProxyAgent } = require("https-proxy-agent"));
  ({ HttpProxyAgent } = require("http-proxy-agent"));
} catch {
  // No proxy agents installed
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function stripThinkingTags(text) {
  if (!text || typeof text !== "string") return text;

  let cleaned = text;

  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "");
  cleaned = cleaned.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "");
  cleaned = cleaned.replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "");
  cleaned = cleaned.replace(/<analysis>[\s\S]*?<\/analysis>/gi, "");
  cleaned = cleaned.replace(/<reflection>[\s\S]*?<\/reflection>/gi, "");
  cleaned = cleaned.replace(
    /<chain_of_thought>[\s\S]*?<\/chain_of_thought>/gi,
    "",
  );
  cleaned = cleaned.replace(/<cot>[\s\S]*?<\/cot>/gi, "");
  cleaned = cleaned.replace(/<scratchpad>[\s\S]*?<\/scratchpad>/gi, "");

  // Remove markdown-style thinking
  cleaned = cleaned.replace(/```thinking[\s\S]*?```/gi, "");
  cleaned = cleaned.replace(/```reasoning[\s\S]*?```/gi, "");
  cleaned = cleaned.replace(/\*\*Thinking\*\*:[\s\S]*?\n\n/gi, "");
  cleaned = cleaned.replace(/\*\*Analysis\*\*:[\s\S]*?\n\n/gi, "");
  cleaned = cleaned.replace(/\*\*Reasoning\*\*:[\s\S]*?\n\n/gi, "");

  // Remove common thinking sentence starters
  const patterns = [
    /^(let me|let's think|i think|i should|i will first|i need to|looking at|actually,|maybe,|hmm,|well,|first, let|step \d+:|analysis:|reasoning:|thinking:|note:|considering|my thinking|chain of thought)/i,
    /^(بذار|فکر کنم|باید اول|اول باید|نگاه کنم|در واقع|شاید|خب،|گام \d+:|تحلیل:|استدلال:|تفکر:)/,
  ];

  cleaned = cleaned
    .split("\n")
    .filter((line) => !patterns.some((p) => p.test(line.trim())))
    .join("\n");

  cleaned = cleaned.replace(
    /^(I think|I should|Let me|Let's|Actually|Maybe|I will|I need to|Looking at|Considering|Based on my analysis|فکر کنم|بذار|در واقع|شاید|باید|نگاه کنم|بر اساس تحلیل)\b[^.!?\n]*[.!?]\s*/gim,
    "",
  );

  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");
  const result = cleaned.trim();
  return result.length > 5 ? result : text.trim();
}

// ════════════════════════════════════════════════════════
// Global Rate Limit Manager
// ════════════════════════════════════════════════════════
let _allModelsRateLimitedUntil = 0;
const _modelRateLimitMap = new Map();

function isModelRateLimited(modelId) {
  const until = _modelRateLimitMap.get(modelId);
  if (!until) return false;
  if (Date.now() > until) {
    _modelRateLimitMap.delete(modelId);
    return false;
  }
  return true;
}

function setModelRateLimit(modelId, seconds = 60) {
  const until = Date.now() + seconds * 1000;
  _modelRateLimitMap.set(modelId, until);
  console.warn(
    `[OpenRouter] 🚫 Model "${modelId}" rate limited for ${seconds}s`,
  );
}

function clearExpiredRateLimits() {
  const now = Date.now();
  for (const [modelId, until] of _modelRateLimitMap.entries()) {
    if (now > until) _modelRateLimitMap.delete(modelId);
  }
}

// ════════════════════════════════════════════════════════
// Proxy & Thinking detection
// ════════════════════════════════════════════════════════
function getProxyAgent(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === "https:";
    const proxyUrl = isHttps
      ? process.env.HTTPS_PROXY || process.env.HTTP_PROXY
      : process.env.HTTP_PROXY;
    if (!proxyUrl) return undefined;

    if (isHttps && HttpsProxyAgent) return new HttpsProxyAgent(proxyUrl);
    if (!isHttps && HttpProxyAgent) return new HttpProxyAgent(proxyUrl);
  } catch (err) {
    console.warn("[OpenRouter] Proxy error:", err.message);
  }
  return undefined;
}

const THINKING_MODEL_PATTERNS = [
  "nvidia/nemotron",
  "deepseek/deepseek-r1",
  "qwen/qwq",
  "thinking",
  "qwen3",
];

function isThinkingModel(modelId) {
  if (!modelId) return false;
  const lower = modelId.toLowerCase();
  return THINKING_MODEL_PATTERNS.some((p) => lower.includes(p));
}

// ════════════════════════════════════════════════════════
// Error & Content helpers
// ════════════════════════════════════════════════════════
function isRetryable(status) {
  return status >= 500 && status <= 599;
}

function shouldSkipModel(status, body) {
  if (status === 404 || status === 402) return true;
  if (status === 400 || status === 403) {
    const lower = (body || "").toLowerCase();
    return (
      lower.includes("unavailable") ||
      lower.includes("not found") ||
      lower.includes("free") ||
      lower.includes("discontinued") ||
      lower.includes("security") ||
      lower.includes("policy")
    );
  }
  return false;
}

function extractSuggestedModel(errorBody) {
  const match = errorBody.match(/use this slug instead:\s*([^\s"',\n]+)/i);
  return match ? match[1].trim() : null;
}

function extractContent(parsed) {
  const choice = parsed?.choices?.[0];
  if (!choice) return null;
  const msg = choice.message || choice.delta || {};
  return (
    msg.content?.trim() ||
    msg.reasoning_content?.trim() ||
    msg.reasoning?.trim() ||
    null
  );
}

// ════════════════════════════════════════════════════════
// JSON extraction (with thinking stripped)
// ════════════════════════════════════════════════════════
function extractJSONFromResponse(content, modelId) {
  const stripped = stripThinkingTags(content);
  try {
    return JSON.parse(stripped.trim());
  } catch (_) {}
  try {
    return JSON.parse(content.trim());
  } catch (_) {}

  // Try code fences
  const fence =
    stripped.match(/```json\s*([\s\S]*?)\s*```/i) ||
    stripped.match(/```\s*([\s\S]*?)\s*```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch (_) {}
  }

  const preview = content.slice(0, 150).replace(/\n/g, "\\n");
  throw new Error(`Could not extract valid JSON. Preview: "${preview}"`);
}

// ════════════════════════════════════════════════════════
// HTTP Request
// ════════════════════════════════════════════════════════
function rawRequest(url, options, timeoutMs) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const bodyBuf = options.body ? Buffer.from(options.body, "utf8") : null;

    const agent =
      options.agent !== undefined ? options.agent : getProxyAgent(url);

    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: options.method || "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...options.headers,
        ...(bodyBuf ? { "Content-Length": bodyBuf.length } : {}),
      },
      ...(agent ? { agent } : {}),
    };

    const req = lib.request(reqOptions, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () =>
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        }),
      );
      res.on("error", reject);
    });

    req.setTimeout(timeoutMs, () =>
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`)),
    );
    req.on("error", reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

// ════════════════════════════════════════════════════════
// Core request executor
// ════════════════════════════════════════════════════════
let _dynamicFreeModels = [];
let _dynamicCacheTime = 0;
const DYNAMIC_CACHE_TTL = 60 * 60 * 1000; // 1 hour

async function getDynamicFreeModels() {
  const cfg = getAIConfig();
  const now = Date.now();

  if (
    _dynamicFreeModels.length > 0 &&
    now - _dynamicCacheTime < DYNAMIC_CACHE_TTL
  ) {
    clearExpiredRateLimits();
    const available = _dynamicFreeModels.filter((m) => !isModelRateLimited(m));
    if (available.length > 0) return available;
    return [..._dynamicFreeModels];
  }

  try {
    console.log("[OpenRouter] 🔄 Fetching free models...");
    const response = await rawRequest(
      `${cfg.baseUrl}/models`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "HTTP-Referer": cfg.siteUrl,
          "X-Title": cfg.siteName,
        },
      },
      20000,
    );

    if (response.status === 200) {
      const parsed = JSON.parse(response.body);
      const freeModels = (parsed?.data || [])
        .filter((m) => {
          const prompt = parseFloat(m.pricing?.prompt || "1");
          const completion = parseFloat(m.pricing?.completion || "1");
          return prompt === 0 && completion === 0;
        })
        .map((m) => m.id)
        .filter((id) => id && id.endsWith(":free"));

      if (freeModels.length > 0) {
        _dynamicFreeModels = freeModels;
        _dynamicCacheTime = now;
        _modelRateLimitMap.clear();
        console.log(`[OpenRouter] ✅ Loaded ${freeModels.length} free models`);
        return [...freeModels];
      }
    }
  } catch (err) {
    console.warn("[OpenRouter] Could not fetch dynamic models:", err.message);
  }

  console.warn("[OpenRouter] Using fallback models");
  _dynamicFreeModels = [...cfg.fallbackModels];
  _dynamicCacheTime = now;
  return [..._dynamicFreeModels];
}

// ════════════════════════════════════════════════════════
// Core Request Executor
// ════════════════════════════════════════════════════════
async function executeRequest(messages, overrides = {}, extractMode = "json") {
  const cfg = getAIConfig();

  if (_allModelsRateLimitedUntil > Date.now()) {
    const wait = _allModelsRateLimitedUntil - Date.now();
    console.warn(
      `[OpenRouter] All models rate limited. Waiting ${Math.ceil(wait / 1000)}s...`,
    );
    await sleep(wait);
    _allModelsRateLimitedUntil = 0;
    _modelRateLimitMap.clear();
  }

  const requestedModel = overrides.model || cfg.model;
  const dynamicFree = await getDynamicFreeModels();
  // BUG FIX: trying every free model (often 20+) with retries made a single
  // request hang for many minutes. Cap the cascade; the first models are
  // enough in practice and rate-limited ones are skipped instantly.
  const MAX_MODELS_TO_TRY = Math.max(
    1,
    parseInt(process.env.AI_MAX_MODELS_TO_TRY || "10", 10)
  );
  const modelsToTry = [
    requestedModel,
    ...dynamicFree.filter((m) => m !== requestedModel),
  ].slice(0, MAX_MODELS_TO_TRY);

  const headers = {
    Authorization: `Bearer ${cfg.apiKey}`,
    "HTTP-Referer": cfg.siteUrl,
    "X-Title": cfg.siteName,
  };

  const endpoint = `${cfg.baseUrl}/chat/completions`;
  let lastError;
  const skipped = new Set();
  let rateLimitedCount = 0;

  for (const model of modelsToTry) {
    if (skipped.has(model)) continue;
    if (isModelRateLimited(model)) {
      skipped.add(model);
      rateLimitedCount++;
      continue;
    }

    console.log(`[OpenRouter] Trying model: ${model}`);

    const payload = JSON.stringify({
      model,
      messages,
      max_tokens: overrides.maxTokens || cfg.maxTokens,
      temperature:
        overrides.temperature !== undefined
          ? overrides.temperature
          : cfg.temperature,
      top_p: overrides.topP !== undefined ? overrides.topP : cfg.topP,
      stream: false,
    });

    for (let attempt = 1; attempt <= cfg.maxRetries; attempt++) {
      try {
        const response = await rawRequest(
          endpoint,
          {
            method: "POST",
            headers,
            body: payload,
          },
          cfg.timeout,
        );

        if (response.status === 403)
          throw new Error("OpenRouter blocked (403)");
        if (shouldSkipModel(response.status, response.body)) {
          skipped.add(model);
          lastError = new Error(`Model skipped (${response.status})`);
          break;
        }
        if (response.status === 429) {
          setModelRateLimit(model, 60);
          skipped.add(model);
          rateLimitedCount++;
          lastError = new Error("Rate limited");
          break;
        }
        if (isRetryable(response.status)) {
          await sleep(cfg.retryDelay * Math.pow(2, attempt - 1));
          continue;
        }
        if (response.status !== 200) {
          throw new Error(`HTTP ${response.status}: ${response.body}`);
        }

        const parsed = JSON.parse(response.body);
        const content = extractContent(parsed);

        if (!content) {
          lastError = new Error("Empty content");
          break;
        }

        _modelRateLimitMap.delete(model);

        if (extractMode === "text") {
          return stripThinkingTags(content); // ← CRITICAL FIX
        } else {
          const json = extractJSONFromResponse(content, model);
          return JSON.stringify(json);
        }
      } catch (err) {
        lastError = err;
        if (err.message.includes("403") || err.message.includes("blocked"))
          throw err;
        // BUG FIX: a JSON-extraction failure for this model will not be
        // fixed by retrying the same model — move to the next model.
        if (err.message.includes("Could not extract valid JSON")) break;
        if (attempt < cfg.maxRetries && !err.message.includes("skipped")) {
          await sleep(cfg.retryDelay * Math.pow(2, attempt - 1));
        }
      }
    }
  }

  if (rateLimitedCount >= modelsToTry.length - 1) {
    _allModelsRateLimitedUntil = Date.now() + 2 * 60 * 1000;
  }

  throw new Error(`No working model found. Last error: ${lastError?.message}`);
}

// ════════════════════════════════════════════════════════
// Public API
// ════════════════════════════════════════════════════════
async function chatCompletion(messages, overrides = {}) {
  return executeRequest(messages, overrides, "json");
}

async function chatCompletionText(messages, overrides = {}) {
  return executeRequest(messages, overrides, "text");
}

// Models cache (5 minutes)
let _modelsCache = null;
let _modelsCacheTime = 0;
const MODELS_CACHE_TTL = 5 * 60 * 1000;

async function getAvailableModels() {
  const cfg = getAIConfig();
  if (_modelsCache && Date.now() - _modelsCacheTime < MODELS_CACHE_TTL)
    return _modelsCache;

  try {
    const res = await rawRequest(
      `${cfg.baseUrl}/models`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "HTTP-Referer": cfg.siteUrl,
          "X-Title": cfg.siteName,
        },
      },
      30000,
    );

    if (res.status === 200) {
      const data = JSON.parse(res.body).data || [];
      _modelsCache = data;
      _modelsCacheTime = Date.now();
      return data;
    }
  } catch (e) {
    console.warn("[OpenRouter] Models fetch failed:", e.message);
  }

  if (_modelsCache) return _modelsCache;
  throw new Error("Failed to fetch models");
}

function clearModelsCache() {
  _modelsCache = null;
  _modelsCacheTime = 0;
  _dynamicFreeModels = [];
  _dynamicCacheTime = 0;
  _modelRateLimitMap.clear();
  _allModelsRateLimitedUntil = 0;
}

module.exports = {
  chatCompletion,
  chatCompletionText,
  getAvailableModels,
  clearModelsCache,
  stripThinkingTags,
};
