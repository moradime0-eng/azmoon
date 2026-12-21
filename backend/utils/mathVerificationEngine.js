"use strict";

const MATH_CONSTANTS = {
  PI: Math.PI,
  E: Math.E,
  G: 6.674e-11,
  C: 299792458,
  PLANCK: 6.62607015e-34,
  AVOGADRO: 6.02214076e23,
  ELECTRON_MASS: 9.1093837015e-31,
  ELECTRON_CHARGE: 1.602176634e-19,
  WATER_DENSITY: 1000,
  STANDARD_PRESSURE: 101325,
  STANDARD_TEMP: 273.15,
  EARTH_RADIUS: 6371,
  EARTH_MASS: 5.972e24,
  GOLDEN_RATIO: 1.6180339887,
  SQRT2: Math.SQRT2,
  SQRT3: Math.sqrt(3),
  LN2: Math.LN2,
  LN10: Math.LN10,
};

const FA_DIGIT_MAP = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

// ════════════════════════════════════════════════════════
// Number normalization
// ════════════════════════════════════════════════════════

function normalizeNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  let str = String(value).trim();
  if (!str) return null;

  str = str.replace(/[۰-۹٠-٩٫،]/g, (ch) => FA_DIGIT_MAP[ch] || ch);

  const commaAsThousands = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(str);
  if (commaAsThousands) str = str.replace(/,/g, "");

  str = str.replace(/×\s*10\s*\^\s*([-+]?\d+)/g, "e$1");
  str = str.replace(/\*\s*10\s*\^\s*([-+]?\d+)/g, "e$1");
  str = str.replace(/×\s*10\s*([-+]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, exp) => {
    const superMap = {
      "⁰": "0",
      "¹": "1",
      "²": "2",
      "³": "3",
      "⁴": "4",
      "⁵": "5",
      "⁶": "6",
      "⁷": "7",
      "⁸": "8",
      "⁹": "9",
      "⁻": "-",
    };
    return (
      "e" +
      exp
        .split("")
        .map((c) => superMap[c] || c)
        .join("")
    );
  });

  const num = parseFloat(str);
  return Number.isFinite(num) ? num : null;
}

function areEquivalent(expected, actual, tolerance = 0) {
  if (!Number.isFinite(expected) || !Number.isFinite(actual)) return false;
  if (expected === 0 && actual === 0) return true;
  const diff = Math.abs(expected - actual);
  if (diff <= tolerance) return true;
  const relTol = Math.abs(expected) * 1e-9;
  return diff <= Math.max(tolerance, relTol);
}

// ════════════════════════════════════════════════════════
// Text preprocessing
// ════════════════════════════════════════════════════════

function normalizeText(text) {
  return String(text || "")
    .replace(/[۰-۹٠-٩٫،]/g, (ch) => FA_DIGIT_MAP[ch] || ch)
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/[أإٱآ]/g, "ا")
    .replace(/[\u200f\u200e]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function extractNumbers(text) {
  const normalized = normalizeText(text);

  const afterSequence = normalized.match(
    /(?:به\s*ترتیب|ترتیب\s*زیر|respectively|به\s*صورت)\s*([^.!?؟]+)/i,
  );

  if (afterSequence?.[1]) {
    const sequenceText = afterSequence[1];
    const parts = sequenceText
      .replace(/،/g, ",")
      .replace(/\s+و\s+/g, ",")
      .split(/[,،\s]+/);

    const nums = parts
      .map((s) => {
        const clean = s.replace(/[^0-9.]/g, "");
        return clean ? parseFloat(clean) : NaN;
      })
      .filter((n) => Number.isFinite(n) && n > 0);

    if (nums.length >= 2) {
      console.log(
        `[MathVerifier] Extracted ${nums.length} nums from sequence: [${nums.slice(0, 6).join(", ")}]`,
      );
      return nums;
    }
  }

  const persianCommaGroups = normalized.match(
    /\d[\d]*(?:[،,]\s*\d[\d]*)*/g,
  );
  if (persianCommaGroups && persianCommaGroups.length >= 3) {
    const nums = persianCommaGroups
      .map((s) => parseFloat(s.replace(/[،,\s]/g, "")))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length >= 2) return nums;
  }

  const matches = normalized.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  if (!matches) return [];
  return matches.map((m) => parseFloat(m)).filter((n) => Number.isFinite(n));
}

function extractPositiveNumbers(text) {
  return extractNumbers(text).filter((n) => n > 0);
}

// ════════════════════════════════════════════════════════
// Domain range validator
// ════════════════════════════════════════════════════════

function validateDomainRange(questionText, aiAnswer) {
  const t = normalizeText(questionText);
  const nums = extractPositiveNumbers(questionText);
  const maxNum = nums.length > 0 ? Math.max(...nums) : Infinity;

  if (/(?:فیبوناچی|fibonacci)/i.test(t)) {
    const fibSet = new Set([
      0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 2584,
      4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418, 317811,
      514229, 832040, 1346269,
    ]);
    if (!fibSet.has(Math.round(aiAnswer))) {
      return {
        valid: false,
        reason: `${aiAnswer} is not a Fibonacci number`,
      };
    }
  }

  if (/(?:فاکتوریل|factorial|\d+!)/i.test(t)) {
    const factorials = [
      1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800,
      479001600,
    ];
    const rounded = Math.round(aiAnswer);
    if (aiAnswer < 3628800 && !factorials.includes(rounded)) {
      return {
        valid: false,
        reason: `${aiAnswer} is not a valid factorial value`,
      };
    }
  }

  if (/(?:بزرگترین\s*مقسوم\s*علیه\s*مشترک|gcd|بمم)/i.test(t)) {
    if (aiAnswer <= 0 || !Number.isInteger(aiAnswer)) {
      return {
        valid: false,
        reason: `GCD ${aiAnswer} must be a positive integer`,
      };
    }
    const minNum = nums.length > 0 ? Math.min(...nums) : Infinity;
    if (aiAnswer > minNum) {
      return {
        valid: false,
        reason: `GCD ${aiAnswer} cannot exceed smallest input ${minNum}`,
      };
    }
  }

  if (/2\s*(?:\^|به\s*توان)\s*\d+/i.test(t)) {
    if (aiAnswer > 0) {
      const log2 = Math.log2(aiAnswer);
      if (Math.abs(log2 - Math.round(log2)) > 1e-9) {
        return {
          valid: false,
          reason: `${aiAnswer} is not an exact power of 2`,
        };
      }
    }
  }

  if (/(?:تعداد\s*تکرار|iteration|حلقه|loop\s*count|range\s*\()/i.test(t)) {
    if (aiAnswer < 0 || !Number.isInteger(aiAnswer)) {
      return {
        valid: false,
        reason: `Iteration count ${aiAnswer} must be a non-negative integer`,
      };
    }
  }

  if (/احتمال|probability/i.test(t)) {
    if (aiAnswer < 0 || aiAnswer > 1) {
      return {
        valid: false,
        reason: `Probability ${aiAnswer} must be in [0, 1]`,
      };
    }
  }

  if (/درصد|percent(?!age)|%/.test(t) && !/از|of/.test(t)) {
    if (aiAnswer < 0 || aiAnswer > 100) {
      return {
        valid: false,
        reason: `Percentage ${aiAnswer} must be in [0, 100]`,
      };
    }
  }

  if (/طول|فاصله|مسافت|distance|length|height|ارتفاع/i.test(t)) {
    if (aiAnswer <= 0) {
      return {
        valid: false,
        reason: `Length/distance ${aiAnswer} must be positive`,
      };
    }
  }

  if (/مساحت|area/i.test(t)) {
    if (aiAnswer <= 0) {
      return {
        valid: false,
        reason: `Area ${aiAnswer} must be positive`,
      };
    }
  }

  if (/سرعت|speed|velocity/i.test(t)) {
    if (aiAnswer < 0) {
      return {
        valid: false,
        reason: `Speed ${aiAnswer} cannot be negative`,
      };
    }
  }

  if (/تعداد|count|how many|چند/i.test(t) && !t.includes("درصد")) {
    if (aiAnswer < 0) {
      return {
        valid: false,
        reason: `Count ${aiAnswer} cannot be negative`,
      };
    }
  }

  const isLargeNumberProblem =
    /زمین|earth|آووگادرو|avogadro|نور|light|speed of light/i.test(t);

  if (!isLargeNumberProblem && maxNum > 0 && maxNum < 1e10) {
    const ratio = Math.abs(aiAnswer) / maxNum;
    if (ratio > 1e8) {
      return {
        valid: false,
        reason:
          `Answer ${aiAnswer} is ${ratio.toExponential(2)}× larger than ` +
          `max input ${maxNum} — likely incorrect`,
      };
    }
  }

  return { valid: true, reason: "Domain range check passed" };
}

// ════════════════════════════════════════════════════════
// Helper functions for DS formulas
// ════════════════════════════════════════════════════════

function _simulateStack(text) {
  const t = normalizeText(text);
  const pushMatch = t.match(
    /(?:(\d+(?:\s*[,،]\s*\d+)*)\s*(?:به ترتیب|in order)?\s*(?:push|دفع|قرار می‌گیر))/i,
  );
  const popMatch = t.match(
    /(\d+)\s*(?:بار|عملیات|operation|time)?\s*(?:pop|خروج)/i,
  );
  const pushAfterPopMatch = t.match(
    /(?:سپس|then)\s*(?:عدد\s*)?(\d+)\s*(?:push|دفع)/i,
  );
  const popAfterPushMatch = t.match(
    /(?:دوباره|again|بعد)\s*(?:یک|one|1)\s*(?:بار)?\s*(?:pop|دفع)/i,
  );

  if (!pushMatch || !popMatch) return null;

  const pushItems = pushMatch[1]
    .split(/[,،\s]+/)
    .map(Number)
    .filter(Number.isFinite);
  const popCount = parseInt(popMatch[1], 10);

  if (pushItems.length === 0 || !Number.isFinite(popCount)) return null;

  const stack = [...pushItems];
  for (let i = 0; i < popCount && stack.length > 0; i++) stack.pop();

  if (pushAfterPopMatch) {
    const extraPush = parseInt(pushAfterPopMatch[1], 10);
    if (Number.isFinite(extraPush)) stack.push(extraPush);
  }
  if (popAfterPushMatch && stack.length > 0) stack.pop();

  return stack.length > 0 ? stack[stack.length - 1] : null;
}

function _computeArrayAddress1D(text) {
  const t = normalizeText(text);
  const baseMatch =
    t.match(
      /(?:آدرس\s*پایه|base\s*address|آدرس\s*شروع|starting\s*address)\s*[:=]?\s*(\d+)/i,
    ) || t.match(/(?:با\s*آدرس\s*پایه|with\s*base\s*address)\s*(\d+)/i);
  const sizeMatch =
    t.match(
      /(?:اندازه|حجم|size)\s*(?:هر\s*)?(?:عنصر|element|خانه|cell)\s*[:=]?\s*(\d+)\s*(?:بایت|byte)/i,
    ) ||
    t.match(/(\d+)\s*(?:بایت|byte)\s*(?:per\s*element|اشغال)/i) ||
    t.match(/(?:هر\s*عنصر|each\s*element)\s*(\d+)\s*(?:بایت|byte)/i);
  const indexMatch =
    t.match(/(?:اندیکس|اندیس|index|ایندکس)\s*(?:آن|its)?\s*[:=]?\s*(\d+)/i) ||
    t.match(
      /(?:عنصر|element)\s*(?:با\s*اندیس|with\s*index|با\s*اندیکس)\s*(\d+)/i,
    );

  if (!baseMatch || !sizeMatch || !indexMatch) return null;

  const base = parseInt(baseMatch[1], 10);
  const elementSize = parseInt(sizeMatch[1], 10);
  const index = parseInt(indexMatch[1], 10);

  if (
    !Number.isFinite(base) ||
    !Number.isFinite(elementSize) ||
    !Number.isFinite(index)
  )
    return null;

  return base + index * elementSize;
}

function _computeArrayAddress2D(text) {
  const t = normalizeText(text);
  if (!/row.?major|ردیفی/i.test(t)) return null;

  const baseMatch =
    t.match(/(?:آدرس\s*پایه|base\s*address|پایه)\s*[:=]?\s*(\d+)/i) ||
    t.match(/(?:با\s*آدرس\s*پایه|with\s*base)\s*(\d+)/i);
  const sizeMatch =
    t.match(
      /(?:هر\s*عنصر|each\s*element|element\s*size)\s*[:=]?\s*(\d+)\s*(?:بایت|byte)/i,
    ) || t.match(/(\d+)\s*(?:بایت|byte)\s*(?:حجم|size)/i);
  const rangeMatch =
    t.match(/a\s*\[\s*(\d+)\.\.(\d+)\s*\]\s*\[\s*(\d+)\.\.(\d+)\s*\]/i) ||
    t.match(/a\s*\[(\d+)\s*to\s*(\d+)\]\s*\[(\d+)\s*to\s*(\d+)\]/i);
  const targetMatch = t.match(/a\s*\[\s*(\d+)\s*\]\s*\[\s*(\d+)\s*\]/i);

  if (!baseMatch || !sizeMatch || !rangeMatch || !targetMatch) return null;

  const base = parseInt(baseMatch[1], 10);
  const elementSize = parseInt(sizeMatch[1], 10);
  const rowStart = parseInt(rangeMatch[1], 10);
  const colStart = parseInt(rangeMatch[3], 10);
  const colEnd = parseInt(rangeMatch[4], 10);
  const cols = colEnd - colStart + 1;
  const targetRow = parseInt(targetMatch[1], 10);
  const targetCol = parseInt(targetMatch[2], 10);

  if (
    !Number.isFinite(base) ||
    !Number.isFinite(elementSize) ||
    !Number.isFinite(cols) ||
    cols <= 0
  )
    return null;

  return (
    base +
    ((targetRow - rowStart) * cols + (targetCol - colStart)) * elementSize
  );
}

function _computeTreeNodes(text) {
  const t = normalizeText(text);
  if (
    !/(?:درخت|tree)/i.test(t) ||
    !/(?:گره|node)/i.test(t) ||
    !/(?:تعداد|total|count)/i.test(t)
  )
    return null;

  const levelMatch =
    t.match(/(\d+)\s*(?:سطح|level)/i) ||
    t.match(/(?:ارتفاع|height)\s*[:=]?\s*(\d+)/i) ||
    t.match(/(?:سطح|level)\s*[:=]?\s*(\d+)/i);

  if (!levelMatch) return null;
  const h = parseInt(levelMatch[1], 10);
  if (!Number.isFinite(h) || h <= 0) return null;

  return Math.pow(2, h) - 1;
}

function _computeTreeHeight(text) {
  const t = normalizeText(text);
  if (!/(?:درخت|tree)/i.test(t) || !/(?:ارتفاع|height)/i.test(t)) return null;

  const nodeMatch =
    t.match(/(\d+)\s*(?:گره|node)/i) ||
    t.match(/(?:گره|node)\s*[:=]?\s*(\d+)/i);

  if (!nodeMatch) return null;
  const n = parseInt(nodeMatch[1], 10);
  if (!Number.isFinite(n) || n <= 0) return null;

  return Math.floor(Math.log2(n));
}

function _computeTreeLeaves(text) {
  const t = normalizeText(text);
  if (!/(?:درخت|tree)/i.test(t) || !/(?:برگ|leaf|leaves)/i.test(t)) return null;

  const nodeMatch =
    t.match(/(\d+)\s*(?:گره|node)/i) ||
    t.match(/(?:دقیقاً|exactly|شامل)\s*(\d+)\s*(?:گره|node)/i);

  if (!nodeMatch) return null;
  const n = parseInt(nodeMatch[1], 10);
  if (!Number.isFinite(n) || n <= 0) return null;

  return Math.ceil(n / 2);
}

function _computeUndirectedGraphEdges(text) {
  const t = normalizeText(text);
  if (!/(?:گراف|graph)/i.test(t) || !/(?:یال|edge)/i.test(t)) return null;
  if (/جهت.?دار|directed/i.test(t)) return null;
  if (/بی.?جهت|undirected/i.test(t) || /کامل|complete/i.test(t)) {
    const vertexMatch =
      t.match(/(\d+)\s*(?:رأس|vertex|vertices)/i) ||
      t.match(/(?:با|with|دارای)\s*(\d+)\s*(?:رأس|vertex)/i);
    if (!vertexMatch) return null;
    const n = parseInt(vertexMatch[1], 10);
    if (!Number.isFinite(n) || n <= 0) return null;
    return (n * (n - 1)) / 2;
  }
  return null;
}

function _computeDirectedGraphEdges(text) {
  const t = normalizeText(text);
  if (!/(?:گراف|graph)/i.test(t) || !/(?:یال|edge)/i.test(t)) return null;
  if (!/جهت.?دار|directed/i.test(t)) return null;

  const vertexMatch =
    t.match(/(\d+)\s*(?:رأس|vertex|vertices)/i) ||
    t.match(/(?:با|with|دارای)\s*(\d+)\s*(?:رأس|vertex)/i);
  if (!vertexMatch) return null;
  const n = parseInt(vertexMatch[1], 10);
  if (!Number.isFinite(n) || n <= 0) return null;

  return n * (n - 1);
}

function _computePolynomial(text) {
  const t = normalizeText(text);
  const polyMatch =
    t.match(
      /t\s*\(\s*n\s*\)\s*=\s*([\d.]+)\s*n\s*[²\^2]\s*\+\s*([\d.]+)\s*n\s*\+\s*([\d.]+)/i,
    ) || t.match(/(\d+)\s*n\s*[²\^2]\s*\+\s*(\d+)\s*n\s*\+\s*(\d+)/i);
  const nMatch =
    t.match(/(?:برای|for)\s*n\s*=\s*(\d+)/i) || t.match(/n\s*=\s*(\d+)/i);

  if (!polyMatch || !nMatch) return null;

  const a = parseFloat(polyMatch[1]);
  const b = parseFloat(polyMatch[2]);
  const c = parseFloat(polyMatch[3]);
  const n = parseInt(nMatch[1], 10);

  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    !Number.isFinite(n)
  )
    return null;

  return a * n * n + b * n + c;
}

function _computeBigO(text) {
  const t = normalizeText(text);
  const oMatch =
    t.match(/o\s*\(\s*n\s*[²\^]?\s*2\s*\)/i) ||
    t.match(/پیچیدگی\s*(?:زمانی)?\s*o\s*\(\s*n\s*[²]\s*\)/i) ||
    t.match(/o\s*\(\s*n\s*\^\s*2\s*\)/i);
  const nMatch =
    t.match(/(?:n\s*=\s*|اندازه\s*)\s*(\d+)/i) ||
    t.match(/(?:ورودی|input)\s*(?:با\s*اندازه|of\s*size)\s*n\s*=\s*(\d+)/i);

  if (!oMatch || !nMatch) return null;
  const n = parseInt(nMatch[1], 10);
  if (!Number.isFinite(n)) return null;

  return n * n;
}

function _computeNestedLoopSum(text) {
  const t = normalizeText(text);
  if (
    !/(?:حلقه|loop)/i.test(t) ||
    !/(?:بیرونی|outer)/i.test(t) ||
    !/(?:داخلی|inner)/i.test(t)
  )
    return null;

  const outerMatch =
    t.match(/(?:بیرونی|outer)\s*(?:از|from)?\s*1\s*(?:تا|to)\s*(\d+)/i) ||
    t.match(/1\s*(?:تا|to)\s*(\d+)/i);
  const innerToI = /(?:داخلی|inner)\s*(?:از|from)?\s*1\s*(?:تا|to)\s*i/i.test(
    t,
  );

  if (!outerMatch || !innerToI) return null;
  const n = parseInt(outerMatch[1], 10);
  if (!Number.isFinite(n)) return null;

  return (n * (n + 1)) / 2;
}

// ════════════════════════════════════════════════════════
// ✅ NEW: Isosceles triangle height
// ════════════════════════════════════════════════════════

function _computeIsoscelesTriangleHeight(text) {
  const t = normalizeText(text);
  if (
    !/(?:مثلث\s*متساوی\s*الساقین|isosceles\s*triangle)/i.test(t) ||
    !/(?:ارتفاع|height)/i.test(t)
  )
    return null;

  // ساق و قاعده
  const legMatch = t.match(/(?:ساق|leg)\s*[:=]?\s*([\d.]+)/i);
  const baseMatch = t.match(/(?:قاعده|base)\s*[:=]?\s*([\d.]+)/i);

  if (!legMatch || !baseMatch) {
    // fallback: اعداد مثبت
    const nums = extractPositiveNumbers(text);
    if (nums.length < 2) return null;
    const leg = Math.max(...nums);
    const base = Math.min(...nums);
    const halfBase = base / 2;
    if (leg <= halfBase) return null;
    return Math.sqrt(leg * leg - halfBase * halfBase);
  }

  const leg = parseFloat(legMatch[1]);
  const base = parseFloat(baseMatch[1]);
  const halfBase = base / 2;

  if (!Number.isFinite(leg) || !Number.isFinite(base)) return null;
  if (leg <= halfBase) return null;

  return Math.sqrt(leg * leg - halfBase * halfBase);
}

// ════════════════════════════════════════════════════════
// Formula Detectors
// ════════════════════════════════════════════════════════

const FORMULA_DETECTORS = [
  // ── PYTHAGOREAN HYPOTENUSE ───────────────────────────
  {
    name: "pythagorean_hypotenuse",
    priority: 100,
    detect(text) {
      const t = normalizeText(text);
      return (
        /مثلث\s*قائم|right\s*triangle|right-angled\s*triangle/i.test(t) &&
        /وتر|hypotenuse/i.test(t) &&
        /(?:ضلع|ساق|leg|side|پایه)/.test(t)
      );
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (nums.length < 2) return null;
      const filtered = nums.filter((n) => n > 0 && n < 10000);
      if (filtered.length < 2) return null;
      const [a, b] = filtered;
      return Math.sqrt(a * a + b * b);
    },
  },

  // ── PYTHAGOREAN LEG ──────────────────────────────────
  {
    name: "pythagorean_leg",
    priority: 99,
    detect(text) {
      const t = normalizeText(text);
      return (
        /مثلث\s*قائم|right\s*triangle/i.test(t) &&
        (/ضلع\s*(?:گمشده|مجهول|دیگر)|(?:other|missing|unknown)\s*(?:side|leg)/i.test(
          t,
        ) ||
          (/وتر.*\d/.test(t) && /ضلع|leg/.test(t)))
      );
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (nums.length < 2) return null;
      const sorted = [...nums].sort((a, b) => b - a);
      const hyp = sorted[0];
      const leg = sorted[1];
      if (hyp <= leg) return null;
      const other = Math.sqrt(hyp * hyp - leg * leg);
      return Number.isFinite(other) && other > 0 ? other : null;
    },
  },

  // ✅ NEW: ISOSCELES TRIANGLE HEIGHT
  {
    name: "isosceles_triangle_height",
    priority: 98,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:مثلث\s*متساوی\s*الساقین|isosceles\s*triangle)/i.test(t) &&
        /(?:ارتفاع|height)/i.test(t)
      );
    },
    compute(text) {
      return _computeIsoscelesTriangleHeight(text);
    },
  },

  // ── CIRCLE CIRCUMFERENCE ─────────────────────────────
  {
    name: "circle_circumference",
    priority: 95,
    detect(text) {
      const t = normalizeText(text);
      return /دایره|circle/i.test(t) && /محیط|circumference|perimeter/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      let radius = null;
      if (/قطر|diameter/i.test(t)) {
        const m = t.match(/(?:قطر|diameter)\s*(?:آن|its|=|:)?\s*([\d.]+)/);
        radius = m
          ? parseFloat(m[1]) / 2
          : (extractPositiveNumbers(text)[0] || 0) / 2;
      } else {
        const m = t.match(/(?:شعاع|radius|r\s*=)\s*([\d.]+)/);
        radius = m ? parseFloat(m[1]) : extractPositiveNumbers(text)[0];
      }
      const piMatch = t.match(/π\s*[=≈]\s*([\d.]+)/);
      const pi = piMatch ? parseFloat(piMatch[1]) : Math.PI;
      if (!radius || !Number.isFinite(radius)) return null;
      return 2 * pi * radius;
    },
  },

  // ── CIRCLE AREA ──────────────────────────────────────
  {
    name: "circle_area",
    priority: 94,
    detect(text) {
      const t = normalizeText(text);
      return /دایره|circle/i.test(t) && /مساحت|area/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      let radius = null;
      if (/قطر|diameter/i.test(t)) {
        const m = t.match(/(?:قطر|diameter)\s*(?:آن|its|=|:)?\s*([\d.]+)/);
        radius = m
          ? parseFloat(m[1]) / 2
          : (extractPositiveNumbers(text)[0] || 0) / 2;
      } else {
        const m = t.match(/(?:شعاع|radius|r\s*=)\s*([\d.]+)/);
        radius = m ? parseFloat(m[1]) : extractPositiveNumbers(text)[0];
      }
      const piMatch = t.match(/π\s*[=≈]\s*([\d.]+)/);
      const pi = piMatch ? parseFloat(piMatch[1]) : Math.PI;
      if (!radius || !Number.isFinite(radius)) return null;
      return pi * radius * radius;
    },
  },

  // ── SPHERE SURFACE AREA ──────────────────────────────
  {
    name: "sphere_surface_area",
    priority: 93,
    detect(text) {
      const t = normalizeText(text);
      return /کره|sphere/i.test(t) && /مساحت\s*سطح|surface\s*area/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (!nums.length) return null;
      return 4 * Math.PI * nums[0] * nums[0];
    },
  },

  // ── SPHERE VOLUME ────────────────────────────────────
  {
    name: "sphere_volume",
    priority: 92,
    detect(text) {
      const t = normalizeText(text);
      return /کره|sphere/i.test(t) && /حجم|volume/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (!nums.length) return null;
      return (4 / 3) * Math.PI * nums[0] * nums[0] * nums[0];
    },
  },

  // ── TRIANGLE AREA ────────────────────────────────────
  {
    name: "triangle_area",
    priority: 91,
    detect(text) {
      const t = normalizeText(text);
      return (
        /مثلث|triangle/i.test(t) &&
        /مساحت|area/i.test(t) &&
        (/قاعده|پایه|base/i.test(t) || /ارتفاع|height/i.test(t))
      );
    },
    compute(text) {
      const t = normalizeText(text);
      const baseMatch = t.match(/(?:قاعده|پایه|base)\s*(?:=|:)?\s*([\d.]+)/);
      const heightMatch = t.match(/(?:ارتفاع|height|h\s*=)\s*([\d.]+)/);
      let base, height;
      if (baseMatch && heightMatch) {
        base = parseFloat(baseMatch[1]);
        height = parseFloat(heightMatch[1]);
      } else {
        const nums = extractPositiveNumbers(text);
        if (nums.length < 2) return null;
        [base, height] = nums;
      }
      if (!Number.isFinite(base) || !Number.isFinite(height)) return null;
      return 0.5 * base * height;
    },
  },

  // ── RECTANGLE AREA ───────────────────────────────────
  {
    name: "rectangle_area",
    priority: 90,
    detect(text) {
      const t = normalizeText(text);
      return /مستطیل|rectangle/i.test(t) && /مساحت|area/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (nums.length < 2) return null;
      return nums[0] * nums[1];
    },
  },

  // ── RECTANGLE PERIMETER ──────────────────────────────
  {
    name: "rectangle_perimeter",
    priority: 89,
    detect(text) {
      const t = normalizeText(text);
      return /مستطیل|rectangle/i.test(t) && /محیط|perimeter/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (nums.length < 2) return null;
      return 2 * (nums[0] + nums[1]);
    },
  },

  // ── SQUARE DIAGONAL ──────────────────────────────────
  {
    name: "square_diagonal",
    priority: 88,
    detect(text) {
      const t = normalizeText(text);
      return /مربع|square/i.test(t) && /قطر|diagonal/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (!nums.length) return null;
      return nums[0] * Math.SQRT2;
    },
  },

  // ── SQUARE AREA ──────────────────────────────────────
  {
    name: "square_area",
    priority: 87,
    detect(text) {
      const t = normalizeText(text);
      return /مربع|square/i.test(t) && /مساحت|area/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (!nums.length) return null;
      return nums[0] * nums[0];
    },
  },

  // ── ARRAY ADDRESS 2D ─────────────────────────────────
  {
    name: "array_address_2d_row_major",
    priority: 86,
    detect(text) {
      const t = normalizeText(text);
      return (
        /آرایه|array/i.test(t) &&
        /آدرس|address/i.test(t) &&
        /row.?major|ردیفی/i.test(t) &&
        /a\s*\[.*\]\s*\[.*\]/i.test(t)
      );
    },
    compute(text) {
      return _computeArrayAddress2D(text);
    },
  },

  // ── ARRAY ADDRESS 1D ─────────────────────────────────
  {
    name: "array_address_1d",
    priority: 85,
    detect(text) {
      const t = normalizeText(text);
      return (
        /آرایه|array/i.test(t) &&
        /آدرس|address/i.test(t) &&
        (/(?:آدرس\s*پایه|base\s*address)/i.test(t) ||
          /(?:اندیکس|اندیس|index)\s*(\d+)/i.test(t)) &&
        !/row.?major|ردیفی/i.test(t) &&
        !/a\s*\[.*\]\s*\[.*\]/i.test(t)
      );
    },
    compute(text) {
      return _computeArrayAddress1D(text);
    },
  },

  // ── TREE NODES ───────────────────────────────────────
  {
    name: "binary_tree_nodes",
    priority: 84,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:درخت|tree)/i.test(t) &&
        /(?:گره|node)/i.test(t) &&
        /(?:تعداد|total|count|کل)/i.test(t) &&
        /(?:سطح|level|ارتفاع|height)/i.test(t) &&
        !/(?:برگ|leaf)/i.test(t)
      );
    },
    compute(text) {
      return _computeTreeNodes(text);
    },
  },

  // ── TREE HEIGHT ──────────────────────────────────────
  {
    name: "binary_tree_height",
    priority: 83,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:درخت|tree)/i.test(t) &&
        /(?:ارتفاع|height)/i.test(t) &&
        /(?:گره|node|\d+\s*گره)/i.test(t) &&
        !/(?:سطح|level)\s*دارد/i.test(text)
      );
    },
    compute(text) {
      return _computeTreeHeight(text);
    },
  },

  // ── TREE LEAVES ──────────────────────────────────────
  {
    name: "binary_tree_leaves",
    priority: 82,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:درخت|tree)/i.test(t) &&
        /(?:برگ|leaf|leaves)/i.test(t) &&
        /(?:گره|node)/i.test(t)
      );
    },
    compute(text) {
      return _computeTreeLeaves(text);
    },
  },

  // ── DIRECTED GRAPH EDGES ─────────────────────────────
  {
    name: "directed_graph_edges",
    priority: 81,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:گراف|graph)/i.test(t) &&
        /(?:یال|edge)/i.test(t) &&
        /(?:جهت.?دار|directed)/i.test(t) &&
        /(?:رأس|vertex|vertices)/i.test(t)
      );
    },
    compute(text) {
      return _computeDirectedGraphEdges(text);
    },
  },

  // ── UNDIRECTED GRAPH EDGES ───────────────────────────
  {
    name: "undirected_graph_edges",
    priority: 80,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:گراف|graph)/i.test(t) &&
        /(?:یال|edge)/i.test(t) &&
        !/(?:جهت.?دار|directed)/i.test(t) &&
        /(?:کامل|complete)/i.test(t) &&
        /(?:رأس|vertex|vertices)/i.test(t)
      );
    },
    compute(text) {
      return _computeUndirectedGraphEdges(text);
    },
  },

  // ── POLYNOMIAL T(n) ──────────────────────────────────
  {
    name: "polynomial_tn",
    priority: 79,
    detect(text) {
      const t = normalizeText(text);
      return (
        /t\s*\(\s*n\s*\)/i.test(t) &&
        /n\s*[²\^]?\s*2/i.test(t) &&
        /n\s*=\s*\d+/i.test(t)
      );
    },
    compute(text) {
      return _computePolynomial(text);
    },
  },

  // ── O(n²) for specific n ─────────────────────────────
  {
    name: "bigo_n_squared",
    priority: 78,
    detect(text) {
      const t = normalizeText(text);
      return /o\s*\(\s*n\s*[²\^2]\s*\)/i.test(t) && /n\s*=\s*\d+/i.test(t);
    },
    compute(text) {
      return _computeBigO(text);
    },
  },

  // ── STACK SIMULATION ─────────────────────────────────
  {
    name: "stack_simulation",
    priority: 77,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:پشته|stack)/i.test(t) &&
        /(?:push|دفع|قرار\s*می‌گیر)/i.test(t) &&
        /(?:pop|خروج)/i.test(t) &&
        /(?:بالای|top|بالا)/i.test(t)
      );
    },
    compute(text) {
      return _simulateStack(text);
    },
  },

  // ── NESTED LOOP SUM ──────────────────────────────────
  {
    name: "nested_loop_sum",
    priority: 76,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:حلقه|loop)/i.test(t) &&
        /(?:بیرونی|outer)/i.test(t) &&
        /(?:داخلی|inner)/i.test(t) &&
        /1\s*(?:تا|to)\s*i/i.test(t)
      );
    },
    compute(text) {
      return _computeNestedLoopSum(text);
    },
  },

  // ── CS: SUM 1 TO N ───────────────────────────────────
  {
    name: "cs_sum_1_to_n",
    priority: 75,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:مجموع|sum)\s*(?:اعداد|numbers?)?\s*(?:از|from)?\s*1\s*(?:تا|to)\s*\d+/i.test(
          t,
        ) || /1\s*\+\s*2\s*\+.*\+\s*\d+/i.test(t)
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: FACTORIAL ────────────────────────────────────
  {
    name: "cs_factorial",
    priority: 74,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:فاکتوریل|factorial)\s*(?:of|عدد)?\s*\d+/i.test(t) ||
        /\d+\s*!/i.test(t)
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: FIBONACCI ────────────────────────────────────
  {
    name: "cs_fibonacci",
    priority: 73,
    detect(text) {
      const t = normalizeText(text);
      return /(?:فیبوناچی|fibonacci)/i.test(t) && /\d+/.test(t);
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ✅ NEW: LOGARITHM BASE 10
  {
    name: "logarithm_base10",
    priority: 72,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:لگاریتم|log)\s*(?:پایه\s*)?10/i.test(t) ||
        /log\s*₁₀/i.test(t) ||
        /log10/i.test(t)
      );
    },
    compute(text) {
      const t = normalizeText(text);
      const m =
        t.match(/log\s*(?:پایه\s*)?10\s*(?:عدد|of|از)?\s*([\d.]+)/i) ||
        t.match(/لگاریتم\s*(?:پایه\s*)?10\s*عدد\s*([\d.]+)/i) ||
        t.match(/log10\s*\(?(\d+(?:\.\d+)?)\)?/i) ||
        t.match(/(?:لگاریتم|log)\s*(?:پایه\s*)?10\s*(?:از\s*)?(\d+)/i);

      if (!m) {
        // fallback: اگر عدد در متن باشد
        const nums = extractPositiveNumbers(text);
        if (nums.length === 0) return null;
        // بزرگترین عدد را لگاریتم بگیر
        const target = nums[nums.length - 1];
        if (target <= 0) return null;
        return Math.log10(target);
      }

      const num = parseFloat(m[1]);
      if (!Number.isFinite(num) || num <= 0) return null;
      return Math.log10(num);
    },
  },

  // ✅ NEW: LOGARITHM NATURAL (ln)
  {
    name: "logarithm_natural",
    priority: 71,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:لگاریتم\s*طبیعی|ln\s*(?:of|از)?|natural\s*log)/i.test(t) &&
        /\d+/.test(t)
      );
    },
    compute(text) {
      const t = normalizeText(text);
      const m =
        t.match(/ln\s*\(?(\d+(?:\.\d+)?)\)?/i) ||
        t.match(/لگاریتم\s*طبیعی\s*(?:از\s*)?(\d+)/i);

      if (!m) {
        const nums = extractPositiveNumbers(text);
        if (!nums.length) return null;
        const target = nums[nums.length - 1];
        if (target <= 0) return null;
        return Math.log(target);
      }

      const num = parseFloat(m[1]);
      if (!Number.isFinite(num) || num <= 0) return null;
      return Math.log(num);
    },
  },

  // ── CS: GCD ──────────────────────────────────────────
  {
    name: "cs_gcd",
    priority: 70,
    detect(text) {
      const t = normalizeText(text);
      return /(?:بزرگترین\s*مقسوم\s*علیه\s*مشترک|gcd|بمم|ب\.م\.م)/i.test(t);
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: LCM ──────────────────────────────────────────
  {
    name: "cs_lcm",
    priority: 69,
    detect(text) {
      const t = normalizeText(text);
      return /(?:کوچکترین\s*مضرب\s*مشترک|lcm|کمم|ک\.م\.م)/i.test(t);
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: LOOP COUNT ───────────────────────────────────
  {
    name: "cs_loop_count",
    priority: 68,
    detect(text) {
      const t = normalizeText(text);
      return (
        /range\s*\(\s*\d+/i.test(t) && /(?:تکرار|iteration|حلقه|loop)/i.test(t)
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: BINARY SEARCH ────────────────────────────────
  {
    name: "cs_binary_search",
    priority: 67,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:جستجوی\s*دودویی|binary\s*search)/i.test(t) &&
        /(?:تعداد|steps?|مرحله|مقایسه)/i.test(t)
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: BUBBLE SORT ──────────────────────────────────
  {
    name: "cs_bubble_sort",
    priority: 66,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:مرتب.?سازی\s*حبابی|bubble\s*sort)/i.test(t) &&
        /(?:مقایسه|comparison|swap)/i.test(t)
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── CS: POWER OF 2 ───────────────────────────────────
  {
    name: "cs_power_of_2",
    priority: 65,
    detect(text) {
      const t = normalizeText(text);
      return (
        /2\s*(?:\^|به\s*توان)\s*\d+/i.test(t) ||
        /(?:توان|power)\s*(?:دو|2)\b/i.test(t)
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: MEAN ────────────────────────────────
  {
    name: "stat_mean",
    priority: 63,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "mean";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: MEDIAN ──────────────────────────────
  {
    name: "stat_median",
    priority: 62,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "median";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: MODE ────────────────────────────────
  {
    name: "stat_mode",
    priority: 61,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "mode";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: VARIANCE POPULATION ────────────────
  {
    name: "stat_variance_population",
    priority: 60,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return (
        StatEngine.detectStatisticalMeasure(text) === "variance_population"
      );
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: VARIANCE SAMPLE ────────────────────
  {
    name: "stat_variance_sample",
    priority: 59,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "variance_sample";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: STD DEV POPULATION ─────────────────
  {
    name: "stat_stddev_population",
    priority: 58,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "stddev_population";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: STD DEV SAMPLE ─────────────────────
  {
    name: "stat_stddev_sample",
    priority: 57,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "stddev_sample";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: QUARTILES + IQR ────────────────────
  {
    name: "stat_quartile",
    priority: 56,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      const m = StatEngine.detectStatisticalMeasure(text);
      return m === "q1" || m === "q2" || m === "q3" || m === "iqr";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: PERCENTILE ──────────────────────────
  {
    name: "stat_percentile",
    priority: 55,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "percentile";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: CORRELATION ─────────────────────────
  {
    name: "stat_correlation",
    priority: 54,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "correlation";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: REGRESSION ──────────────────────────
  {
    name: "stat_regression",
    priority: 53,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      const m = StatEngine.detectStatisticalMeasure(text);
      return m === "regression_slope" || m === "regression_intercept";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: GROWTH RATE ─────────────────────────
  {
    name: "stat_growth_rate",
    priority: 52,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "growth_rate";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: RANGE ───────────────────────────────
  {
    name: "stat_range",
    priority: 51,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "range";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: SUM ─────────────────────────────────
  {
    name: "stat_sum",
    priority: 50,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "sum";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: COMBINATORICS ───────────────────────
  {
    name: "stat_combinatorics",
    priority: 49,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      const m = StatEngine.detectStatisticalMeasure(text);
      return m === "combination" || m === "permutation";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: Z-SCORE ─────────────────────────────
  {
    name: "stat_zscore",
    priority: 48,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "zscore";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── STATISTICAL: WEIGHTED MEAN ───────────────────────
  {
    name: "stat_weighted_mean",
    priority: 47,
    detect(text) {
      const StatEngine = require("./statisticalEngine");
      return StatEngine.detectStatisticalMeasure(text) === "weighted_mean";
    },
    compute(text) {
      const StatEngine = require("./statisticalEngine");
      const { computed } = StatEngine.computeStatisticalAnswer(text);
      return computed;
    },
  },

  // ── WEIGHTED AVERAGE (inline) ────────────────────────
  {
    name: "weighted_average",
    priority: 46,
    detect(text) {
      const t = normalizeText(text);
      return /میانگین\s*موزون|weighted\s*(?:average|mean)/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      const pairsMatch = t.match(
        /(?:مقادیر|values?)\s*[:：]?\s*([\d.,\s]+).*?(?:وزن|weight)\s*[:：]?\s*([\d.,\s]+)/i,
      );
      if (pairsMatch) {
        const vals = pairsMatch[1]
          .split(/[,\s]+/)
          .map(Number)
          .filter(Number.isFinite);
        const weights = pairsMatch[2]
          .split(/[,\s]+/)
          .map(Number)
          .filter(Number.isFinite);
        if (vals.length === weights.length && vals.length > 0) {
          const sumWV = vals.reduce((s, v, i) => s + v * weights[i], 0);
          const sumW = weights.reduce((s, w) => s + w, 0);
          return sumW > 0 ? sumWV / sumW : null;
        }
      }
      return null;
    },
  },

  // ── ARITHMETIC MEAN (inline) ─────────────────────────
  {
    name: "arithmetic_mean",
    priority: 43,
    detect(text) {
      const t = normalizeText(text);
      return /میانگین(?!\s*موزون)|(?:^|\s)mean(?!\s*absolute|\s*squared)|\barithmetic\s*mean\b|average/i.test(
        t,
      );
    },
    compute(text) {
      const nums = extractNumbers(text);
      if (nums.length < 2) return null;
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    },
  },

  // ── VARIANCE (inline) ────────────────────────────────
  {
    name: "variance",
    priority: 42,
    detect(text) {
      const t = normalizeText(text);
      return /واریانس|variance/i.test(t);
    },
    compute(text) {
      const nums = extractNumbers(text);
      if (nums.length < 2) return null;
      const m = nums.reduce((a, b) => a + b, 0) / nums.length;
      return nums.reduce((s, x) => s + (x - m) ** 2, 0) / nums.length;
    },
  },

  // ── STD DEV (inline) ─────────────────────────────────
  {
    name: "standard_deviation",
    priority: 41,
    detect(text) {
      const t = normalizeText(text);
      return /انحراف\s*معیار|standard\s*deviation|std\s*dev/i.test(t);
    },
    compute(text) {
      const nums = extractNumbers(text);
      if (nums.length < 2) return null;
      const m = nums.reduce((a, b) => a + b, 0) / nums.length;
      return Math.sqrt(
        nums.reduce((s, x) => s + (x - m) ** 2, 0) / nums.length,
      );
    },
  },

  // ── SPEED × TIME = DISTANCE ──────────────────────────
  {
    name: "speed_distance",
    priority: 40,
    detect(text) {
      const t = normalizeText(text);
      return (
        /سرعت|speed|velocity/i.test(t) &&
        /زمان|time/i.test(t) &&
        /مسافت|فاصله|distance/i.test(t)
      );
    },
    compute(text) {
      const t = normalizeText(text);
      const speedMatch = t.match(
        /(?:سرعت|speed|velocity)\s*(?:=|:)?\s*([\d.]+)/,
      );
      const timeMatch = t.match(/(?:زمان|time)\s*(?:=|:)?\s*([\d.]+)/);
      if (speedMatch && timeMatch) {
        return parseFloat(speedMatch[1]) * parseFloat(timeMatch[1]);
      }
      const nums = extractPositiveNumbers(text);
      if (nums.length < 2) return null;
      return nums[0] * nums[1];
    },
  },

  // ── PERCENTAGE ───────────────────────────────────────
  {
    name: "percentage",
    priority: 39,
    detect(text) {
      const t = normalizeText(text);
      return /%/.test(t) && /درصد|percent/i.test(t) && /از|of/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      const pctMatch = t.match(/([\d.]+)\s*%\s*(?:of|از)\s*([\d.,]+)/);
      if (pctMatch) {
        const pct = parseFloat(pctMatch[1]);
        const val = parseFloat(pctMatch[2].replace(/,/g, ""));
        if (Number.isFinite(pct) && Number.isFinite(val)) {
          return (pct / 100) * val;
        }
      }
      return null;
    },
  },

  // ── EARTH CIRCUMFERENCE ──────────────────────────────
  {
    name: "earth_circumference",
    priority: 38,
    detect(text) {
      const t = normalizeText(text);
      return /(?:زمین|earth)/i.test(t) && /(?:محیط|circumference)/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      const radiusMatch = t.match(
        /(?:شعاع|radius)\s*(?:زمین|earth)?\s*(?:=|:)?\s*([\d.,]+)/,
      );
      let radius = MATH_CONSTANTS.EARTH_RADIUS;
      if (radiusMatch) {
        const parsed = parseFloat(radiusMatch[1].replace(/,/g, ""));
        if (Number.isFinite(parsed) && parsed > 1000) radius = parsed;
      }
      const piMatch = t.match(/π\s*[=≈]\s*([\d.]+)/);
      const pi = piMatch ? parseFloat(piMatch[1]) : Math.PI;
      return 2 * pi * radius;
    },
  },

  // ── POWER / EXPONENT ─────────────────────────────────
  {
    name: "power",
    priority: 35,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:توان|power|exponent|به\s*توان|\^)/i.test(t) &&
        /(?:محاسبه|calculate|compute|مقدار|value)/i.test(t)
      );
    },
    compute(text) {
      const t = normalizeText(text);
      const powMatch =
        t.match(/([\d.]+)\s*\^\s*([\d.]+)/) ||
        t.match(/([\d.]+)\s*به\s*توان\s*([\d.]+)/);
      if (powMatch) {
        return Math.pow(parseFloat(powMatch[1]), parseFloat(powMatch[2]));
      }
      if (/e²|e\^2/i.test(t)) return Math.E * Math.E;
      if (/e³|e\^3/i.test(t)) return Math.E * Math.E * Math.E;
      return null;
    },
  },

  // ── SQUARE ROOT ──────────────────────────────────────
  {
    name: "square_root",
    priority: 34,
    detect(text) {
      const t = normalizeText(text);
      return /(?:جذر|√|square\s*root)/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      const rootMatch = t.match(/√\s*([\d.]+)/);
      if (rootMatch) return Math.sqrt(parseFloat(rootMatch[1]));
      const sqrtMatch = t.match(
        /(?:جذر|square\s*root)\s*(?:of|از)?\s*([\d.]+)/,
      );
      if (sqrtMatch) return Math.sqrt(parseFloat(sqrtMatch[1]));
      return null;
    },
  },

  // ── CUBE ROOT ────────────────────────────────────────
  {
    name: "cube_root",
    priority: 33,
    detect(text) {
      const t = normalizeText(text);
      return /جذر\s*مکعب|cube\s*root|∛/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      const m = t.match(
        /(?:∛|cube\s*root\s*(?:of|از)?|جذر\s*مکعب\s*(?:از)?)\s*([\d.]+)/i,
      );
      if (!m) return null;
      const n = parseFloat(m[1]);
      return n >= 0 ? Math.cbrt(n) : null;
    },
  },

  // ── UNIT CONVERSION: km → m ──────────────────────────
  {
    name: "unit_km_to_m",
    priority: 32,
    detect(text) {
      const t = normalizeText(text);
      return /کیلومتر.*متر|km.*(?:to|به|in)\s*m(?:eter)?s?/i.test(t);
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (!nums.length) return null;
      return nums[0] * 1000;
    },
  },

  {
    name: "unit_m_to_cm",
    priority: 31,
    detect(text) {
      const t = normalizeText(text);
      return (
        /متر.*سانتی|m(?:eter)?.*(?:to|به|in)\s*cm/i.test(t) &&
        !/مثلث|triangle|ساق|ضلع|متساوی|isosceles|قائم|right/i.test(t) &&
        /(?:تبدیل|convert|به\s*سانتی|to\s*cm)/i.test(t)
      );
    },
    compute(text) {
      const nums = extractPositiveNumbers(text);
      if (!nums.length) return null;
      return nums[0] * 100;
    },
  },

  // ── PROBABILITY ──────────────────────────────────────
  {
    name: "probability",
    priority: 30,
    detect(text) {
      const t = normalizeText(text);
      return /(?:احتمال|probability)/i.test(t);
    },
    compute(text) {
      const t = normalizeText(text);
      const favMatch = t.match(
        /(?:موارد\s*مطلوب|favorable)\s*[:=]?\s*([\d.]+)/,
      );
      const totalMatch = t.match(
        /(?:موارد\s*کل|کل\s*موارد|total)\s*[:=]?\s*([\d.]+)/,
      );
      if (favMatch && totalMatch) {
        const fav = parseFloat(favMatch[1]);
        const total = parseFloat(totalMatch[1]);
        if (total > 0) return fav / total;
      }
      const nums = extractPositiveNumbers(text);
      if (nums.length >= 2) {
        const [a, b] = nums;
        if (b > 0 && a <= b) return a / b;
      }
      return null;
    },
  },

  // ── SIMPLE ARITHMETIC ────────────────────────────────
  {
    name: "arithmetic",
    priority: 20,
    detect(text) {
      const t = normalizeText(text);
      return (
        /(?:محاسبه|calculate|compute|مقدار|what\s*is)/i.test(t) &&
        /[\d]+\s*[+\-*/]\s*[\d]+/.test(t)
      );
    },
    compute(text) {
      const t = normalizeText(text);
      const addMatch = t.match(/([\d.]+)\s*\+\s*([\d.]+)/);
      if (addMatch) return parseFloat(addMatch[1]) + parseFloat(addMatch[2]);
      const subMatch = t.match(/([\d.]+)\s*-\s*([\d.]+)/);
      if (subMatch) return parseFloat(subMatch[1]) - parseFloat(subMatch[2]);
      const mulMatch = t.match(/([\d.]+)\s*[*×]\s*([\d.]+)/);
      if (mulMatch) return parseFloat(mulMatch[1]) * parseFloat(mulMatch[2]);
      const divMatch = t.match(/([\d.]+)\s*[/÷]\s*([\d.]+)/);
      if (divMatch) {
        const divisor = parseFloat(divMatch[2]);
        return divisor !== 0 ? parseFloat(divMatch[1]) / divisor : null;
      }
      return null;
    },
  },
];

// Sort by priority descending
FORMULA_DETECTORS.sort((a, b) => b.priority - a.priority);

// ════════════════════════════════════════════════════════
// Core verification
// ════════════════════════════════════════════════════════

function computeExpectedAnswer(questionText) {
  if (!questionText || typeof questionText !== "string") {
    return { computed: null, formula: null };
  }

  for (const detector of FORMULA_DETECTORS) {
    try {
      if (detector.detect(questionText)) {
        const result = detector.compute(questionText);
        if (result !== null && Number.isFinite(result)) {
          console.log(
            `[MathVerifier] ✅ Formula "${detector.name}" computed: ${result}`,
          );
          return { computed: result, formula: detector.name };
        }
      }
    } catch (err) {
      console.warn(
        `[MathVerifier] Formula "${detector.name}" error:`,
        err.message,
      );
    }
  }

  return { computed: null, formula: null };
}

function computeTolerance(expected, formula) {
  if (!Number.isFinite(expected)) return 0;

  const absVal = Math.abs(expected);

  if (formula && (formula.startsWith("stat_") || formula.startsWith("cs_"))) {
    if (absVal === 0) return 1e-9;
    if (absVal < 0.01) return 1e-9;
    if (absVal < 1) return absVal * 1e-6;
    return Math.max(0.001, absVal * 1e-6);
  }

  if (formula === "stat_correlation" || formula === "pearson_correlation") {
    return 1e-9;
  }

  if (
    formula &&
    (formula.includes("array_address") ||
      formula.includes("tree_") ||
      formula.includes("graph_edges") ||
      formula.includes("stack_simulation") ||
      formula.includes("nested_loop") ||
      formula.includes("polynomial_tn") ||
      formula.includes("bigo_"))
  ) {
    return 0.5;
  }

  // ✅ NEW: logarithm tolerance
  if (formula && formula.includes("logarithm")) {
    return Math.max(0.0001, absVal * 0.001);
  }

  if (
    formula &&
    (formula.includes("circle") ||
      formula.includes("sphere") ||
      formula.includes("circumference") ||
      formula.includes("area"))
  ) {
    return Math.max(0.01, absVal * 0.0001);
  }

  if (absVal > 10000) return absVal * 0.0001;
  if (absVal > 100) return absVal * 0.001;
  if (absVal < 0.001) return absVal * 0.01;

  return Math.max(0.001, absVal * 0.0001);
}

// ════════════════════════════════════════════════════════
// Public verification API
// ════════════════════════════════════════════════════════

function verify(questionText, aiAnswer, givenTolerance = 0) {
  const aiNum = normalizeNumber(aiAnswer);

  if (aiNum === null) {
    return {
      valid: false,
      computed: null,
      aiAnswer: null,
      formula: null,
      tolerance: 0,
      diff: null,
      canVerify: false,
      reason: "AI answer is not a valid number",
    };
  }

  const { computed, formula } = computeExpectedAnswer(questionText);

  if (computed === null) {
    const domainCheck = validateDomainRange(questionText, aiNum);
    if (!domainCheck.valid) {
      return {
        valid: false,
        computed: null,
        aiAnswer: aiNum,
        formula: null,
        tolerance: givenTolerance,
        diff: null,
        canVerify: false,
        reason: `Domain check failed: ${domainCheck.reason}`,
      };
    }

    return {
      valid: true,
      computed: null,
      aiAnswer: aiNum,
      formula: null,
      tolerance: givenTolerance,
      diff: null,
      canVerify: false,
      reason: "Cannot verify by formula — domain checks passed",
    };
  }

  const tol = Math.max(givenTolerance, computeTolerance(computed, formula));
  const diff = Math.abs(computed - aiNum);
  const valid = diff <= tol;

  return {
    valid,
    computed,
    aiAnswer: aiNum,
    formula,
    tolerance: tol,
    diff,
    canVerify: true,
    reason: valid
      ? `Verified by formula "${formula}" (diff=${diff.toExponential(4)}, tol=${tol.toExponential(4)})`
      : `REJECTED by formula "${formula}": expected≈${computed}, got=${aiNum} (diff=${diff.toExponential(4)}, tol=${tol.toExponential(4)})`,
  };
}

function verifyAndCorrect(questionText, aiAnswer, givenTolerance = 0) {
  const verification = verify(questionText, aiAnswer, givenTolerance);

  if (verification.valid) {
    return {
      valid: true,
      finalAnswer: verification.aiAnswer,
      aiAnswer: verification.aiAnswer,
      corrected: false,
      verification,
    };
  }

  if (verification.canVerify && verification.computed !== null) {
    console.warn(
      `[MathVerifier] ⚠️ AI answer corrected: ${verification.aiAnswer} → ${verification.computed}`,
    );
    return {
      valid: true,
      finalAnswer: verification.computed,
      aiAnswer: verification.aiAnswer,
      corrected: true,
      verification,
    };
  }

  return {
    valid: false,
    finalAnswer: null,
    aiAnswer: verification.aiAnswer,
    corrected: false,
    verification,
  };
}

function batchVerify(items) {
  return items.map((item) => ({
    questionText: item.questionText?.slice(0, 80),
    ...verifyAndCorrect(item.questionText, item.answer, item.tolerance || 0),
  }));
}

module.exports = {
  normalizeNumber,
  areEquivalent,
  computeExpectedAnswer,
  computeTolerance,
  verify,
  verifyAndCorrect,
  batchVerify,
  validateDomainRange,
  MATH_CONSTANTS,
  FORMULA_DETECTORS,
  extractNumbers,
  extractPositiveNumbers,
  normalizeText,
};
