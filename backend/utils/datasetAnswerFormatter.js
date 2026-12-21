"use strict";


const VALID_VERSIONS = [
  "standard",
  "educational",
  "precise",
  "approximate",
  "simplified",
  "advanced",
];

const VALID_FORMATS = ["integer", "decimal", "fraction", "scientific"];
const VALID_NUMERAL_SYSTEMS = ["latin", "persian"];

const AUTO_DATASET_PROFILES = [
  {
    profileKey: "auto_standard_decimal_2_latin",
    version: "standard",
    defaultPrecision: 2,
    defaultTolerance: 0,
    defaultAnswerFormat: "decimal",
    defaultNumeralSystem: "latin",
  },
  {
    profileKey: "auto_precise_decimal_6_latin",
    version: "precise",
    defaultPrecision: 6,
    defaultTolerance: 0,
    defaultAnswerFormat: "decimal",
    defaultNumeralSystem: "latin",
  },
  {
    profileKey: "auto_advanced_scientific_6_latin",
    version: "advanced",
    defaultPrecision: 6,
    defaultTolerance: 0,
    defaultAnswerFormat: "scientific",
    defaultNumeralSystem: "latin",
  },
  {
    profileKey: "auto_educational_decimal_5_persian",
    version: "educational",
    defaultPrecision: 5,
    defaultTolerance: 0,
    defaultAnswerFormat: "decimal",
    defaultNumeralSystem: "persian",
  },
  {
    profileKey: "auto_approximate_integer_latin",
    version: "approximate",
    defaultPrecision: 0,
    defaultTolerance: 0,
    defaultAnswerFormat: "integer",
    defaultNumeralSystem: "latin",
  },
];

function _gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b > 0) [a, b] = [b, a % b];
  return a;
}

function toPersianDigits(input) {
  const map = {
    0: "۰",
    1: "۱",
    2: "۲",
    3: "۳",
    4: "۴",
    5: "۵",
    6: "۶",
    7: "۷",
    8: "۸",
    9: "۹",
    ".": "٫",
  };

  return String(input || "").replace(/[0-9.]/g, (ch) => map[ch] || ch);
}

function applyNumeralSystem(input, numeralSystem = "latin") {
  const s = String(input ?? "");
  return numeralSystem === "persian" ? toPersianDigits(s) : s;
}

function applyPrecision(value, precision) {
  if (value === null || !Number.isFinite(value)) return value;
  if (
    precision === null ||
    precision === undefined ||
    !Number.isFinite(precision)
  ) {
    return value;
  }
  const factor = Math.pow(10, precision);
  return Math.round(value * factor) / factor;
}

function _toFraction(value, maxDenominator = 1000) {
  if (!Number.isFinite(value)) {
    return { numerator: null, denominator: null, display: null };
  }

  if (Number.isInteger(value)) {
    return { numerator: value, denominator: 1, display: String(value) };
  }

  const isNegative = value < 0;
  const absValue = Math.abs(value);

  let bestNumerator = 1;
  let bestDenominator = 1;
  let bestError = Infinity;

  for (let d = 1; d <= maxDenominator; d++) {
    const n = Math.round(absValue * d);
    const error = Math.abs(absValue - n / d);
    if (error < bestError) {
      bestError = error;
      bestNumerator = n;
      bestDenominator = d;
    }
    if (error < 1e-12) break;
  }

  const gcdValue = _gcd(bestNumerator, bestDenominator);
  const num = (isNegative ? -1 : 1) * (bestNumerator / gcdValue);
  const den = bestDenominator / gcdValue;

  return {
    numerator: num,
    denominator: den,
    display: den === 1 ? String(num) : `${num}/${den}`,
  };
}

function normalizeDatasetVersion(version = "standard") {
  return VALID_VERSIONS.includes(version) ? version : "standard";
}

function normalizeAnswerFormat(format = "decimal") {
  return VALID_FORMATS.includes(format) ? format : "decimal";
}

function normalizeNumeralSystem(system = "latin") {
  return VALID_NUMERAL_SYSTEMS.includes(system) ? system : "latin";
}

function _hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function getVersionConfig(version = "standard") {
  const configs = {
    standard: {
      precision: 2,
      format: "decimal",
      round: true,
      aiInstruction:
        "Provide standard numerical answers rounded to 2 decimal places.",
    },
    educational: {
      precision: 5,
      format: "decimal",
      round: true,
      aiInstruction: "Provide educational answers with more visible precision.",
    },
    precise: {
      precision: 8,
      format: "decimal",
      round: true,
      aiInstruction: "Provide high precision answers with more decimal places.",
    },
    approximate: {
      precision: 0,
      format: "integer",
      round: true,
      aiInstruction: "Provide approximate answers as integers when reasonable.",
    },
    simplified: {
      precision: 1,
      format: "decimal",
      round: true,
      aiInstruction: "Provide simplified answers with 1 decimal place.",
    },
    advanced: {
      precision: 6,
      format: "scientific",
      round: true,
      aiInstruction:
        "Provide answers in scientific notation with 6 digits of precision.",
    },
  };

  return configs[version] || configs.standard;
}

/**
 *
 * @param {object} rawConfig  - config passed by user (may be empty)
 * @param {object} options
 * @param {number} [options.datasetOrdinal=0] - how many datasets already exist for this bank
 * @returns {{ config: object, meta: object }}
 */
function resolveDatasetConfig(rawConfig = {}, options = {}) {
  const datasetOrdinal = Number.isFinite(Number(options.datasetOrdinal))
    ? Math.max(0, Number(options.datasetOrdinal))
    : 0;

  // ✅ FIX: detect if user gave ANY explicit config field
  const hasExplicitVersion =
    rawConfig.version !== undefined &&
    rawConfig.version !== null &&
    rawConfig.version !== "";
  const hasExplicitPrecision =
    rawConfig.defaultPrecision !== undefined &&
    rawConfig.defaultPrecision !== null &&
    rawConfig.defaultPrecision !== "";
  const hasExplicitTolerance =
    rawConfig.defaultTolerance !== undefined &&
    rawConfig.defaultTolerance !== null &&
    rawConfig.defaultTolerance !== "";
  const hasExplicitFormat =
    rawConfig.defaultAnswerFormat !== undefined &&
    rawConfig.defaultAnswerFormat !== null &&
    rawConfig.defaultAnswerFormat !== "";
  const hasExplicitNumeralSystem =
    rawConfig.defaultNumeralSystem !== undefined &&
    rawConfig.defaultNumeralSystem !== null &&
    rawConfig.defaultNumeralSystem !== "";

  const hasExplicitConfig =
    hasExplicitVersion ||
    hasExplicitPrecision ||
    hasExplicitTolerance ||
    hasExplicitFormat ||
    hasExplicitNumeralSystem;

  const autoProfile = hasExplicitConfig
    ? null
    : AUTO_DATASET_PROFILES[datasetOrdinal % AUTO_DATASET_PROFILES.length];

  console.log(
    `[Formatter] resolveDatasetConfig: ordinal=${datasetOrdinal}` +
      ` hasExplicit=${hasExplicitConfig}` +
      ` profile=${autoProfile?.profileKey ?? "explicit"}`,
  );

  const baseVersion = normalizeDatasetVersion(
    (hasExplicitVersion ? rawConfig.version : null) ||
      autoProfile?.version ||
      "standard",
  );

  const versionDefaults = getVersionConfig(baseVersion);

  let defaultPrecision;
  if (hasExplicitPrecision) {
    defaultPrecision = Math.min(
      15,
      Math.max(0, Number(rawConfig.defaultPrecision)),
    );
  } else if (autoProfile?.defaultPrecision !== undefined) {
    defaultPrecision = autoProfile.defaultPrecision;
  } else {
    defaultPrecision = versionDefaults.precision ?? null;
  }

  let defaultTolerance;
  if (hasExplicitTolerance) {
    defaultTolerance = Math.max(0, Number(rawConfig.defaultTolerance) || 0);
  } else if (autoProfile?.defaultTolerance !== undefined) {
    defaultTolerance = autoProfile.defaultTolerance;
  } else {
    defaultTolerance = 0;
  }

  const defaultAnswerFormat = normalizeAnswerFormat(
    (hasExplicitFormat ? rawConfig.defaultAnswerFormat : null) ||
      autoProfile?.defaultAnswerFormat ||
      versionDefaults.format ||
      "decimal",
  );

  const defaultNumeralSystem = normalizeNumeralSystem(
    (hasExplicitNumeralSystem ? rawConfig.defaultNumeralSystem : null) ||
      autoProfile?.defaultNumeralSystem ||
      "latin",
  );

  return {
    config: {
      version: baseVersion,
      defaultPrecision: Number.isFinite(defaultPrecision)
        ? defaultPrecision
        : null,
      defaultTolerance: Number.isFinite(defaultTolerance)
        ? defaultTolerance
        : 0,
      defaultAnswerFormat,
      defaultNumeralSystem,
      generationInstructions: String(rawConfig.generationInstructions || ""),
    },
    meta: {
      autoProfile: !!autoProfile,
      profileKey: autoProfile?.profileKey || "explicit",
      datasetOrdinal,
    },
  };
}

function formatNumericalAnswer(value, config = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { formatted: null, display: null, raw: null };
  }

  const {
    format = "decimal",
    precision = null,
    round = true,
    numeralSystem = "latin",
  } = config;

  const raw = value;
  let formatted = value;
  let display = String(value);

  switch (format) {
    case "integer": {
      formatted = Math.round(value);
      display = String(formatted);
      break;
    }

    case "decimal": {
      if (precision !== null && Number.isFinite(precision)) {
        formatted = round ? applyPrecision(value, precision) : value;
        display = Number(formatted).toFixed(precision);
      } else {
        formatted = value;
        display = String(value);
      }
      break;
    }

    case "fraction": {
      const frac = _toFraction(value);
      if (frac.numerator !== null && frac.denominator !== null) {
        formatted = frac.numerator / frac.denominator;
        display = frac.display;
      } else {
        formatted = value;
        display = String(value);
      }
      break;
    }

    case "scientific": {
      const p = Number.isFinite(precision) ? precision : 4;
      display = value.toExponential(p);
      formatted = Number(display);
      break;
    }

    default: {
      formatted = value;
      display = String(value);
    }
  }

  display = applyNumeralSystem(display, numeralSystem);

  return {
    formatted,
    display,
    raw,
  };
}

function computeDatasetTolerance(
  value,
  version = "standard",
  formula = null,
  options = {},
) {
  if (!Number.isFinite(value)) return 0;

  const {
    precision = null,
    format = "decimal",
    roundedValue = value,
  } = options;

  let representationTolerance = 0;
  const representationDiff = Math.abs((roundedValue ?? value) - value);

  if (format === "integer") {
    representationTolerance = Number.isInteger(value)
      ? 0
      : Math.max(0.5, representationDiff);
  } else if (format === "decimal" && Number.isFinite(precision)) {
    representationTolerance = Math.max(
      0.5 * Math.pow(10, -precision),
      representationDiff,
    );
  } else if (format === "scientific" && Number.isFinite(precision)) {
    representationTolerance = Math.max(
      Math.abs(roundedValue || value) * 0.5 * Math.pow(10, -precision),
      representationDiff,
      1e-12,
    );
  } else if (format === "fraction") {
    representationTolerance = Math.max(representationDiff, 1e-9);
  }

  const absVal = Math.abs(value);
  let baseTolerance = 0;

  if (version === "precise") {
    baseTolerance = absVal === 0 ? 1e-10 : Math.max(1e-9, absVal * 1e-8);
  } else if (version === "approximate") {
    if (absVal < 1) baseTolerance = 0.1;
    else if (absVal < 100) baseTolerance = Math.max(0.5, absVal * 0.01);
    else baseTolerance = absVal * 0.05;
  } else if (version === "simplified") {
    if (absVal < 1) baseTolerance = 0.05;
    else baseTolerance = Math.max(0.1, absVal * 0.005);
  } else if (formula && formula.startsWith("stat_")) {
    if (absVal < 0.01) baseTolerance = 1e-9;
    else if (absVal < 1) baseTolerance = absVal * 1e-6;
    else baseTolerance = Math.max(0.001, absVal * 1e-6);
  } else if (
    formula &&
    (formula.includes("circle") ||
      formula.includes("sphere") ||
      formula.includes("area"))
  ) {
    baseTolerance = Math.max(0.01, absVal * 0.0001);
  } else {
    if (absVal > 10000) baseTolerance = absVal * 0.0001;
    else if (absVal > 100) baseTolerance = absVal * 0.001;
    else if (absVal < 0.001) baseTolerance = absVal * 0.01;
    else baseTolerance = Math.max(0.001, absVal * 0.0001);
  }

  return Math.max(baseTolerance, representationTolerance);
}

module.exports = {
  AUTO_DATASET_PROFILES,
  resolveDatasetConfig,
  formatNumericalAnswer,
  computeDatasetTolerance,
  getVersionConfig,
  applyPrecision,
  toPersianDigits,
  applyNumeralSystem,
  normalizeDatasetVersion,
  normalizeAnswerFormat,
  normalizeNumeralSystem,
};
