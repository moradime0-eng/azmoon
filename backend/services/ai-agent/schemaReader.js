"use strict";

const mongoose = require("mongoose");

// ─── Cache ────────────────────────────────────────────────
let _schemaCache = null;

function clearCache() {
  _schemaCache = null;
}

function describePath(path) {
  if (!path) return { type: "unknown" };

  const desc = {};

  // ── Determine base type ──────────────────────────────
  if (path.instance) {
    desc.type = path.instance.toLowerCase();
  } else if (path.options?.type) {
    desc.type = String(path.options.type).toLowerCase();
  } else {
    desc.type = "mixed";
  }

  // ── Enums ────────────────────────────────────────────
  if (path.options?.enum) {
    const rawEnum = path.options.enum;
    if (Array.isArray(rawEnum)) {
      desc.enum = rawEnum.filter(
        (v) => v !== null && v !== undefined && typeof v !== "object",
      );
    } else if (typeof rawEnum === "object" && rawEnum !== null) {
      desc.enum = Object.values(rawEnum).filter(
        (v) => typeof v === "string" || typeof v === "number",
      );
    } else {
      desc.enum = [String(rawEnum)];
    }
  }

  // ── Required ─────────────────────────────────────────
  desc.required = !!path.options?.required;

  // ── Default ──────────────────────────────────────────
  if (path.options?.default !== undefined) {
    desc.default = path.options.default;
  }

  // ── Min / Max ────────────────────────────────────────
  if (path.options?.min !== undefined) desc.min = path.options.min;
  if (path.options?.max !== undefined) desc.max = path.options.max;

  // ── Trim ─────────────────────────────────────────────
  if (path.options?.trim !== undefined) desc.trim = path.options.trim;

  // ── Unique ───────────────────────────────────────────
  if (path.options?.unique) desc.unique = true;

  // ── Sparse ───────────────────────────────────────────
  if (path.options?.sparse) desc.sparse = true;

  // ── Ref / Relationship ───────────────────────────────
  if (path.options?.ref) {
    desc.ref = path.options.ref;
    desc.relationship = "reference";
  }

  // ── Nested schema ────────────────────────────────────
  if (path.schema) {
    desc.nested = true;
    desc.fields = describeSchema(path.schema);
  }

  // ── Array of subdocs ─────────────────────────────────
  if (path.$isMongooseArray && path.schema?.paths) {
    desc.isArray = true;
    desc.elementType = describeSchema(path.schema);
  }

  // ── Map type ─────────────────────────────────────────
  if (path.$isMongooseMap) {
    desc.isMap = true;
  }

  return desc;
}

function describeSchema(schema) {
  if (!schema || !schema.paths) return {};

  const fields = {};

  for (const [pathName, pathObj] of Object.entries(schema.paths)) {
    if (pathName === "__v" || pathName === "_id") continue;
    if (!pathObj) continue;
    fields[pathName] = describePath(pathObj);
  }

  return fields;
}

function describeVirtuals(schema) {
  if (!schema || !schema.virtuals) return {};

  const virtuals = {};
  for (const [name, virt] of Object.entries(schema.virtuals)) {
    virtuals[name] = {
      type: "virtual",
      options: virt.options || {},
    };
  }
  return virtuals;
}

function describeModel(modelName) {
  try {
    const model = mongoose.model(modelName);
    if (!model) return null;

    return {
      modelName,
      collectionName: model.collection?.name || modelName.toLowerCase(),
      fields: describeSchema(model.schema),
      virtuals: describeVirtuals(model.schema),
      indexes: model.schema._indexes || [],
    };
  } catch {
    return null;
  }
}

function readAllSchemas() {
  if (_schemaCache) return _schemaCache;

  const modelNames = mongoose.modelNames();
  const models = {};

  for (const name of modelNames) {
    const desc = describeModel(name);
    if (desc) {
      models[name] = desc;
    }
  }

  _schemaCache = {
    models,
    modelCount: Object.keys(models).length,
    generatedAt: new Date().toISOString(),
  };

  return _schemaCache;
}

function generateSchemaSummary() {
  const schemas = readAllSchemas();
  const lines = [];

  lines.push("═══ PROJECT SCHEMA ═══");
  lines.push("");

  for (const [name, model] of Object.entries(schemas.models)) {
    lines.push(`── ${name} (collection: ${model.collectionName}) ──`);

    for (const [field, desc] of Object.entries(model.fields)) {
      const parts = [`  ${field}: ${desc.type}`];

      if (desc.required) parts.push("REQUIRED");

      // ✅ enum همیشه آرایه است - safe join
      if (desc.enum && Array.isArray(desc.enum) && desc.enum.length > 0) {
        parts.push(`enum[${desc.enum.join(", ")}]`);
      }

      if (desc.default !== undefined) {
        try {
          parts.push(`default=${JSON.stringify(desc.default)}`);
        } catch {
          parts.push(`default=${String(desc.default)}`);
        }
      }

      if (desc.ref) parts.push(`→ ref:${desc.ref}`);
      if (desc.isArray) parts.push("array");
      if (desc.unique) parts.push("unique");
      if (desc.min !== undefined) parts.push(`min=${desc.min}`);
      if (desc.max !== undefined) parts.push(`max=${desc.max}`);

      lines.push(parts.join(" "));
    }

    // Virtuals
    for (const [virtName] of Object.entries(model.virtuals)) {
      lines.push(`  ${virtName} (virtual)`);
    }

    lines.push("");
  }

  return lines.join("\n");
}

function getModelSchema(modelName) {
  const schemas = readAllSchemas();
  return schemas.models[modelName] || null;
}

function hasField(modelName, fieldPath) {
  const model = getModelSchema(modelName);
  if (!model) return false;
  return !!model.fields[fieldPath];
}

function getRequiredFields(modelName) {
  const model = getModelSchema(modelName);
  if (!model) return [];

  return Object.entries(model.fields)
    .filter(([, desc]) => desc.required)
    .map(([name]) => name);
}

function getEnumValues(modelName, fieldPath) {
  const model = getModelSchema(modelName);
  if (!model) return null;
  const field = model.fields[fieldPath];
  return field?.enum || null;
}

module.exports = {
  clearCache,
  readAllSchemas,
  generateSchemaSummary,
  getModelSchema,
  describeModel,
  hasField,
  getRequiredFields,
  getEnumValues,
};
