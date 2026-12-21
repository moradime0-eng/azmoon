"use strict";

const DIGIT_MAP = {
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
  "٫": ".", "،": ",",
};

function normalizeText(text) {
  return String(text || "")
    .replace(/[۰-۹٠-٩₀-₉٫،]/g, (ch) => DIGIT_MAP[ch] || ch)
    .replace(/×/g, "*")
    .replace(/−/g, "-")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/[\u200f\u200e]/g, "")
    .replace(/[أإٱآ]/g, "ا")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function _extractAllNumbers(text) {
  const normalized = normalizeText(text);
  const matches = normalized.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  if (!matches) return [];
  return matches.map(Number).filter(Number.isFinite);
}

function _extractPositiveNumbers(text) {
  return _extractAllNumbers(text).filter((n) => n >= 0);
}

function factorial(n) {
  if (!Number.isFinite(n) || n < 0 || n > 50) return null;
  if (n === 0 || n === 1) return 1;
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function permutations(n, r) {
  if (n < 0 || r < 0 || r > n) return null;
  let result = 1;
  for (let i = n; i > n - r; i--) result *= i;
  return result;
}

function combinations(n, r) {
  if (n < 0 || r < 0 || r > n) return null;
  if (r === 0 || r === n) return 1;
  r = Math.min(r, n - r);
  let result = 1;
  for (let i = 0; i < r; i++) {
    result = (result * (n - i)) / (i + 1);
  }
  return Math.round(result);
}

function fibonacciZeroIndexed(n) {
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  if (n === 0) return 0;
  if (n === 1) return 1;
  let a = 0;
  let b = 1;
  for (let i = 2; i <= n; i++) {
    [a, b] = [b, a + b];
  }
  return b;
}

function mean(data) {
  if (!data || data.length === 0) return null;
  return data.reduce((a, b) => a + b, 0) / data.length;
}

function median(data) {
  if (!data || data.length === 0) return null;
  const sorted = [...data].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function variancePopulation(data) {
  if (!data || data.length < 2) return null;
  const m = mean(data);
  return data.reduce((s, x) => s + (x - m) ** 2, 0) / data.length;
}

function stdDevPopulation(data) {
  const v = variancePopulation(data);
  return v !== null ? Math.sqrt(v) : null;
}

function _extractDataset(text) {
  const normalized = normalizeText(text);

  const seqMatch = normalized.match(
    /(?:به\s*ترتیب|ترتیب\s*زیر|respectively)\s*([^.!؟\n]{5,200})/i,
  );

  if (seqMatch?.[1]) {
    const raw = seqMatch[1]
      .replace(/،/g, " ")
      .replace(/\s+و\s+/g, " ");

    const nums = raw
      .split(/[\s,]+/)
      .map((s) => {
        const clean = s.replace(/[^0-9.]/g, "");
        return clean ? parseFloat(clean) : NaN;
      })
      .filter((n) => Number.isFinite(n) && n > 0);

    if (nums.length >= 2) {
      console.log(
        `[StatEngine] Extracted ${nums.length} nums from sequence: [${nums.slice(0, 6).join(", ")}]`,
      );
      return nums;
    }
  }

  const valMatch = normalized.match(
    /(?:داده.?ها|مقادیر|اعداد|data|values?)\s*[:：]?\s*([^.!؟\n]{3,200})/i,
  );

  if (valMatch?.[1]) {
    const nums = valMatch[1]
      .replace(/[،,]/g, " ")
      .split(/\s+/)
      .map((s) => parseFloat(s.replace(/[^0-9.]/g, "")))
      .filter((n) => Number.isFinite(n) && n > 0);

    if (nums.length >= 2) return nums;
  }

  const allNums = [...normalized.matchAll(/\b(\d+(?:\.\d+)?)\b/g)]
    .map((m) => parseFloat(m[1]))
    .filter((n) => Number.isFinite(n) && n >= 100);

  if (allNums.length >= 3) return allNums;

  // fallback
  const matches = normalized.match(/\d+(?:\.\d+)?/g);
  if (!matches) return [];
  return matches.map(Number).filter((n) => Number.isFinite(n) && n > 0);
}
function detectStatisticalMeasure(text) {
  const t = normalizeText(text);

  if (
    /(گراف کامل|complete graph|k[_\s]?\d+)/i.test(t) &&
    /(یال|edge)/i.test(t)
  ) {
    return "complete_graph_edges";
  }

  if (/(درخت|tree)/i.test(t) && /(یال|edge)/i.test(t)) {
    return "tree_edges";
  }

  if (
    /(هر دو|اشتراک|both|intersection)/i.test(t) &&
    /(کلاس|class|نفر|دانشجو)/i.test(t)
  ) {
    return "two_set_intersection";
  }

  if (
    /(a\(n\)\s*=\s*a\(n-1\)\s*\+\s*a\(n-2\)|a_n\s*=\s*a_\{?n-1\}?\s*\+\s*a_\{?n-2\}?)/i.test(t)
  ) {
    return "fibonacci_recurrence";
  }

  if (
    /(a\(n\)\s*=\s*\d+\s*\*\s*a\(n-1\)\s*[+-]\s*\d+|a_n\s*=\s*\d+\s*\*\s*a_\{?n-1\}?\s*[+-]\s*\d+)/i.test(t)
  ) {
    return "linear_recurrence_first_order";
  }

if (
  /(کمیته|group|committee|انتخاب|choose|select|تشکیل)/i.test(t) &&
  /(\d+)/.test(t) &&
  !/(?:mux|مالتی.?پلکسر|مولتی.?پلکسر|multiplexer|decoder|دیکدر|شمارنده|counter|حافظه|memory|کندل|فلیپ.?فلاپ|flip.?flop|gate|گیت)/i.test(t)
) {
  return "combination";
}

  if (
    /(جایگشت|permutation|arrange|ترتیب|چیدن|قفسه)/i.test(t) &&
    /(\d+)/.test(t)
  ) {
    return "permutation";
  }

  if (/میانگین|mean|average|متوسط/i.test(t)) return "mean";
  if (/میانه|median/i.test(t)) return "median";
  if (/انحراف\s*معیار|standard deviation/i.test(t)) return "stddev_population";
  if (/واریانس|variance/i.test(t)) return "variance_population";

  return null;
}

function _extractCompleteGraphN(text) {
  const t = normalizeText(text);

  const m1 = t.match(/k[_\s]?\(?(\d+)\)?/i);
  if (m1) return parseInt(m1[1], 10);

  const m2 = t.match(/گراف کامل با (\d+) راس/i);
  if (m2) return parseInt(m2[1], 10);

  return null;
}

function _extractTreeVertices(text) {
  const t = normalizeText(text);
  const m =
    t.match(/درخت.*?(\d+)\s*راس/i) ||
    t.match(/tree.*?(\d+)\s*(?:vertices|vertex)/i);

  if (m) return parseInt(m[1], 10);
  return null;
}

function _extractChooseNAndR(text) {
  const t = normalizeText(text);

  const patterns = [
    /از\s*(\d+)\s*(?:دانشجو|نفر|عضو|شیء|کتاب).{0,40}?(?:گروه|کمیته|committee|group)\s*(\d+)\s*نفر/i,
    /(?:گروه|کمیته|committee|group)\s*(\d+)\s*نفر.{0,40}?از\s*(\d+)/i,
    /از\s*(\d+)\s*(?:دانشجو|نفر|عضو).{0,40}?(\d+)\s*نفر.*?(?:انتخاب|select|choose|تشکیل)/i,
  ];

  for (const p of patterns) {
    const m = t.match(p);
    if (m) {
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      const n = Math.max(a, b);
      const r = Math.min(a, b);
      return { n, r };
    }
  }

  const nums = _extractPositiveNumbers(t);
  if (nums.length >= 2 && /(انتخاب|select|choose|کمیته|group|committee)/i.test(t)) {
    const n = Math.max(nums[0], nums[1]);
    const r = Math.min(nums[0], nums[1]);
    return { n, r };
  }

  return null;
}

function _extractPermutationInfo(text) {
  const t = normalizeText(text);

  const totalBooks =
    t.match(/(\d+)\s*(?:کتاب|شیء|عنصر|item|book)/i)?.[1] ?? null;
  const n = totalBooks ? parseInt(totalBooks, 10) : null;

  if (!n) return null;

  const adjacent = /(کنار هم|adjacent|together)/i.test(t);
  const specialMatch = t.match(/(\d+)\s*(?:کتاب|شیء|item|book)\s*(?:خاص|special)/i);
  const k = specialMatch ? parseInt(specialMatch[1], 10) : null;

  return { n, adjacent, k };
}

function _computePermutation(text) {
  const info = _extractPermutationInfo(text);
  if (!info) return null;

  if (info.adjacent && info.k && info.k >= 2 && info.k <= info.n) {
    const grouped = factorial(info.k);
    const arranged = factorial(info.n - info.k + 1);
    if (grouped === null || arranged === null) return null;
    return grouped * arranged;
  }

  return factorial(info.n);
}

function _computeCombination(text) {
  const pair = _extractChooseNAndR(text);
  if (!pair) return null;
  return combinations(pair.n, pair.r);
}

function _computeTwoSetIntersection(text) {
  const nums = _extractPositiveNumbers(text);
  if (nums.length < 3) return null;

  let [a, b, c] = nums.slice(0, 3);

  let total = a;
  let set1 = b;
  let set2 = c;

  if (!(total >= set1 && total >= set2)) {
    const sorted = [a, b, c].sort((x, y) => y - x);
    total = sorted[0];
    set1 = sorted[1];
    set2 = sorted[2];
  }

  const both = set1 + set2 - total;
  return both >= 0 ? both : null;
}

function _extractTargetAIndex(text) {
  const t = normalizeText(text);
  const matches = [...t.matchAll(/a\s*(?:\(|_)?\s*(\d+)\s*(?:\)|\b)/gi)]
    .map((m) => parseInt(m[1], 10))
    .filter(Number.isFinite);

  if (matches.length === 0) return null;
  return matches[matches.length - 1];
}

function _computeFibonacciLike(text) {
  const target = _extractTargetAIndex(text);
  if (!Number.isFinite(target)) return null;

  // a(1)=1, a(2)=1, a(n)=a(n-1)+a(n-2)
  // => fibonacci(target)
  return fibonacciZeroIndexed(target);
}

function _computeFirstOrderRecurrence(text) {
  const t = normalizeText(text);

  const coefMatch =
    t.match(/a\(n\)\s*=\s*(\d+)\s*\*\s*a\(n-1\)\s*([+-])\s*(\d+)/i) ||
    t.match(/a_n\s*=\s*(\d+)\s*\*\s*a_\{?n-1\}?\s*([+-])\s*(\d+)/i);

  if (!coefMatch) return null;

  const coef = parseInt(coefMatch[1], 10);
  const sign = coefMatch[2];
  const constant = parseInt(coefMatch[3], 10) * (sign === "-" ? -1 : 1);

  const initMatch =
    t.match(/a\((\d+)\)\s*=\s*(-?\d+)/i) ||
    t.match(/a_(\d+)\s*=\s*(-?\d+)/i);

  if (!initMatch) return null;

  const initIndex = parseInt(initMatch[1], 10);
  const initValue = parseInt(initMatch[2], 10);
  const target = _extractTargetAIndex(text);

  if (!Number.isFinite(target) || target < initIndex) return null;

  let current = initValue;
  for (let i = initIndex + 1; i <= target; i++) {
    current = coef * current + constant;
  }

  return current;
}

function computeStatisticalAnswer(questionText) {
  if (!questionText) {
    return { computed: null, formula: null, dataPoints: null };
  }

  const measure = detectStatisticalMeasure(questionText);
  if (!measure) {
    return { computed: null, formula: null, dataPoints: null };
  }

  let computed = null;
  let dataPoints = _extractAllNumbers(questionText);

  switch (measure) {
    case "complete_graph_edges": {
      const n = _extractCompleteGraphN(questionText);
      computed = Number.isFinite(n) ? (n * (n - 1)) / 2 : null;
      break;
    }

    case "tree_edges": {
      const n = _extractTreeVertices(questionText);
      computed = Number.isFinite(n) ? n - 1 : null;
      break;
    }

    case "two_set_intersection": {
      computed = _computeTwoSetIntersection(questionText);
      break;
    }

    case "fibonacci_recurrence": {
      computed = _computeFibonacciLike(questionText);
      break;
    }

    case "linear_recurrence_first_order": {
      computed = _computeFirstOrderRecurrence(questionText);
      break;
    }

    case "combination": {
      computed = _computeCombination(questionText);
      break;
    }

    case "permutation": {
      computed = _computePermutation(questionText);
      break;
    }

    case "mean": {
      const dataset = _extractDataset(questionText);
      dataPoints = dataset;
      computed = mean(dataset);
      break;
    }

    case "median": {
      const dataset = _extractDataset(questionText);
      dataPoints = dataset;
      computed = median(dataset);
      break;
    }

    case "variance_population": {
      const dataset = _extractDataset(questionText);
      dataPoints = dataset;
      computed = variancePopulation(dataset);
      break;
    }

    case "stddev_population": {
      const dataset = _extractDataset(questionText);
      dataPoints = dataset;
      computed = stdDevPopulation(dataset);
      break;
    }

    default:
      computed = null;
  }

  return {
    computed: Number.isFinite(computed) ? computed : null,
    formula: measure,
    dataPoints,
  };
}

module.exports = {
  normalizeText,
  factorial,
  permutations,
  combinations,
  mean,
  median,
  variancePopulation,
  stdDevPopulation,
  detectStatisticalMeasure,
  computeStatisticalAnswer,
};