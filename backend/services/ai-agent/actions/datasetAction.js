"use strict";

const mongoose = require("mongoose");
const path = require("path");

const Dataset = require("../../../models/Dataset");
const DatasetQuestion = require("../../../models/DatasetQuestion");
const TestBank = require("../../../models/TestBank");
const { downloadBuffer } = require("../../../utils/gridfs");
const XLSX = require("xlsx");
const MathVerifier = require("../../../utils/mathVerificationEngine");
const StatEngine = require("../../../utils/statisticalEngine");
const Formatter = require("../../../utils/datasetAnswerFormatter");

const ANSWER_FORMATS = DatasetQuestion.ANSWER_FORMATS || {
  INTEGER: "integer",
  DECIMAL: "decimal",
  FRACTION: "fraction",
  SCIENTIFIC: "scientific",
};

const DATASET_VERSIONS = DatasetQuestion.DATASET_VERSIONS || {
  STANDARD: "standard",
  EDUCATIONAL: "educational",
  PRECISE: "precise",
  APPROXIMATE: "approximate",
  SIMPLIFIED: "simplified",
  ADVANCED: "advanced",
};

const MAX_VERIFY_ATTEMPTS = 3;
const VERIFY_RETRY_DELAY_MS = 600;
const AI_BATCH_SIZE = 5;
const AI_BATCH_DELAY_MS = 400;
const BUCKET = "datasetFiles";

// ════════════════════════════════════════════════════════
// Digital Design formula engine
// ════════════════════════════════════════════════════════

function _computeDigitalDesign(questionText) {
  const t = String(questionText || "")
    .replace(/[۰-۹٠-٩]/g, (ch) => {
      const map = {
        "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
        "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
        "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
        "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
      };
      return map[ch] || ch;
    })
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  // ── Memory: K×8 format ─────────────────────────────
  // "256K × 8 بیتی" → 256×1024×8 bits → /8 = bytes
  {
    const memMatch =
      t.match(/(\d+(?:\.\d+)?)\s*([kmgKMG])\s*[×x\*]\s*(\d+)\s*(?:بیتی|bit)/i) ||
      t.match(/حافظه\s*(\d+(?:\.\d+)?)\s*([kmgKMG])\s*[×x\*]\s*(\d+)/i);

    if (memMatch) {
      const size = parseFloat(memMatch[1]);
      const unit = memMatch[2].toLowerCase();
      const bits = parseInt(memMatch[3], 10);
      const multiplier = { k: 1024, m: 1048576, g: 1073741824 }[unit] || 1;
      const totalBits = size * multiplier * bits;
      const totalBytes = totalBits / 8;

      if (/کیلوبایت|kilobyte|(?<!\d)kb(?!\d)/i.test(t)) return totalBytes / 1024;
      if (/مگابایت|megabyte|(?<!\d)mb(?!\d)/i.test(t)) return totalBytes / 1048576;
      return totalBytes;
    }
  }

  // ── Memory: pages × bytes per page ─────────────────
  // "16 صفحه و 128 بایت در هر صفحه" → 16 × 128 = 2048
  // "1000 صفحه داشته باشد و هر صفحه 1000 بایت" → 1000 × 1000
  {
    const pageByteMatch =
      t.match(
        /(\d+)\s*(?:صفحه|page).*?(\d+)\s*(?:بایت|byte)(?:\s*(?:در|per)\s*(?:هر\s*)?(?:صفحه|page))?/i,
      ) ||
      t.match(
        /(\d+)\s*(?:صفحه|page).*?(?:هر\s*صفحه|per\s*page)\s*(\d+)\s*(?:بایت|byte)/i,
      ) ||
      t.match(
        /(?:هر\s*صفحه|per\s*page)\s*(\d+)\s*(?:بایت|byte).*?(\d+)\s*(?:صفحه|page)/i,
      );

    if (pageByteMatch && /(?:ظرفیت|حجم|کل|total|capacity|چقدر)/i.test(t)) {
      let pages, bytesPerPage;

      // ترتیب: اول صفحه، بعد بایت
      if (
        t.indexOf(String(pageByteMatch[1])) <
        t.indexOf(String(pageByteMatch[2]))
      ) {
        pages = parseInt(pageByteMatch[1], 10);
        bytesPerPage = parseInt(pageByteMatch[2], 10);
      } else {
        pages = parseInt(pageByteMatch[2], 10);
        bytesPerPage = parseInt(pageByteMatch[1], 10);
      }

      if (
        Number.isFinite(pages) &&
        Number.isFinite(bytesPerPage) &&
        pages > 0 &&
        bytesPerPage > 0
      ) {
        const total = pages * bytesPerPage;
        console.log(
          `[DigitalDesign] Memory pages×bytes: ${pages} × ${bytesPerPage} = ${total}`,
        );
        return total;
      }
    }

    // حالت دوم: "1000 صفحه ... هر صفحه 1000 بایت"
    const fullPageMatch = t.match(
      /(\d+)\s*صفحه.*?هر\s*صفحه.*?(\d+)\s*بایت/i,
    );
    if (fullPageMatch && /(?:ظرفیت|حجم|کل|total|capacity|چقدر)/i.test(t)) {
      const pages = parseInt(fullPageMatch[1], 10);
      const bytesPerPage = parseInt(fullPageMatch[2], 10);
      if (Number.isFinite(pages) && Number.isFinite(bytesPerPage)) {
        const total = pages * bytesPerPage;
        console.log(
          `[DigitalDesign] Memory pages×bytes (v2): ${pages} × ${bytesPerPage} = ${total}`,
        );
        return total;
      }
    }
  }

  {
    const lengthPageMatch =
      t.match(/(\d+)\s*بایت\s*طول.*?(\d+)\s*صفحه/i) ||
      t.match(/(\d+)\s*(?:بایت|byte).*?(\d+)\s*(?:صفحه|page)/i);

    if (
      lengthPageMatch &&
      /(?:ظرفیت|حجم|کل|total|capacity|چقدر)/i.test(t) &&
      // ✅ مطمئن شو سوال درباره حافظه کل است
      !/هر\s*صفحه.*?بایت/i.test(t) // این حالت قبلاً handle شد
    ) {
      const bytesPerPage = parseInt(lengthPageMatch[1], 10);
      const pages = parseInt(lengthPageMatch[2], 10);
      if (
        Number.isFinite(bytesPerPage) &&
        Number.isFinite(pages) &&
        bytesPerPage > 0 &&
        pages > 0
      ) {
        const total = bytesPerPage * pages;
        console.log(
          `[DigitalDesign] Memory length×pages: ${bytesPerPage} × ${pages} = ${total}`,
        );
        return total;
      }
    }
  }

  // ── Memory: address lines ─────────────────────────
  // "12 خط آدرس" → 2^12 addresses
  {
    const addrMatch =
      t.match(/(\d+)\s*خط\s*آدرس/i) ||
      t.match(/(\d+)\s*address\s*(?:line|bit)/i);

    if (addrMatch && /حافظه|memory/i.test(t)) {
      const n = parseInt(addrMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 32) {
        const addresses = Math.pow(2, n);

        const byteMatch =
          t.match(/×\s*(\d+)\s*(?:byte|بایت)/i) ||
          t.match(/(\d+)\s*(?:بایت|byte)(?!\s*(?:در|per))/i);

        if (byteMatch && /ظرفیت|capacity/i.test(t)) {
          const bytesPerAddr = parseInt(byteMatch[1], 10);
          if (bytesPerAddr > 0) {
            const total = addresses * bytesPerAddr;
            console.log(
              `[DigitalDesign] Memory addr: 2^${n}×${bytesPerAddr} = ${total}`,
            );
            return total;
          }
        }

        if (/تعداد\s*(?:آدرس|خانه)|number\s*of\s*address/i.test(t)) {
          return addresses;
        }

        return addresses;
      }
    }
  }

  // ── Counter states/cycles ─────────────────────────
  {
    const counterMatch =
      t.match(/شمارنده\s*(\d+)\s*(?:بیتی|بیت)/i) ||
      t.match(/(\d+)\s*(?:بیتی|بیت)\s*(?:شمارنده|کانتر|counter)/i) ||
      t.match(/(\d+)\s*-?\s*bit\s*counter/i) ||
      t.match(/کانتر\s*(\d+)\s*(?:بیتی|بیت)/i);

    if (
      counterMatch &&
      /(?:حالت|state|تعداد\s*حالت|دوره|period|سیکل|cycle|چرخه)/i.test(t)
    ) {
      const n = parseInt(counterMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 32) {
        const result = Math.pow(2, n);
        console.log(`[DigitalDesign] Counter ${n}-bit: ${result} states`);
        return result;
      }
    }
  }

  // ── Register/Counter by bytes ─────────────────────
  // "8 بایت کندل‌ساز" یا "n بایت رجیستر" → 2^(n×8) حالت
  {
    const regByteMatch =
      t.match(
        /(\d+)\s*(?:بایت|byte)\s*(?:کندل.?ساز|رجیستر|register|counter|شمارنده)/i,
      ) ||
      t.match(
        /(?:کندل.?ساز|رجیستر|register|counter|شمارنده)\s*(\d+)\s*(?:بایت|byte)/i,
      );

    if (regByteMatch && /(?:حالت|state|تعداد)/i.test(t)) {
      const bytes = parseInt(regByteMatch[1], 10);
      if (Number.isFinite(bytes) && bytes > 0 && bytes <= 8) {
        const states = Math.pow(2, bytes * 8);
        console.log(
          `[DigitalDesign] Register ${bytes} bytes: ${states} states (2^${bytes * 8})`,
        );
        return states;
      }
    }
  }

  // ── Flip-flop states ──────────────────────────────
  {
    const ffMatch =
      t.match(/(\d+)\s*(?:فلیپ.?فلاپ|flip.?flop|فلپ.?فلپ)/i) ||
      t.match(/(?:فلیپ.?فلاپ|flip.?flop|فلپ.?فلپ)\s*(\d+)/i);

    if (ffMatch && /(?:حالت|state|تعداد)/i.test(t)) {
      const n = parseInt(ffMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 32) {
        const result = Math.pow(2, n);
        console.log(`[DigitalDesign] FF ${n}: ${result} states`);
        return result;
      }
    }
  }

  // ── State table rows ──────────────────────────────
  // "n فلیپ‌فلاپ و m ورودی" → 2^(n+m) rows
  {
    const stateMatch = t.match(
      /(\d+)\s*(?:فلیپ.?فلاپ|flip.?flop).*?(\d+)\s*ورودی/i,
    );
    if (
      stateMatch &&
      /(?:ردیف|row|جدول\s*وضعیت|state\s*table)/i.test(t)
    ) {
      const ff = parseInt(stateMatch[1], 10);
      const inp = parseInt(stateMatch[2], 10);
      if (Number.isFinite(ff) && Number.isFinite(inp)) {
        const result = Math.pow(2, ff + inp);
        console.log(
          `[DigitalDesign] State table: 2^(${ff}+${inp}) = ${result} rows`,
        );
        return result;
      }
    }
  }

  // ── Input combinations ─────────────────────────────
  // "n ورودی → 2^n ترکیب"
  {
    const inputMatch =
      t.match(/(\d+)\s*ورودی/i) ||
      t.match(/(\d+)\s*input/i);

    if (
      inputMatch &&
      /(?:ترکیب|combination|حالت|state)/i.test(t) &&
      !/ گیت| gate/i.test(t) &&
      !/(?:mux|مالتی.?پلکسر|مولتی.?پلکسر|multiplexer|decoder|دیکدر)/i.test(t)
    ) {
      const n = parseInt(inputMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 20) {
        const result = Math.pow(2, n);
        console.log(
          `[DigitalDesign] Input combinations: 2^${n} = ${result}`,
        );
        return result;
      }
    }
  }

  // ── K-map cells ────────────────────────────────────
  {
    const kmapMatch =
      t.match(/(?:k.?map|کارنو|نقشه\s*کارنو).*?(\d+)\s*متغیر/i) ||
      t.match(/(\d+)\s*متغیر.*?(?:k.?map|کارنو)/i);

    if (kmapMatch && /(?:سلول|cell|خانه)/i.test(t)) {
      const n = parseInt(kmapMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 10) {
        const result = Math.pow(2, n);
        console.log(
          `[DigitalDesign] K-map ${n} variables: ${result} cells`,
        );
        return result;
      }
    }
  }

  // ── MUX select lines ──────────────────────────────
  // ✅ FIX: pattern دقیق‌تر + پشتیبانی از MUX غیر توان 2
  {
    const muxMatch =
      t.match(
        /(?:mux|مالتی.?پلکسر|مولتی.?پلکسر|multiplexer)\s*(\d+)\s*(?:به|to|:)\s*1(?!\d)/i,
      ) ||
      // "16-به-1 MUX"
      t.match(
        /(\d+)\s*[-‐]?\s*(?:به|to)\s*[-‐]?\s*1\s*(?:mux|مالتی.?پلکسر|مولتی.?پلکسر|multiplexer)/i,
      ) ||
      // "یک 4-به-1 MUX"
      t.match(
        /(?:یک|a|an)?\s*(\d+)\s*-\s*(?:به|to)\s*-\s*1\s*(?:mux|multiplexer)/i,
      );

    if (
      muxMatch &&
      /(?:انتخاب|select|selector|خط\s*انتخاب|select\s*line|کلید|تایی\s*کلید)/i.test(t)
    ) {
      const n = parseInt(muxMatch[1], 10);
      if (Number.isFinite(n) && n > 1) {
        const log = Math.log2(n);

        if (Number.isInteger(log) && log > 0) {
          // ✅ توان 2 — دقیق
          console.log(
            `[DigitalDesign] MUX ${n}-to-1: ${log} select lines`,
          );
          return log;
        } else {
          const ceilLog = Math.ceil(Math.log2(n));
          console.log(
            `[DigitalDesign] MUX ${n}-to-1 (non-power-of-2): ceil(log2)=${ceilLog} select lines`,
          );
          return ceilLog;
        }
      }
    }
  }

  // ── Decoder ────────────────────────────────────────
  {
    const decoderMatch = t.match(
      /(?:دیکدر|decoder|رمزگشا)\s*(\d+)\s*(?:به|to)\s*(\d+)/i,
    );
    if (decoderMatch) {
      if (/(?:خروجی\s*فعال|active\s*output)/i.test(t)) {
        console.log(`[DigitalDesign] Decoder active output: 1`);
        return 1;
      }
      if (/(?:تعداد\s*خروجی|number\s*of\s*output)/i.test(t)) {
        const outputs = parseInt(decoderMatch[2], 10);
        console.log(`[DigitalDesign] Decoder outputs: ${outputs}`);
        return outputs;
      }
      // ✅ FIX: تعداد input lines decoder n-to-m → n input lines
      if (/(?:خط\s*ورودی|input\s*line)/i.test(t)) {
        const inputs = parseInt(decoderMatch[1], 10);
        console.log(`[DigitalDesign] Decoder input lines: ${inputs}`);
        return inputs;
      }
    }
  }

  // ── Encoder ────────────────────────────────────────
  // encoder 2^n-to-n: n output lines
  {
    const encoderMatch = t.match(
      /(?:کدگذار|encoder)\s*(\d+)\s*(?:به|to)\s*(\d+)/i,
    );
    if (encoderMatch) {
      if (/(?:خروجی|output)/i.test(t)) {
        const outputs = parseInt(encoderMatch[2], 10);
        console.log(`[DigitalDesign] Encoder outputs: ${outputs}`);
        return outputs;
      }
      if (/(?:ورودی|input)/i.test(t)) {
        const inputs = parseInt(encoderMatch[1], 10);
        console.log(`[DigitalDesign] Encoder inputs: ${inputs}`);
        return inputs;
      }
    }
  }

  // ── Shift register ────────────────────────────────
  {
    const shiftMatch = t.match(
      /(?:رجیستر\s*شیفتی|shift\s*register).*?(\d+)\s*(?:بیتی|بیت)/i,
    );
    if (
      shiftMatch &&
      /(?:شیفت|shift).*?(?:ورودی\s*سری\s*1|serial\s*input\s*1)/i.test(t)
    ) {
      const n = parseInt(shiftMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 32) {
        const result = Math.pow(2, n) - 1;
        console.log(
          `[DigitalDesign] Shift register ${n}-bit all-1s: ${result}`,
        );
        return result;
      }
    }
  }

  // ── Full Adder binary sum ─────────────────────────
  // "عدد دودویی A + عدد دودویی B" → decimal sum
  {
    const binaryNums = t.match(/\b([01]{4,16})\b/g);
    if (
      binaryNums &&
      binaryNums.length >= 2 &&
      /(?:جمع|add|sum|plus)/i.test(t) &&
      /(?:دودویی|binary|باینری)/i.test(t)
    ) {
      const a = parseInt(binaryNums[0], 2);
      const b = parseInt(binaryNums[1], 2);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        const sum = a + b;
        if (/(?:دسیمال|decimal|ده.?دهی)/i.test(t)) {
          console.log(
            `[DigitalDesign] Binary sum: ${binaryNums[0]} + ${binaryNums[1]} = ${sum}`,
          );
          return sum;
        }
      }
    }
  }

  // ── Binary to Decimal ─────────────────────────────
  // "عدد دودویی 1011 را به دهدهی تبدیل کن" → 11
  {
    const binToDec = t.match(/(?:دودویی|binary|باینری)\s*([01]{2,16})\b/i);
    if (
      binToDec &&
      /(?:به\s*دسیمال|به\s*دهدهی|to\s*decimal|به\s*عدد\s*ده)/i.test(t)
    ) {
      const val = parseInt(binToDec[1], 2);
      if (Number.isFinite(val)) {
        console.log(
          `[DigitalDesign] Binary to decimal: ${binToDec[1]} = ${val}`,
        );
        return val;
      }
    }
  }

  // ── 8-bit max value ────────────────────────────────
  // "8 بیتی بدون علامت → بیشینه = 255"
  {
    const maxValMatch = t.match(
      /(\d+)\s*(?:بیتی|بیت|bit)\s*(?:بدون\s*علامت|unsigned)/i,
    );
    if (
      maxValMatch &&
      /(?:بیشینه|ماکزیمم|حداکثر|maximum|max)/i.test(t)
    ) {
      const bits = parseInt(maxValMatch[1], 10);
      if (Number.isFinite(bits) && bits > 0 && bits <= 32) {
        const maxVal = Math.pow(2, bits) - 1;
        console.log(
          `[DigitalDesign] ${bits}-bit unsigned max: ${maxVal}`,
        );
        return maxVal;
      }
    }
  }

  // ── Clock cycles for counter ──────────────────────
  // "شمارنده 4 بیتی یک دور کامل = 2^4 = 16 چرخه"
  {
    const cycleMatch =
      t.match(/(\d+)\s*(?:بیتی|بیت)\s*(?:شمارنده|کانتر|counter)/i) ||
      t.match(/(?:شمارنده|کانتر|counter)\s*(\d+)\s*(?:بیتی|بیت)/i);

    if (
      cycleMatch &&
      /(?:یک\s*دور\s*کامل|full\s*cycle|one\s*complete|چرخه\s*کلاک|clock\s*cycle)/i.test(
        t,
      )
    ) {
      const n = parseInt(cycleMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 32) {
        const cycles = Math.pow(2, n);
        console.log(
          `[DigitalDesign] Counter ${n}-bit full cycle: ${cycles} clock cycles`,
        );
        return cycles;
      }
    }
  }

  // ── XOR from NAND ─────────────────────────────────
  {
    if (
      /xor/i.test(t) &&
      /nand/i.test(t) &&
      /(?:تعداد|number|چند)/i.test(t)
    ) {
      console.log(`[DigitalDesign] XOR from NAND: 4 gates`);
      return 4;
    }
  }

  // ── D Flip-Flop output ────────────────────────────
  // "D=1, rising edge → Q=1"
  {
    if (/(?:فلیپ.?فلاپ\s*d|flip.?flop\s*d|d\s*flip.?flop)/i.test(t)) {
      const dMatch = t.match(/d\s*=\s*([01])/i);
      if (dMatch && /(?:خروجی|output|q\s*=?|چه\s*می.?شود)/i.test(t)) {
        const val = parseInt(dMatch[1], 10);
        console.log(`[DigitalDesign] D FF output: D=${val} → Q=${val}`);
        return val;
      }
    }
  }

  // ── Truth table rows ──────────────────────────────
  // "جدول حقیقت با n ورودی → 2^n ردیف"
  {
    const ttMatch = t.match(
      /(?:جدول\s*حقیقت|truth\s*table).*?(\d+)\s*(?:ورودی|input)/i,
    );
    if (ttMatch && /(?:ردیف|row|تعداد)/i.test(t)) {
      const n = parseInt(ttMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 20) {
        const rows = Math.pow(2, n);
        console.log(
          `[DigitalDesign] Truth table ${n} inputs: ${rows} rows`,
        );
        return rows;
      }
    }
  }

  // ── ROM/RAM address space ─────────────────────────
  // "ROM با 12 بیت آدرس → 2^12 = 4096 locations"
  {
    const romMatch = t.match(
      /(?:rom|ram|eprom|eeprom)\s*.*?(\d+)\s*(?:بیت|bit)\s*آدرس/i,
    );
    if (romMatch && /(?:تعداد|ظرفیت|capacity|location)/i.test(t)) {
      const bits = parseInt(romMatch[1], 10);
      if (Number.isFinite(bits) && bits > 0 && bits <= 32) {
        const locations = Math.pow(2, bits);
        console.log(
          `[DigitalDesign] ROM/RAM ${bits}-bit addr: ${locations} locations`,
        );
        return locations;
      }
    }
  }

  // هیچ pattern match نشد
  return null;
}

// ════════════════════════════════════════════════════════
// JSON extractor (handles thinking models)
// ════════════════════════════════════════════════════════

function _extractJSONFromAIResponse(raw) {
  if (!raw || typeof raw !== "string") return null;

  const text = raw.trim();

  try { return JSON.parse(text); } catch (_) {}

  try {
    const codeMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (codeMatch) return JSON.parse(codeMatch[1].trim());
  } catch (_) {}

  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) return JSON.parse(jsonMatch[0]);
  } catch (_) {}

  try {
    const allMatches = [...text.matchAll(/\{[\s\S]*?\}/g)];
    for (const m of allMatches.reverse()) {
      try {
        const candidate = JSON.parse(m[0]);
        if (candidate.answers || candidate.numericalAnswer !== undefined) {
          return candidate;
        }
      } catch (_) {}
    }
  } catch (_) {}

  return null;
}

function _extractNumberFromThinkingText(rawText) {
  if (!rawText) return null;

  const text = String(rawText).trim();

  const answerPatterns = [
    /(?:answer\s*(?:is|=)\s*|result\s*(?:is|=)\s*|equals?\s*|=\s*)(\d+(?:\.\d+)?)\s*(?:bytes?|bits?|states?|cycles?|gates?|lines?|خروجی|بایت|حالت|سیکل|گیت)?\s*\.?\s*$/im,
    /(?:so\s+(?:the\s+)?answer|therefore|thus|hence)\s*(?:is|=)?\s*(\d+(?:\.\d+)?)/im,
    /(\d+(?:\.\d+)?)\s*(?:bytes?|bits?|states?|cycles?|gates?|select\s*lines?)\s*\.?\s*$/im,
    /(?:total\s+(?:is|=)|sum\s+(?:is|=))\s*(\d+(?:\.\d+)?)/im,
    /(?:پاسخ|جواب|نتیجه)\s*(?:است|=|:)\s*(\d+(?:\.\d+)?)/i,
  ];

  for (const pattern of answerPatterns) {
    const m = text.match(pattern);
    if (m?.[1]) {
      const n = parseFloat(m[1]);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }

  const allNumbers = text.match(/\b(\d+(?:\.\d+)?)\b/g);
  if (allNumbers && allNumbers.length > 0) {
    const last = parseFloat(allNumbers[allNumbers.length - 1]);
    if (Number.isFinite(last) && last > 0 && last < 1e12) return last;
  }

  return null;
}

// ════════════════════════════════════════════════════════
// Config resolver
// ════════════════════════════════════════════════════════

async function _resolveEffectiveDatasetConfig(testBankId, params) {
  try {
    const bankObjectId = new mongoose.Types.ObjectId(String(testBankId));
    const existingDatasetCount = await Dataset.countDocuments({
      testBankId: bankObjectId,
    });

    console.log(
      `[DatasetAction] Existing datasets for bank ${String(testBankId).slice(-6)}: ${existingDatasetCount}`,
    );

    const resolved = Formatter.resolveDatasetConfig(
      {
        version: params.version,
        defaultPrecision: params.defaultPrecision,
        defaultTolerance: params.defaultTolerance,
        defaultAnswerFormat: params.defaultAnswerFormat,
        defaultNumeralSystem: params.defaultNumeralSystem,
        generationInstructions: params.generationInstructions || "",
      },
      { datasetOrdinal: existingDatasetCount },
    );

    console.log(
      `[DatasetAction] Resolved config for dataset #${existingDatasetCount + 1}:`,
      {
        version: resolved.config.version,
        precision: resolved.config.defaultPrecision,
        format: resolved.config.defaultAnswerFormat,
        numeralSystem: resolved.config.defaultNumeralSystem,
        autoProfile: resolved.meta.autoProfile,
        profileKey: resolved.meta.profileKey,
      },
    );

    return resolved;
  } catch (err) {
    console.warn("[DatasetAction] _resolveEffectiveDatasetConfig error:", err.message);
    return Formatter.resolveDatasetConfig(
      {
        version: params.version || "standard",
        defaultPrecision: params.defaultPrecision ?? null,
        defaultTolerance: params.defaultTolerance ?? 0,
        defaultAnswerFormat: params.defaultAnswerFormat || "decimal",
        defaultNumeralSystem: params.defaultNumeralSystem || "latin",
        generationInstructions: params.generationInstructions || "",
      },
      { datasetOrdinal: 0 },
    );
  }
}

// ════════════════════════════════════════════════════════
// Excel Parser
// ════════════════════════════════════════════════════════

async function parseExcelFile(buffer, originalName) {
  try {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheetNames = workbook.SheetNames;
    const sheets = [];

    for (const sheetName of sheetNames) {
      const worksheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
      const headers = jsonData.length > 0 ? Object.keys(jsonData[0]) : [];
      sheets.push({
        name: sheetName,
        rowCount: jsonData.length,
        columnCount: headers.length,
        headers,
        sampleRows: jsonData.slice(0, 5),
      });
    }

    return {
      originalName,
      sheetCount: sheetNames.length,
      sheetNames,
      sheets,
      totalRows: sheets.reduce((s, sh) => s + sh.rowCount, 0),
      totalColumns:
        sheets.length > 0 ? Math.max(...sheets.map((s) => s.columnCount)) : 0,
    };
  } catch (err) {
    console.error("[parseExcelFile] Error:", err.message);
    return {
      originalName,
      sheetCount: 0,
      sheetNames: [],
      sheets: [],
      totalRows: 0,
      totalColumns: 0,
    };
  }
}

// ════════════════════════════════════════════════════════
// Backend-First Computation
// ════════════════════════════════════════════════════════

function _computeWithBackend(question, datasetConfig = {}) {
  const { questionText } = question;

  // ✅ تشخیص سوالات دیجیتال — برای جلوگیری از false positive در StatEngine
  const isDigitalTopic =
    /(?:mux|مالتی.?پلکسر|مولتی.?پلکسر|multiplexer|decoder|دیکدر|رمزگشا|شمارنده|counter|کانتر|حافظه|memory|فلیپ.?فلاپ|flip.?flop|فلپ.?فلپ|کندل|gate|گیت|بیت|bit|register|رجیستر|latch|لچ|encoder|کدگذار|adder|جمع.?کننده|k.?map|کارنو|verilog|hdl|fpga|clk|clock|کلاک|rom|ram|sram|dram|cache|کش)/i.test(
      questionText,
    );

  // ── Helper: precision applier ────────────────────────
  function _applyPrecisionToResult(rawValue, datasetConfig) {
    const versionConfig = Formatter.getVersionConfig(datasetConfig.version);
    const precision =
      datasetConfig.defaultPrecision !== undefined &&
      datasetConfig.defaultPrecision !== null
        ? datasetConfig.defaultPrecision
        : versionConfig.precision;

    let finalValue = rawValue;
    if (precision !== null && Number.isFinite(precision)) {
      finalValue = Formatter.applyPrecision(finalValue, precision);
    }

    return finalValue;
  }

  // ── 1. Digital Design engine ─────────────────────────
  try {
    const ddResult = _computeDigitalDesign(questionText);
    if (ddResult !== null && Number.isFinite(ddResult)) {
      const finalValue = _applyPrecisionToResult(ddResult, datasetConfig);

      console.log(
        `[DatasetAction] ✅ DigitalDesign Q${String(question._id).slice(-6)}: ` +
          `${finalValue} (raw: ${ddResult})`,
      );

      return {
        computed: finalValue,
        rawComputed: ddResult,
        formula: "digital_design",
        source: "backend_digital_design",
      };
    }
  } catch (err) {
    console.warn(
      `[DatasetAction] DigitalDesign error Q${String(question._id).slice(-6)}:`,
      err.message,
    );
  }

  // ── 2. Statistical engine ─────────────────────────────
  if (isDigitalTopic) {
    console.log(
      `[DatasetAction] ⏭️ StatEngine skipped (digital topic) Q${String(question._id).slice(-6)}`,
    );
  } else {
    try {
      const statResult = StatEngine.computeStatisticalAnswer(questionText);
      if (statResult.computed !== null && Number.isFinite(statResult.computed)) {
        const finalValue = _applyPrecisionToResult(
          statResult.computed,
          datasetConfig,
        );

        console.log(
          `[DatasetAction] ✅ StatEngine Q${String(question._id).slice(-6)}: ` +
            `${finalValue} via "${statResult.formula}" (raw: ${statResult.computed})`,
        );

        return {
          computed: finalValue,
          rawComputed: statResult.computed,
          formula: statResult.formula,
          source: "backend_statistical",
        };
      }
    } catch (err) {
      console.warn(
        `[DatasetAction] StatEngine error Q${String(question._id).slice(-6)}:`,
        err.message,
      );
    }
  }

  // ── 3. Math verifier ──────────────────────────────────

  try {
    const mathResult = MathVerifier.computeExpectedAnswer(questionText);

    if (mathResult.computed !== null && Number.isFinite(mathResult.computed)) {
      const isAmbiguousForDigital =
        isDigitalTopic &&
        mathResult.formula &&
        [
          "arithmetic",
          "stat_mean",
          "stat_sum",
          "stat_range",
          "percentage",
          "weighted_average",
          "arithmetic_mean",
          "variance",
          "standard_deviation",
        ].includes(mathResult.formula);

      if (isAmbiguousForDigital) {
        console.log(
          `[DatasetAction] ⏭️ MathVerifier result skipped (ambiguous formula "${mathResult.formula}" for digital topic) ` +
            `Q${String(question._id).slice(-6)}`,
        );
      } else {
        const finalValue = _applyPrecisionToResult(
          mathResult.computed,
          datasetConfig,
        );

        console.log(
          `[DatasetAction] ✅ MathVerifier Q${String(question._id).slice(-6)}: ` +
            `${finalValue} via "${mathResult.formula}" (raw: ${mathResult.computed})`,
        );

        return {
          computed: finalValue,
          rawComputed: mathResult.computed,
          formula: mathResult.formula,
          source: "backend_math",
        };
      }
    }
  } catch (err) {
    console.warn(
      `[DatasetAction] MathVerifier error Q${String(question._id).slice(-6)}:`,
      err.message,
    );
  }

  // ── هیچ backend نتوانست حل کند → AI لازم است ──────────
  if (isDigitalTopic) {
    console.log(
      `[DatasetAction] ℹ️ No backend solution for digital Q${String(question._id).slice(-6)} ` +
        `— will use AI`,
    );
  }

  return { computed: null, rawComputed: null, formula: null, source: "none" };
}
// ════════════════════════════════════════════════════════
// AI Batch
// ════════════════════════════════════════════════════════

async function _askAIBatch(questions, params, isFa, datasetConfig) {
  const { chatCompletionText } = require("../../ai/openRouterClient");

  const version = datasetConfig.version || "standard";

  const questionsForAI = questions.map((q, i) => ({
    id: String(q._id),
    index: i + 1,
    question: q.questionText,
    questionType: q.questionType,
  }));

  const systemMsg = [
    "You are a JSON calculator. OUTPUT ONLY RAW JSON.",
    "⚠️ CRITICAL: Your response must start with { and end with }",
    "⚠️ NO thinking. NO explanation. NO markdown. JUST JSON.",
    `Dataset version: ${version}`,
    'Required: {"answers":[{"id":"...","numericalAnswer":<number>}]}',
  ].join(" ");

  const userMsg = [
    "Return ONLY this JSON structure. Nothing else:",
    '{"answers":[{"id":"<id>","numericalAnswer":<number>,"tolerance":0,"precision":6}]}',
    "",
    "Questions to solve:",
    JSON.stringify(questionsForAI, null, 2),
    "",
    "RESPOND WITH JSON ONLY. Start with {",
  ].join("\n");

  try {
    const raw = await chatCompletionText(
      [
        { role: "system", content: systemMsg },
        { role: "user", content: userMsg },
      ],
      {
        maxTokens: 2048,
        temperature: 0.0,
        ...(params.model ? { model: params.model } : {}),
      },
    );

    const parsed = _extractJSONFromAIResponse(raw);

    if (!parsed || !Array.isArray(parsed.answers)) {
      console.error("[DatasetAction] Batch AI: no valid JSON. Preview:", raw.slice(0, 150));
      return new Map();
    }

    const resultMap = new Map();
    for (const a of parsed.answers || []) {
      if (!a || !a.id) continue;
      const val = MathVerifier.normalizeNumber(
        a?.numericalAnswer ?? a?.answer ?? a?.value ?? null,
      );
      if (val !== null && Number.isFinite(val)) {
        resultMap.set(String(a.id), {
          numericalAnswer: val,
          tolerance: a.tolerance ?? null,
          precision: a.precision ?? null,
        });
      }
    }

    return resultMap;
  } catch (err) {
    console.error("[DatasetAction] Batch AI call failed:", err.message);
    return new Map();
  }
}

async function _askAIForAnswer(question, params, isFa, attempt, datasetConfig) {
  const { chatCompletionText } = require("../../ai/openRouterClient");

  const versionConfig = Formatter.getVersionConfig(datasetConfig.version);
  const version = datasetConfig.version || "standard";

  const retryNote =
    attempt > 1 ? `\n⚠️ Attempt ${attempt}: ONLY return JSON. No explanation.` : "";

  const systemMsg = [
    "You are a JSON calculator.",
    '⚠️ RESPOND ONLY WITH JSON: {"numericalAnswer": <number>}',
    '⚠️ NO thinking. NO explanation. JUST {"numericalAnswer": <number>}',
    `Version: ${version}. ${versionConfig.aiInstruction}`,
  ].join(" ");

  const userMsg = [
    "Solve this and return JSON only:",
    "",
    question.questionText,
    retryNote,
    "",
    'Return: {"numericalAnswer": <number>, "tolerance": 0, "precision": 2}',
  ].join("\n");

  const raw = await chatCompletionText(
    [
      { role: "system", content: systemMsg },
      { role: "user", content: userMsg },
    ],
    {
      maxTokens: 512,
      temperature: 0.0,
      ...(params.model ? { model: params.model } : {}),
    },
  );

  const parsed = _extractJSONFromAIResponse(raw);

  if (parsed) {
    const val = MathVerifier.normalizeNumber(
      parsed?.numericalAnswer ?? parsed?.answer ?? parsed?.value ?? null,
    );
    return {
      numericalAnswer: val,
      tolerance: parsed?.tolerance ?? null,
      precision: parsed?.precision ?? null,
    };
  }

  const numberInText = _extractNumberFromThinkingText(raw);
  if (numberInText !== null) {
    console.log(`[DatasetAction] Extracted number from thinking text: ${numberInText}`);
    return { numericalAnswer: numberInText, tolerance: null, precision: null };
  }

  return { numericalAnswer: null, tolerance: null, precision: null };
}

// ════════════════════════════════════════════════════════
// MCQ
// ════════════════════════════════════════════════════════

async function _generateMCQAnswers(questions, params, isFa) {
  const { chatCompletionText } = require("../../ai/openRouterClient");
  const { parseAIResponse } = require("../../ai/responseValidator");

  const questionsForAI = questions.map((q) => ({
    id: String(q._id),
    text: q.questionText,
    options: (q.options || []).map((o, i) => ({ index: i, text: o.text })),
  }));

  const systemMsg = isFa
    ? "شما یک پاسخ‌نامه دقیق تولید می‌کنید. فقط JSON خروجی دهید."
    : "You generate precise answer keys. Output only JSON.";

  const userMsg = [
    isFa
      ? "پاسخ صحیح هر سوال تستی را مشخص کن (selectedOption = index از صفر):"
      : "Identify the correct option (selectedOption = 0-based index):",
    "",
    JSON.stringify(questionsForAI, null, 2),
    "",
    '{"answers":[{"questionId":"...","selectedOption":0}]}',
    isFa ? "اگر مطمئن نیستید، null بگذارید." : "If unsure, use null.",
  ].join("\n");

  const resultMap = new Map();

  try {
    const raw = await chatCompletionText(
      [
        { role: "system", content: systemMsg },
        { role: "user", content: userMsg },
      ],
      {
        maxTokens: 2048,
        temperature: 0.0,
        ...(params.model ? { model: params.model } : {}),
      },
    );

    const parsed = parseAIResponse(raw);
    const aiAnswers = parsed.answers || [];

    for (const aiAns of aiAnswers) {
      const qId = String(aiAns.questionId || "");
      if (!qId) continue;
      const optIdx = aiAns.selectedOption === null ? null : Number(aiAns.selectedOption);
      if (optIdx === null || !Number.isFinite(optIdx) || optIdx < 0) {
        resultMap.set(qId, null);
        continue;
      }
      resultMap.set(qId, optIdx);
    }
  } catch (err) {
    console.error("[DatasetAction] MCQ AI failed:", err.message);
  }

  return resultMap;
}

// ════════════════════════════════════════════════════════
// DatasetQuestion Builders
// ════════════════════════════════════════════════════════

function _buildNumericalDatasetQuestion(
  question,
  dataset,
  answerData,
  source,
  formula,
  rejectionReasons = [],
) {
  const datasetConfig = dataset.config || {};
  const version = datasetConfig.version || "standard";
  const versionConfig = Formatter.getVersionConfig(version);

  const answerFormat = Formatter.normalizeAnswerFormat(
    datasetConfig.defaultAnswerFormat || versionConfig.format || "decimal",
  );

  const numeralSystem = Formatter.normalizeNumeralSystem(
    datasetConfig.defaultNumeralSystem || "latin",
  );

  const finalPrecision =
    datasetConfig.defaultPrecision !== undefined &&
    datasetConfig.defaultPrecision !== null &&
    Number.isFinite(Number(datasetConfig.defaultPrecision))
      ? Number(datasetConfig.defaultPrecision)
      : (versionConfig.precision ?? answerData.precision ?? null);

  const exactValue = Number.isFinite(answerData.rawAnswer)
    ? answerData.rawAnswer
    : Number.isFinite(answerData.numericalAnswer)
      ? answerData.numericalAnswer
      : null;

  let formattedNum = null;
  let formattedText = null;

  if (exactValue !== null && Number.isFinite(exactValue)) {
    const formatted = Formatter.formatNumericalAnswer(exactValue, {
      format: answerFormat,
      precision: finalPrecision,
      round: true,
      numeralSystem,
    });
    formattedNum = formatted.formatted;
    formattedText = formatted.display;
  }

  const autoTolerance =
    exactValue !== null && Number.isFinite(exactValue)
      ? Formatter.computeDatasetTolerance(exactValue, version, formula, {
          precision: finalPrecision,
          format: answerFormat,
          roundedValue: formattedNum,
        })
      : 0;

  const givenTolerance = Number.isFinite(answerData.tolerance) ? answerData.tolerance : null;
  const configTolerance = Number.isFinite(Number(datasetConfig.defaultTolerance))
    ? Number(datasetConfig.defaultTolerance)
    : 0;

  const finalTolerance = Math.max(
    configTolerance,
    givenTolerance !== null ? givenTolerance : autoTolerance,
    autoTolerance,
  );

  const allowedSources = [
    "backend_statistical",
    "backend_math",
    "backend_digital_design",
    "ai_verified",
    "ai_domain_checked",
    "manual",
  ];
  const normalizedSource = allowedSources.includes(source)
    ? source
    : "ai_domain_checked";

  return {
    datasetId: dataset._id,
    questionId: question._id,
    testBankId: dataset.testBankId,
    questionType: "numerical",
    questionText: question.questionText || "",
    order: question.order ?? 0,
    weight: question.weight || 1,

    numericalAnswer: formattedNum,
    numericalAnswerText: formattedText,
    rawAnswer: exactValue,

    tolerance: Math.max(0, Number.isFinite(finalTolerance) ? finalTolerance : 0),
    precision: finalPrecision,
    answerFormat,
    unit: question.unit || "",
    selectedOption: null,

    isAnswered: formattedNum !== null && Number.isFinite(formattedNum),
    isVerified:
      normalizedSource === "backend_statistical" ||
      normalizedSource === "backend_math" ||
      normalizedSource === "backend_digital_design",

    generationMetadata: {
      version,
      source: normalizedSource,
      backendVerified:
        normalizedSource === "backend_statistical" ||
        normalizedSource === "backend_math" ||
        normalizedSource === "backend_digital_design",
      formula: formula || null,
      attempts: rejectionReasons.length + 1,
      rejectionReasons,
    },

    answerGuide: question.answerGuide || "",
  };
}

function _buildMCQDatasetQuestion(question, dataset, selectedOption, source = "ai_domain_checked") {
  return {
    datasetId: dataset._id,
    questionId: question._id,
    testBankId: dataset.testBankId,
    questionType: "test",
    questionText: question.questionText || "",
    order: question.order ?? 0,
    weight: question.weight || 1,
    selectedOption,
    numericalAnswer: null,
    numericalAnswerText: null,
    tolerance: 0,
    precision: null,
    isAnswered: selectedOption !== null,
    isVerified: false,
    generationMetadata: {
      version: dataset.config?.version || "standard",
      source,
      backendVerified: false,
      formula: null,
      attempts: 1,
      rejectionReasons: [],
    },
    answerGuide: question.answerGuide || "",
  };
}

function _buildDescriptiveDatasetQuestion(question, dataset) {
  return {
    datasetId: dataset._id,
    questionId: question._id,
    testBankId: dataset.testBankId,
    questionType: "descriptive",
    questionText: question.questionText || "",
    order: question.order ?? 0,
    weight: question.weight || 1,
    selectedOption: null,
    numericalAnswer: null,
    numericalAnswerText: null,
    tolerance: 0,
    precision: null,
    isAnswered: !!question.answerGuide?.trim(),
    isVerified: false,
    generationMetadata: {
      version: dataset.config?.version || "standard",
      source: "manual",
      backendVerified: false,
      formula: null,
      attempts: 1,
      rejectionReasons: [],
    },
    answerGuide: question.answerGuide || "",
  };
}

// ════════════════════════════════════════════════════════
// Verify & Build
// ════════════════════════════════════════════════════════

function _verifyAndBuildNumericalDQ(question, dataset, aiData, rejectionReasons) {
  const { numericalAnswer } = aiData;
  const datasetConfig = dataset.config || {};
  const versionConfig = Formatter.getVersionConfig(datasetConfig.version);

  const verification = MathVerifier.verifyAndCorrect(question.questionText, numericalAnswer, 0);

  if (verification.valid) {
    const finalAnswer = verification.finalAnswer;
    const precision =
      datasetConfig.defaultPrecision !== undefined &&
      datasetConfig.defaultPrecision !== null &&
      Number.isFinite(Number(datasetConfig.defaultPrecision))
        ? Number(datasetConfig.defaultPrecision)
        : (versionConfig.precision ?? aiData.precision ?? null);

    const source = verification.verification?.canVerify ? "ai_verified" : "ai_domain_checked";

    return _buildNumericalDatasetQuestion(
      question, dataset,
      { numericalAnswer: finalAnswer, rawAnswer: finalAnswer, tolerance: aiData.tolerance, precision },
      source,
      verification.verification?.formula,
      rejectionReasons,
    );
  }

  if (verification.verification?.canVerify && verification.verification?.computed !== null) {
    const backendAnswer = verification.verification.computed;
    const precision =
      datasetConfig.defaultPrecision !== undefined &&
      datasetConfig.defaultPrecision !== null &&
      Number.isFinite(Number(datasetConfig.defaultPrecision))
        ? Number(datasetConfig.defaultPrecision)
        : (versionConfig.precision ?? null);

    return _buildNumericalDatasetQuestion(
      question, dataset,
      { numericalAnswer: backendAnswer, rawAnswer: backendAnswer, tolerance: null, precision },
      "backend_math",
      verification.verification.formula,
      [...rejectionReasons, `AI answered ${numericalAnswer}, backend corrected to ${backendAnswer}`],
    );
  }

  return null;
}

// ════════════════════════════════════════════════════════
// Numerical Processor
// ════════════════════════════════════════════════════════

async function _processNumericalQuestions(numericalQuestions, dataset, params, isFa) {
  const datasetConfig = dataset.config || {};
  const datasetQuestionDocs = [];
  const needsAI = [];

  // ── Phase 1: Backend ─────────────────────────────────
  for (const q of numericalQuestions) {
    const backendResult = _computeWithBackend(q, datasetConfig);

    if (backendResult.computed !== null) {
      const dq = _buildNumericalDatasetQuestion(
        q, dataset,
        {
          numericalAnswer: backendResult.computed,
          rawAnswer: backendResult.rawComputed,
          tolerance: null,
          precision: null,
        },
        backendResult.source,
        backendResult.formula,
        [],
      );
      datasetQuestionDocs.push(dq);
    } else {
      needsAI.push(q);
    }
  }

  console.log(
    `[DatasetAction] Backend: ${datasetQuestionDocs.length}/${numericalQuestions.length} solved. ` +
    `${needsAI.length} need AI.`,
  );

  if (needsAI.length === 0) return datasetQuestionDocs;

  // ── Phase 2: AI Batch ─────────────────────────────────
  const failedFromBatch = [];

  for (let batchStart = 0; batchStart < needsAI.length; batchStart += AI_BATCH_SIZE) {
    const batch = needsAI.slice(batchStart, batchStart + AI_BATCH_SIZE);

    console.log(
      `[DatasetAction] AI Batch ${Math.floor(batchStart / AI_BATCH_SIZE) + 1}: ${batch.length} questions...`,
    );

    const batchResults = await _askAIBatch(batch, params, isFa, datasetConfig);

    for (const question of batch) {
      const qId = String(question._id);
      const batchAnswer = batchResults.get(qId);

      if (batchAnswer && batchAnswer.numericalAnswer !== null) {
        const result = _verifyAndBuildNumericalDQ(question, dataset, batchAnswer, []);
        if (result) {
          datasetQuestionDocs.push(result);
        } else {
          failedFromBatch.push(question);
        }
      } else {
        failedFromBatch.push(question);
      }
    }

    if (batchStart + AI_BATCH_SIZE < needsAI.length) {
      await new Promise((r) => setTimeout(r, AI_BATCH_DELAY_MS));
    }
  }

  // ── Phase 3: Individual Retry ─────────────────────────
  for (const question of failedFromBatch) {
    const qId = String(question._id);
    let built = null;
    const rejectionReasons = [];

    for (let attempt = 1; attempt <= MAX_VERIFY_ATTEMPTS; attempt++) {
      try {
        const aiData = await _askAIForAnswer(question, params, isFa, attempt, datasetConfig);

        if (aiData.numericalAnswer === null || !Number.isFinite(aiData.numericalAnswer)) {
          rejectionReasons.push(`Attempt ${attempt}: non-number response`);
          continue;
        }

        built = _verifyAndBuildNumericalDQ(question, dataset, aiData, rejectionReasons);

        if (built) break;

        rejectionReasons.push(
          `Attempt ${attempt}: answer=${aiData.numericalAnswer} rejected by verifier`,
        );
      } catch (err) {
        rejectionReasons.push(`Attempt ${attempt}: ${err.message}`);
        console.error(`[DatasetAction] Individual attempt ${attempt} error Q${qId.slice(-6)}:`, err.message);
      }

      if (attempt < MAX_VERIFY_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, VERIFY_RETRY_DELAY_MS * attempt));
      }
    }

    if (built) {
      datasetQuestionDocs.push(built);
    } else {
      console.error(`[DatasetAction] ❌ No valid answer Q${qId.slice(-6)}: "${question.questionText?.slice(0, 60)}"`);

      datasetQuestionDocs.push(
        _buildNumericalDatasetQuestion(
          question, dataset,
          { numericalAnswer: null, rawAnswer: null, tolerance: 0, precision: null },
          "ai_domain_checked",
          null,
          rejectionReasons,
        ),
      );
    }
  }

  return datasetQuestionDocs;
}

// ════════════════════════════════════════════════════════
// ✅ FIX: Bulk Insert با fallback و logging کامل
// ════════════════════════════════════════════════════════

async function _bulkInsertDatasetQuestions(allDatasetQuestionDocs, datasetId) {
  if (allDatasetQuestionDocs.length === 0) return [];

  console.log(
    `[DatasetAction] Attempting to insert ${allDatasetQuestionDocs.length} DatasetQuestion records...`,
  );

  let savedDatasetQuestions = [];

  try {
    const result = await DatasetQuestion.insertMany(allDatasetQuestionDocs, {
      ordered: false,
    });
    savedDatasetQuestions = result;
    console.log(`[DatasetAction] ✅ insertMany: ${savedDatasetQuestions.length} records inserted`);
  } catch (err) {
    console.error("[DatasetAction] insertMany error:", err.message);

    const insertedResults = [];
    let successCount = 0;
    let failCount = 0;

    for (const doc of allDatasetQuestionDocs) {
      try {
        const dq = new DatasetQuestion(doc);

        const validationError = dq.validateSync();
        if (validationError) {
          console.error(
            `[DatasetAction] Validation error Q${String(doc.questionId).slice(-6)}:`,
            validationError.message,
          );

          if (doc.generationMetadata?.source) {
            const allowedSources = [
              "backend_statistical",
              "backend_math",
              "backend_digital_design",
              "ai_verified",
              "ai_domain_checked",
              "manual",
            ];
            if (!allowedSources.includes(doc.generationMetadata.source)) {
              console.warn(
                `[DatasetAction] Invalid source "${doc.generationMetadata.source}" → fixing to "ai_domain_checked"`,
              );
              doc.generationMetadata.source = "ai_domain_checked";
              doc.generationMetadata.backendVerified = false;
            }
          }
        }

        const saved = await DatasetQuestion.create(doc);
        insertedResults.push(saved);
        successCount++;
      } catch (singleErr) {
        if (singleErr.code === 11000) {
          console.warn(`[DatasetAction] Duplicate key Q${String(doc.questionId).slice(-6)}, skipping`);
        } else {
          console.error(
            `[DatasetAction] Single insert error Q${String(doc.questionId).slice(-6)}:`,
            singleErr.message,
          );
        }
        failCount++;
      }
    }

    savedDatasetQuestions = insertedResults;
    console.log(
      `[DatasetAction] Single insert results: ` +
      `${successCount} success, ${failCount} failed (out of ${allDatasetQuestionDocs.length})`,
    );
  }

  if (savedDatasetQuestions.length === 0 && allDatasetQuestionDocs.length > 0) {
    console.warn("[DatasetAction] No records saved via insertMany/create, reading from DB...");
    try {
      savedDatasetQuestions = await DatasetQuestion.find({
        datasetId: new mongoose.Types.ObjectId(String(datasetId)),
      }).lean();
      console.log(`[DatasetAction] Read ${savedDatasetQuestions.length} records from DB`);
    } catch (readErr) {
      console.error("[DatasetAction] DB read error:", readErr.message);
    }
  }

  return savedDatasetQuestions;
}

// ════════════════════════════════════════════════════════
// Main Execute
// ════════════════════════════════════════════════════════

async function execute(params) {
  const {
    title,
    testBankId,
    description,
    language = "fa",
    model,
    generationInstructions = "",
  } = params;

  const isFa = language === "fa";

  console.log(`[DatasetAction] Creating dataset: "${title}" testBankId=${testBankId}`);

  if (!testBankId || !mongoose.Types.ObjectId.isValid(String(testBankId))) {
    throw new Error(
      isFa ? `شناسه بانک سوال نامعتبر است: ${testBankId}` : `Invalid TestBank ID: ${testBankId}`,
    );
  }

  const testBank = await TestBank.findById(testBankId).lean();
  if (!testBank) {
    throw new Error(
      isFa ? `بانک سوال ${testBankId} یافت نشد` : `TestBank not found: ${testBankId}`,
    );
  }

  const questions = testBank.questions || [];

  console.log(`[DatasetAction] TestBank "${testBank.title}" has ${questions.length} questions`);

  const resolvedConfig = await _resolveEffectiveDatasetConfig(testBankId, {
    version: params.version,
    defaultPrecision: params.defaultPrecision,
    defaultTolerance: params.defaultTolerance,
    defaultAnswerFormat: params.defaultAnswerFormat,
    defaultNumeralSystem: params.defaultNumeralSystem,
    generationInstructions,
  });

  const effectiveConfig = resolvedConfig.config;
  const configMeta = resolvedConfig.meta;

  console.log(`[DatasetAction] Effective config:`, effectiveConfig, `| meta:`, configMeta);

  const dataset = await Dataset.create({
    testBankId: testBank._id,
    title: String(title || "Dataset").trim(),
    description: description || `Answer key for ${testBank.title}`,
    config: {
      version: effectiveConfig.version,
      defaultPrecision: effectiveConfig.defaultPrecision,
      defaultTolerance: effectiveConfig.defaultTolerance,
      defaultAnswerFormat: effectiveConfig.defaultAnswerFormat,
      defaultNumeralSystem: effectiveConfig.defaultNumeralSystem,
      generationInstructions: effectiveConfig.generationInstructions || "",
    },
    generatedBy: "ai-agent",
    generationSessionId: params.sessionId || null,
    stats: {
      totalQuestions: questions.length,
      answeredQuestions: 0,
      verifiedQuestions: 0,
      numericalQuestions: questions.filter((q) => q.questionType === "numerical").length,
      testQuestions: questions.filter((q) => q.questionType === "test").length,
      descriptiveQuestions: questions.filter((q) => q.questionType === "descriptive").length,
    },
    files: [],
  });

  console.log(
    `[DatasetAction] Dataset created: ${dataset._id} ` +
    `(${configMeta.autoProfile ? "auto-profile: " + configMeta.profileKey : "explicit config"})`,
  );

  if (questions.length === 0) {
    console.warn(`[DatasetAction] ⚠️ TestBank has 0 questions.`);
    return {
      resourceType: "dataset",
      resourceId: dataset._id.toString(),
      title: dataset.title,
      dataset,
      datasetQuestions: [],
      stats: dataset.stats,
      appliedConfig: effectiveConfig,
      autoProfile: configMeta.autoProfile,
      profileKey: configMeta.profileKey,
      warning: isFa ? "⚠️ بانک سوال هیچ سوالی ندارد." : "⚠️ TestBank has no questions.",
    };
  }

  const numericalQuestions = questions.filter((q) => q.questionType === "numerical");
  const testQuestions = questions.filter((q) => q.questionType === "test");
  const descriptiveQuestions = questions.filter((q) => q.questionType === "descriptive");

  console.log(
    `[DatasetAction] Breakdown: ` +
    `test=${testQuestions.length}, ` +
    `numerical=${numericalQuestions.length}, ` +
    `descriptive=${descriptiveQuestions.length}`,
  );

  const allDatasetQuestionDocs = [];

  // ── Phase A: Numerical ────────────────────────────────
  if (numericalQuestions.length > 0) {
    console.log(
      `[DatasetAction] Processing ${numericalQuestions.length} numerical questions ` +
      `(version=${effectiveConfig.version}, format=${effectiveConfig.defaultAnswerFormat}, ` +
      `precision=${effectiveConfig.defaultPrecision}, numeral=${effectiveConfig.defaultNumeralSystem})...`,
    );

    try {
      const numericalDQs = await _processNumericalQuestions(
        numericalQuestions, dataset, params, isFa,
      );
      console.log(`[DatasetAction] Numerical phase produced ${numericalDQs.length} docs`);
      allDatasetQuestionDocs.push(...numericalDQs);
    } catch (err) {
      console.error("[DatasetAction] Numerical processing failed:", err.message);
    }
  }

  // ── Phase B: MCQ ──────────────────────────────────────
  if (testQuestions.length > 0) {
    console.log(`[DatasetAction] Processing ${testQuestions.length} MCQ questions...`);

    try {
      const fromFlags = [];
      const needsAI = [];

      for (const q of testQuestions) {
        if (Array.isArray(q.options)) {
          const correctIdx = q.options.findIndex((o) => o.isCorrect === true);
          if (correctIdx >= 0) {
            fromFlags.push({ question: q, selectedOption: correctIdx });
          } else {
            needsAI.push(q);
          }
        } else {
          needsAI.push(q);
        }
      }

      for (const { question, selectedOption } of fromFlags) {
        allDatasetQuestionDocs.push(
          _buildMCQDatasetQuestion(question, dataset, selectedOption, "backend_math"),
        );
      }

      if (needsAI.length > 0) {
        const aiResults = await _generateMCQAnswers(needsAI, params, isFa);

        for (const question of needsAI) {
          const qId = String(question._id);
          const selectedOption = aiResults.get(qId) ?? null;
          const optionCount = Array.isArray(question.options) ? question.options.length : 0;

          let finalOption = selectedOption;
          if (finalOption !== null && optionCount > 0 && finalOption >= optionCount) {
            console.warn(
              `[DatasetAction] selectedOption ${finalOption} out of range (${optionCount}) Q${qId.slice(-6)}, setting null`,
            );
            finalOption = null;
          }

          allDatasetQuestionDocs.push(
            _buildMCQDatasetQuestion(question, dataset, finalOption),
          );
        }
      }
    } catch (err) {
      console.error("[DatasetAction] MCQ processing failed:", err.message);
    }
  }

  // ── Phase C: Descriptive ──────────────────────────────
  for (const q of descriptiveQuestions) {
    allDatasetQuestionDocs.push(_buildDescriptiveDatasetQuestion(q, dataset));
  }

  console.log(
    `[DatasetAction] Total docs to insert: ${allDatasetQuestionDocs.length} ` +
    `(expected: ${questions.length})`,
  );

  const savedDatasetQuestions = await _bulkInsertDatasetQuestions(
    allDatasetQuestionDocs,
    dataset._id,
  );

  // ── Update Stats ──────────────────────────────────────
  try {
    await dataset.refreshStats();
  } catch (e) {
    console.warn("[DatasetAction] refreshStats warn:", e.message);
  }

  const answeredCount = savedDatasetQuestions.filter((dq) => dq.isAnswered).length;
  const verifiedCount = savedDatasetQuestions.filter((dq) => dq.isVerified).length;
  const numericalAnswered = savedDatasetQuestions.filter(
    (dq) => dq.questionType === "numerical" && dq.numericalAnswer !== null,
  ).length;

  const sampleNumerical = savedDatasetQuestions
    .filter((dq) => dq.questionType === "numerical")
    .slice(0, 3);

  if (sampleNumerical.length > 0) {
    console.log(
      `[DatasetAction] Sample answers (config: ${effectiveConfig.version}/${effectiveConfig.defaultAnswerFormat}/${effectiveConfig.defaultPrecision}):`,
    );
    sampleNumerical.forEach((dq) => {
      console.log(
        `  Q${String(dq.questionId || dq.questionId).slice(-6)}: ` +
        `rawAnswer=${dq.rawAnswer}, ` +
        `numericalAnswer=${dq.numericalAnswer}, ` +
        `display="${dq.numericalAnswerText}", ` +
        `tol=±${dq.tolerance}, ` +
        `source=${dq.generationMetadata?.source}`,
      );
    });
  }

  console.log(
    `[DatasetAction] ✅ Dataset "${dataset.title}" complete:\n` +
    `  Config: ${effectiveConfig.version}/${effectiveConfig.defaultAnswerFormat}/${effectiveConfig.defaultNumeralSystem}\n` +
    `  Auto-profile: ${configMeta.autoProfile} (${configMeta.profileKey})\n` +
    `  Total: ${savedDatasetQuestions.length}/${questions.length}\n` +
    `  Answered: ${answeredCount}/${savedDatasetQuestions.length}\n` +
    `  Verified: ${verifiedCount}/${savedDatasetQuestions.length}\n` +
    `  Numerical: ${numericalAnswered}/${numericalQuestions.length}`,
  );

  return {
    resourceType: "dataset",
    resourceId: dataset._id.toString(),
    title: dataset.title,
    dataset: await Dataset.findById(dataset._id).lean(),
    datasetQuestions: savedDatasetQuestions,
    appliedConfig: effectiveConfig,
    autoProfile: configMeta.autoProfile,
    profileKey: configMeta.profileKey,
    stats: {
      total: savedDatasetQuestions.length,
      answered: answeredCount,
      verified: verifiedCount,
      numerical: {
        total: numericalQuestions.length,
        answered: numericalAnswered,
        unanswered: numericalQuestions.length - numericalAnswered,
      },
      mcq: {
        total: testQuestions.length,
        answered: savedDatasetQuestions.filter(
          (dq) => dq.questionType === "test" && dq.selectedOption !== null,
        ).length,
      },
    },
  };
}

// ════════════════════════════════════════════════════════
// Generate Questions from Dataset Excel Files
// ════════════════════════════════════════════════════════

async function generateQuestionsFromDataset(datasetId, params) {
  const dataset = await Dataset.findById(datasetId).lean();
  if (!dataset) throw new Error("Dataset not found");

  const files = dataset.files || [];
  if (files.length === 0) throw new Error("No files attached");

  const language = params.language === "fa" ? "fa" : "en";
  const isFa = language === "fa";
  const fileContexts = [];

  for (const file of files) {
    if (!file.gridfsId) continue;
    try {
      const buffer = await downloadBuffer(file.gridfsId, BUCKET);
      const ext = path.extname(file.originalName).toLowerCase();
      if (ext === ".xlsx" || ext === ".xls") {
        const parsed = await parseExcelFile(buffer, file.originalName);
        fileContexts.push({ fileName: file.originalName, ...parsed });
      }
    } catch (err) {
      console.warn(`[generateQuestionsFromDataset] Failed ${file.originalName}:`, err.message);
    }
  }

  if (fileContexts.length === 0) {
    throw new Error(isFa ? "هیچ فایل Excel قابل پردازشی یافت نشد" : "No Excel files");
  }

  const promptParts = [
    isFa
      ? `بر اساس فایل‌های Excel زیر، ${params.count || 10} سوال تحلیلی تولید کن.`
      : `Generate ${params.count || 10} analytical questions from these Excel files.`,
    `Files: ${fileContexts.map((f) => f.fileName).join(", ")}`,
  ];

  for (const fc of fileContexts) {
    for (const sheet of fc.sheets || []) {
      promptParts.push(
        `Sheet: "${sheet.name}" (${sheet.rowCount} rows), Columns: ${sheet.headers.join(", ")}`,
      );
      if (sheet.sampleRows.length > 0) {
        promptParts.push(JSON.stringify(sheet.sampleRows, null, 2));
      }
    }
  }

  const { chatCompletionText } = require("../../ai/openRouterClient");
  const { parseAIResponse } = require("../../ai/responseValidator");

  const raw = await chatCompletionText(
    [
      {
        role: "system",
        content: "Generate questions as pure JSON {questions:[...]}. Output ONLY JSON.",
      },
      { role: "user", content: promptParts.join("\n") },
    ],
    {
      maxTokens: 8192,
      ...(params.model ? { model: params.model } : {}),
    },
  );

  const parsed = parseAIResponse(raw);
  const questions = (parsed.questions || []).map((q, idx) => {
    const base = {
      questionText: q.questionText || `Question ${idx + 1}`,
      questionType: q.questionType || "test",
      options: q.options || [],
      weight: q.weight || 1,
      order: idx,
      answerGuide: q.answerGuide || "",
    };

    if (base.questionType === "numerical") {
      base.unit = q.unit || "";
      base.numericalTolerance = q.numericalTolerance || 0;
    }

    return base;
  });

  return { questions, fileContexts, datasetId, generatedBy: "ai" };
}

module.exports = {
  execute,
  generateQuestionsFromDataset,
  parseExcelFile,
  _computeWithBackend,
  _buildNumericalDatasetQuestion,
  _buildMCQDatasetQuestion,
  _buildDescriptiveDatasetQuestion,
};