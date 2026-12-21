"use strict";

const { getSecret } = require("../utils/dockerSecrets");

let _config = null;

const FREE_FALLBACK_MODELS = [
  "google/gemma-3-12b-it:free",
  "google/gemma-3-27b-it:free",
  "deepseek/deepseek-chat-v3-0324:free",
  "qwen/qwen3-14b:free",
  "qwen/qwen3-8b:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
  "mistralai/mistral-small-3.1-24b-instruct:free",
];

function getAIConfig() {
  if (_config) return _config;

  const apiKey = getSecret("OPENROUTER_API_KEY");
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not configured");
  }

  _config = {
    apiKey,
    baseUrl: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    model: process.env.OPENROUTER_MODEL || FREE_FALLBACK_MODELS[0],
    fallbackModels: FREE_FALLBACK_MODELS,
    timeout: parseInt(process.env.AI_TIMEOUT || "120000", 10),
  maxTokens: parseInt(process.env.AI_MAX_TOKENS || "8192", 10),
    temperature: parseFloat(process.env.AI_TEMPERATURE || "0.3"),
    topP: parseFloat(process.env.AI_TOP_P || "0.9"),
    maxRetries: parseInt(process.env.AI_MAX_RETRIES || "2", 10),
    retryDelay: parseInt(process.env.AI_RETRY_DELAY || "1000", 10),
    siteUrl: process.env.SITE_URL || "http://localhost:3000",
    siteName: process.env.SITE_NAME || "Online Exam Platform",
  };

  return _config;
}

function resetAIConfig() {
  _config = null;
}

module.exports = { getAIConfig, resetAIConfig, FREE_FALLBACK_MODELS };
