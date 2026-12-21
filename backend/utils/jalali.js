"use strict";

// ─── ماه‌های شمسی ─────────────────────────────────────────
const PERSIAN_MONTHS = {
  فروردین: 1,
  فروردين: 1,
  farvardin: 1,
  اردیبهشت: 2,
  ارديبهشت: 2,
  ordibehesht: 2,
  خرداد: 3,
  khordad: 3,
  تیر: 4,
  تير: 4,
  tir: 4,
  مرداد: 5,
  امرداد: 5,
  mordad: 5,
  شهریور: 6,
  شهريور: 6,
  shahrivar: 6,
  مهر: 7,
  mehr: 7,
  آبان: 8,
  ابان: 8,
  aban: 8,
  آذر: 9,
  اذر: 9,
  azar: 9,
  دی: 10,
  دى: 10,
  dey: 10,
  بهمن: 11,
  bahman: 11,
  اسفند: 12,
  esfand: 12,
};

const JALALI_MONTH_NAMES = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

// ─── اعداد ترتیبی فارسی («هفتم مرداد») ────────────────────
const PERSIAN_ORDINALS = {
  اول: 1,
  یکم: 1,
  يکم: 1,
  اولین: 1,
  دوم: 2,
  سوم: 3,
  چهارم: 4,
  پنجم: 5,
  ششم: 6,
  هفتم: 7,
  هشتم: 8,
  نهم: 9,
  دهم: 10,
  یازدهم: 11,
  دوازدهم: 12,
  سیزدهم: 13,
  چهاردهم: 14,
  پانزدهم: 15,
  شانزدهم: 16,
  هفدهم: 17,
  هجدهم: 18,
  نوزدهم: 19,
  بیستم: 20,
  "بیست و یکم": 21,
  "بیست و دوم": 22,
  "بیست و سوم": 23,
  "بیست و چهارم": 24,
  "بیست و پنجم": 25,
  "بیست و ششم": 26,
  "بیست و هفتم": 27,
  "بیست و هشتم": 28,
  "بیست و نهم": 29,
  "سی ام": 30,
  سی‌ام: 30,
  "سی و یکم": 31,
};

// ═══════════════════════════════════════════════════════════
// نرمال‌سازی ارقام (فارسی/عربی → لاتین)
// ═══════════════════════════════════════════════════════════

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/**
 * @param {*} input
 * @returns {string}
 */
function normalizeDigits(input) {
  if (input === null || input === undefined) return "";
  let s = String(input);
  for (let i = 0; i < 10; i++) {
    s = s.split(PERSIAN_DIGITS[i]).join(String(i));
    s = s.split(ARABIC_DIGITS[i]).join(String(i));
  }
  return s
    .replace(/\u200c/g, " ") // نیم‌فاصله
    .replace(/\u200f|\u200e/g, "") // علائم جهت متن
    .replace(/[،,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ═══════════════════════════════════════════════════════════
// موتور تبدیل تقویم (الگوریتم Borkowski — دقیق تا سال ۳۱۷۷)
// ═══════════════════════════════════════════════════════════

function div(a, b) {
  return Math.floor(a / b);
}

/**
 * تبدیل شمسی → میلادی
 * @param {number} jy سال شمسی
 * @param {number} jm ماه شمسی (1-12)
 * @param {number} jd روز شمسی (1-31)
 * @returns {{year:number, month:number, day:number}} تاریخ میلادی
 */
function jalaliToGregorian(jy, jm, jd) {
  jy = Number(jy);
  jm = Number(jm);
  jd = Number(jd);

  let gy = jy > 979 ? 1600 : 621;
  jy -= jy > 979 ? 979 : 0;

  let days =
    365 * jy +
    div(jy, 33) * 8 +
    div((jy % 33) + 3, 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);

  gy += 400 * div(days, 146097);
  days %= 146097;

  if (days > 36524) {
    gy += 100 * div(--days, 36524);
    days %= 36524;
    if (days >= 365) days++;
  }

  gy += 4 * div(days, 1461);
  days %= 1461;

  if (days > 365) {
    gy += div(days - 1, 365);
    days = (days - 1) % 365;
  }

  let gd = days + 1;
  const sal_a = [
    0,
    31,
    (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  let gm = 0;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];

  return { year: gy, month: gm, day: gd };
}

/**
 * تبدیل میلادی → شمسی
 * @param {number} gy سال میلادی
 * @param {number} gm ماه میلادی (1-12)
 * @param {number} gd روز میلادی
 * @returns {{year:number, month:number, day:number}} تاریخ شمسی
 */
function gregorianToJalali(gy, gm, gd) {
  gy = Number(gy);
  gm = Number(gm);
  gd = Number(gd);

  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;

  const gy2 = gm > 2 ? gy + 1 : gy;

  let days =
    365 * gy +
    div(gy2 + 3, 4) -
    div(gy2 + 99, 100) +
    div(gy2 + 399, 400) -
    80 +
    gd +
    g_d_m[gm - 1];

  jy += 33 * div(days, 12053);
  days %= 12053;

  jy += 4 * div(days, 1461);
  days %= 1461;

  if (days > 365) {
    jy += div(days - 1, 365);
    days = (days - 1) % 365;
  }

  const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);

  return { year: jy, month: jm, day: jd };
}

/**
 * آیا سال شمسی کبیسه است؟
 * @param {number} jy
 * @returns {boolean}
 */
function isJalaliLeapYear(jy) {
  const mod = ((jy + 2346) % 2820) % 128;
  const r = jy % 33;
  return [1, 5, 9, 13, 17, 22, 26, 30].includes(r) || (mod === 0 && false); // شکل ساده و سازگار با الگوریتم بالا
}

/**
 * تعداد روزهای یک ماه شمسی.
 * @param {number} jy
 * @param {number} jm
 * @returns {number}
 */
function jalaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

/**
 * اعتبارسنجی یک تاریخ شمسی.
 * @param {number} jy
 * @param {number} jm
 * @param {number} jd
 * @returns {boolean}
 */
function isValidJalaliDate(jy, jm, jd) {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd))
    return false;
  if (jy < 1200 || jy > 1700) return false;
  if (jm < 1 || jm > 12) return false;
  if (jd < 1) return false;
  return jd <= jalaliMonthLength(jy, jm);
}

// ═══════════════════════════════════════════════════════════
// پارس تاریخ (فقط تاریخ — بدون ساعت)
// ═══════════════════════════════════════════════════════════

/**
 * نتیجه پارس تاریخ.
 * @typedef {object} ParsedDate
 * @property {boolean} ok
 * @property {string} [error]       
 * @property {'jalali'|'gregorian'|'relative'} [calendar]
 * @property {{year:number,month:number,day:number}} [jalali]
 * @property {{year:number,month:number,day:number}} [gregorian]
 * @property {string} [iso]          YYYY-MM-DD میلادی
 * @property {string} [jalaliText]   ۷ مرداد ۱۴۰۵
 */

/**
 * @param {string} s
 * @param {Date} now
 * @returns {Date|null}
 */
function _parseRelativeDate(s, now) {
  const t = s.trim().toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (/^(امروز|today)$/.test(t)) return base;
  if (/^(فردا|farda|tomorrow)$/.test(t)) {
    base.setDate(base.getDate() + 1);
    return base;
  }
  if (/^(پس ?فردا|پس‌فردا|day after tomorrow)$/.test(t)) {
    base.setDate(base.getDate() + 2);
    return base;
  }
  const inDays = t.match(/^(\d+)\s*روز\s*(دیگر|بعد)$/);
  if (inDays) {
    base.setDate(base.getDate() + parseInt(inDays[1], 10));
    return base;
  }

  const inWeeks = t.match(/^(\d+)\s*هفته\s*(دیگر|بعد)$/);
  if (inWeeks) {
    base.setDate(base.getDate() + parseInt(inWeeks[1], 10) * 7);
    return base;
  }

  return null;
}

function _buildResultFromJalali(jy, jm, jd) {
  if (!isValidJalaliDate(jy, jm, jd)) {
    let reason;
    if (jm < 1 || jm > 12) {
      reason = `ماه باید بین ۱ تا ۱۲ باشد (شما ${jm} وارد کردید).`;
    } else if (jy < 1200 || jy > 1700) {
      reason = `سال ${jy} خارج از محدوده معتبر است.`;
    } else {
      reason =
        `${JALALI_MONTH_NAMES[jm - 1]} ${jy} فقط ${jalaliMonthLength(jy, jm)} روز دارد ` +
        `(شما روز ${jd} را وارد کردید).`;
    }
    return {
      ok: false,
      error: `تاریخ شمسی نامعتبر است: ${jy}/${jm}/${jd}\n${reason}`,
    };
  }
  const g = jalaliToGregorian(jy, jm, jd);
  return {
    ok: true,
    calendar: "jalali",
    jalali: { year: jy, month: jm, day: jd },
    gregorian: g,
    iso: `${g.year}-${String(g.month).padStart(2, "0")}-${String(g.day).padStart(2, "0")}`,
    jalaliText: `${jd} ${JALALI_MONTH_NAMES[jm - 1]} ${jy}`,
  };
}

function _buildResultFromGregorian(gy, gm, gd) {
  const test = new Date(gy, gm - 1, gd);
  if (
    test.getFullYear() !== gy ||
    test.getMonth() !== gm - 1 ||
    test.getDate() !== gd
  ) {
    return { ok: false, error: `تاریخ میلادی نامعتبر است: ${gy}-${gm}-${gd}` };
  }
  const j = gregorianToJalali(gy, gm, gd);
  return {
    ok: true,
    calendar: "gregorian",
    jalali: j,
    gregorian: { year: gy, month: gm, day: gd },
    iso: `${gy}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`,
    jalaliText: `${j.day} ${JALALI_MONTH_NAMES[j.month - 1]} ${j.year}`,
  };
}

/**
 *
 * @param {string} input
 * @param {Date} [now] برای تست‌پذیری
 * @returns {ParsedDate}
 */
function parseDate(input, now = new Date()) {
  const raw = normalizeDigits(input);
  if (!raw) return { ok: false, error: "تاریخ وارد نشده است." };

  // ── 1. تاریخ نسبی ───────────────────────────────────────
  const rel = _parseRelativeDate(raw, now);
  if (rel) {
    const r = _buildResultFromGregorian(
      rel.getFullYear(),
      rel.getMonth() + 1,
      rel.getDate(),
    );
    if (r.ok) r.calendar = "relative";
    return r;
  }

  const dateOnly = raw
    .replace(/\bساعت\b.*$/, "")
    .replace(
      /\b\d{1,2}\s*:\s*\d{2}(\s*:\s*\d{2})?\s*(am|pm|صبح|بعدازظهر|عصر|شب)?\s*$/i,
      "",
    )
    .replace(/\bT\d{2}:\d{2}.*$/i, "")
    .trim();

  const s = dateOnly || raw;

  const monthNames = Object.keys(PERSIAN_MONTHS)
    .sort((a, b) => b.length - a.length)
    .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");

  let m = s.match(
    new RegExp(
      `(\\d{1,2})\\s*(?:ام|م)?\\s*(?:از\\s*)?(${monthNames})\\s*(?:ماه\\s*)?(\\d{2,4})`,
      "i",
    ),
  );
  if (m) {
    const jd = parseInt(m[1], 10);
    const jm = PERSIAN_MONTHS[m[2].toLowerCase()];
    let jy = parseInt(m[3], 10);
    if (jy < 100) jy += 1400; // «7 مرداد 05»
    return _buildResultFromJalali(jy, jm, jd);
  }

  // ماه + روز + سال
  m = s.match(
    new RegExp(`(${monthNames})\\s*(\\d{1,2})\\s*[,\\s]\\s*(\\d{4})`, "i"),
  );
  if (m) {
    const jm = PERSIAN_MONTHS[m[1].toLowerCase()];
    const jd = parseInt(m[2], 10);
    const jy = parseInt(m[3], 10);
    return _buildResultFromJalali(jy, jm, jd);
  }

  // ── 3. عدد ترتیبی: «هفتم مرداد 1405» ──────────────────
  const ordinals = Object.keys(PERSIAN_ORDINALS)
    .sort((a, b) => b.length - a.length)
    .join("|");
  m = s.match(
    new RegExp(
      `(${ordinals})\\s*(?:از\\s*)?(${monthNames})\\s*(?:ماه\\s*)?(\\d{4})`,
      "i",
    ),
  );
  if (m) {
    const jd = PERSIAN_ORDINALS[m[1]];
    const jm = PERSIAN_MONTHS[m[2].toLowerCase()];
    const jy = parseInt(m[3], 10);
    return _buildResultFromJalali(jy, jm, jd);
  }

  m = s.match(new RegExp(`^(${ordinals})\\s*(?:از\\s*)?(${monthNames})$`, "i"));
  if (m) {
    const cur = gregorianToJalali(
      now.getFullYear(),
      now.getMonth() + 1,
      now.getDate(),
    );
    return _buildResultFromJalali(
      cur.year,
      PERSIAN_MONTHS[m[2].toLowerCase()],
      PERSIAN_ORDINALS[m[1]],
    );
  }

  m = s.match(new RegExp(`^(\\d{1,2})\\s*(?:ام|م)?\\s*(${monthNames})$`, "i"));
  if (m) {
    const cur = gregorianToJalali(
      now.getFullYear(),
      now.getMonth() + 1,
      now.getDate(),
    );
    return _buildResultFromJalali(
      cur.year,
      PERSIAN_MONTHS[m[2].toLowerCase()],
      parseInt(m[1], 10),
    );
  }

  m = s.match(/^(\d{1,4})\s*[-/.\s]\s*(\d{1,2})\s*[-/.\s]\s*(\d{1,4})$/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const c = parseInt(m[3], 10);

    if (a >= 1000) {
      if (a >= 1200 && a <= 1700) return _buildResultFromJalali(a, b, c);
      return _buildResultFromGregorian(a, b, c);
    }
    if (c >= 1000) {
      if (c >= 1200 && c <= 1700) {
        if (b > 12 && a <= 12) return _buildResultFromJalali(c, a, b);
        return _buildResultFromJalali(c, b, a);
      }
      if (b > 12 && a <= 12) return _buildResultFromGregorian(c, a, b);
      return _buildResultFromGregorian(c, b, a);
    }
    // سال دو رقمی: 05-05-07 → مبهم
    return {
      ok: false,
      error: "فرمت تاریخ مبهم است. لطفاً سال ۴ رقمی بنویسید. مثال: 1405-05-07",
    };
  }

  // ── 5. فشرده: 14050507 ─────────────────────────────────
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const y = parseInt(m[1], 10);
    if (y >= 1200 && y <= 1700)
      return _buildResultFromJalali(y, parseInt(m[2], 10), parseInt(m[3], 10));
    return _buildResultFromGregorian(y, parseInt(m[2], 10), parseInt(m[3], 10));
  }

  // ── 6. ISO کامل به عنوان آخرین تلاش ────────────────────
  const iso = new Date(raw);
  if (!isNaN(iso.getTime()) && /\d{4}-\d{2}-\d{2}/.test(raw)) {
    return _buildResultFromGregorian(
      iso.getFullYear(),
      iso.getMonth() + 1,
      iso.getDate(),
    );
  }

  return {
    ok: false,
    error:
      "فرمت تاریخ شناخته نشد. نمونه‌های معتبر:\n" +
      "  • 1405-05-07\n  • 1405/05/07\n  • ۷ مرداد ۱۴۰۵\n  • فردا",
  };
}

// ═══════════════════════════════════════════════════════════
// پارس ساعت
// ═══════════════════════════════════════════════════════════

/**
 * @typedef {object} ParsedTime
 * @property {boolean} ok
 * @property {string} [error]
 * @property {number} [hour]   0-23
 * @property {number} [minute} 0-59
 * @property {string} [text]   HH:MM
 */

/**
 * @param {string} input
 * @returns {ParsedTime}
 */
function parseTime(input) {
  const raw = normalizeDigits(input);
  if (!raw) return { ok: false, error: "ساعت وارد نشده است." };

  const s = raw
    .toLowerCase()
    .replace(/^ساعت\s*/, "")
    .trim();

  const isPm = /(بعد\s*از\s*ظهر|بعدازظهر|عصر|شب|p\.?m\.?)/.test(s);
  const isAm = /(صبح|بامداد|a\.?m\.?)/.test(s);

  let m = s.match(/^(\d{1,2})\s*[:.\s]\s*(\d{1,2})/);
  let hour, minute;

  if (m) {
    hour = parseInt(m[1], 10);
    minute = parseInt(m[2], 10);
  } else {
    m = s.match(/^(\d{1,2})(?!\d)/);
    if (!m) {
      return {
        ok: false,
        error: "فرمت ساعت شناخته نشد. نمونه معتبر: 09:30 یا ۱۴:۰۰",
      };
    }
    hour = parseInt(m[1], 10);
    minute = 0;
  }

  if (!s.includes(":") && !s.includes(".") && /^\d{4}$/.test(s)) {
    hour = parseInt(s.slice(0, 2), 10);
    minute = parseInt(s.slice(2), 10);
  }

  if (isPm && hour < 12) hour += 12;
  if (isAm && hour === 12) hour = 0;

  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return {
      ok: false,
      error: `ساعت باید بین ۰ تا ۲۳ باشد (دریافت شد: ${hour}).`,
    };
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    return {
      ok: false,
      error: `دقیقه باید بین ۰ تا ۵۹ باشد (دریافت شد: ${minute}).`,
    };
  }

  return {
    ok: true,
    hour,
    minute,
    text: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

// ═══════════════════════════════════════════════════════════
// ترکیب تاریخ + ساعت → Date واقعی
// ═══════════════════════════════════════════════════════════

/**

 * @param {string} dateInput
 * @param {string} timeInput
 * @param {Date} [now]
 * @returns {{ok:boolean, error?:string, date?:Date, testDate?:string, jalaliText?:string, timeText?:string}}
 */
function combineDateTime(dateInput, timeInput, now = new Date()) {
  const d = parseDate(dateInput, now);
  if (!d.ok) return { ok: false, error: d.error };

  const t = parseTime(timeInput);
  if (!t.ok) return { ok: false, error: t.error };

  const date = new Date(
    d.gregorian.year,
    d.gregorian.month - 1,
    d.gregorian.day,
    t.hour,
    t.minute,
    0,
    0,
  );

  return {
    ok: true,
    date,
    testDate: d.iso, 
    jalaliText: d.jalaliText, 
    timeText: t.text,
    gregorian: d.gregorian,
    jalali: d.jalali,
  };
}

/**
 * @param {Date|string} date
 * @param {boolean} [withTime=true]
 * @returns {string}
 */
function formatJalali(date, withTime = true) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "---";
  const j = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const base = `${j.day} ${JALALI_MONTH_NAMES[j.month - 1]} ${j.year}`;
  if (!withTime) return base;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${base} — ساعت ${hh}:${mm}`;
}

/**
 * @param {Date} [now]
 * @returns {string}
 */
function todayJalaliShort(now = new Date()) {
  const j = gregorianToJalali(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
  );
  return `${j.year}-${String(j.month).padStart(2, "0")}-${String(j.day).padStart(2, "0")}`;
}

module.exports = {
  normalizeDigits,
  jalaliToGregorian,
  gregorianToJalali,
  isJalaliLeapYear,
  jalaliMonthLength,
  isValidJalaliDate,
  parseDate,
  parseTime,
  combineDateTime,
  formatJalali,
  todayJalaliShort,
  JALALI_MONTH_NAMES,
  PERSIAN_MONTHS,
};
