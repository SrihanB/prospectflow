/**
 * Utils.gs
 * Pure helpers: normalization, validation, dates, issue codes and a replaceable clock.
 * Nothing in this file touches Sheets, Gmail or the UI, so it is fully unit-testable.
 */

/** Replaceable clock so tests can freeze time. */
const Clock = (function () {
  let fixed = null;
  return {
    now: function () { return fixed ? new Date(fixed.getTime()) : new Date(); },
    freeze: function (date) { fixed = date ? new Date(date) : null; },
  };
})();

const Util = {
  isBlank: function (v) {
    return v === null || v === undefined || (typeof v === 'string' && v.trim() === '') ||
      (typeof v === 'number' && isNaN(v));
  },

  /** Trims, collapses inner whitespace, strips non-breaking spaces. Non-strings pass through. */
  clean: function (v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v;
    if (typeof v !== 'string') return v;
    return v.replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  },

  str: function (v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString();
    return String(v).trim();
  },

  /** Lowercase, alphanumerics only - used to compare header names and enum-like values. */
  slug: function (v) {
    return Util.str(v).toLowerCase().replace(/[^a-z0-9]/g, '');
  },

  /** "https://www.Acme.io/about?x=1" -> "acme.io". Returns '' when no plausible domain. */
  normalizeDomain: function (url) {
    let s = Util.str(url).toLowerCase();
    if (!s) return '';
    s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\d?\./, '');
    s = s.split(/[\/?#\s]/)[0].replace(/:\d+$/, '').replace(/\.$/, '');
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
  },

  /** "Acme Robotics, Inc." -> "acme robotics". Used only for duplicate matching. */
  normalizeCompanyName: function (name) {
    let s = Util.str(name).toLowerCase().replace(/&/g, ' and ');
    s = s.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const suffixes = ['inc', 'incorporated', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co',
      'company', 'gmbh', 'plc', 'pvt', 'private', 'pte', 'labs', 'hq', 'the'];
    const words = s.split(' ').filter(function (w) { return w && suffixes.indexOf(w) === -1; });
    return words.join(' ');
  },

  normalizePersonName: function (name) {
    return Util.str(name).toLowerCase().replace(/[^a-zÀ-ɏ ]/g, '').replace(/\s+/g, ' ').trim();
  },

  /** Pragmatic RFC 5322 subset. Requires a dotted domain with an alphabetic TLD of 2+ chars. */
  isValidEmail: function (email) {
    const s = Util.str(email);
    if (!s || s.length > 254) return false;
    return /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,63}$/.test(s) &&
      s.indexOf('..') === -1;
  },

  emailDomain: function (email) {
    const s = Util.str(email).toLowerCase();
    const at = s.lastIndexOf('@');
    return at === -1 ? '' : s.slice(at + 1);
  },

  /** True when a domain equals, or is a subdomain of, any entry in the list. */
  domainInList: function (domain, list) {
    const d = Util.str(domain).toLowerCase();
    if (!d) return false;
    return (list || []).some(function (entry) {
      const e = Util.str(entry).toLowerCase().replace(/^@/, '').replace(/^\*\./, '');
      return e && (d === e || d.slice(-(e.length + 1)) === '.' + e);
    });
  },

  /**
   * Parses employee counts as exported by common tools:
   *   250 | "1,200" | "51-200" | "51 - 200" | "201+" | "10k"
   * Returns {min, max, display} or null when unparseable.
   */
  parseEmployeeCount: function (v) {
    if (typeof v === 'number' && isFinite(v) && v >= 0) {
      return { min: Math.round(v), max: Math.round(v), display: String(Math.round(v)) };
    }
    const s = Util.str(v).toLowerCase().replace(/,/g, '').replace(/employees?/g, '').trim();
    if (!s) return null;
    const toNum = function (t) {
      const m = /^(\d+(?:\.\d+)?)(k)?$/.exec(t.trim());
      return m ? Math.round(parseFloat(m[1]) * (m[2] ? 1000 : 1)) : NaN;
    };
    let m = /^(\d+(?:\.\d+)?k?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?k?)$/.exec(s);
    if (m) {
      const a = toNum(m[1]), b = toNum(m[2]);
      if (!isNaN(a) && !isNaN(b) && a <= b) return { min: a, max: b, display: a + '-' + b };
      return null;
    }
    m = /^(\d+(?:\.\d+)?k?)\s*\+$/.exec(s);
    if (m) {
      const a = toNum(m[1]);
      return isNaN(a) ? null : { min: a, max: Infinity, display: a + '+' };
    }
    const n = toNum(s);
    return isNaN(n) ? null : { min: n, max: n, display: String(n) };
  },

  /** First token of a full name, title-cased. "maya o'neil" -> "Maya". */
  firstNameOf: function (fullName) {
    const s = Util.str(fullName).split(/\s+/)[0] || '';
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  },

  /** Splits comma / newline separated lists, trims, drops blanks. */
  splitList: function (v) {
    if (Array.isArray(v)) return v.map(Util.str).filter(Boolean);
    return Util.str(v).split(/[,\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  },

  uniq: function (arr) {
    const seen = {};
    return arr.filter(function (x) { const k = String(x); if (seen[k]) return false; seen[k] = true; return true; });
  },

  truncate: function (s, max) {
    const t = Util.str(s);
    return t.length <= max ? t : t.slice(0, Math.max(0, max - 1)) + '…';
  },

  wordCount: function (s) {
    const t = Util.str(s);
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  },

  addDays: function (date, days) {
    const d = new Date(date.getTime());
    d.setDate(d.getDate() + days);
    return d;
  },

  startOfDay: function (date) {
    const d = new Date(date.getTime());
    d.setHours(0, 0, 0, 0);
    return d;
  },

  /** Accepts Date, ISO string or sheet date; returns Date or null. */
  toDate: function (v) {
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    if (Util.isBlank(v)) return null;
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  },

  toInt: function (v, fallback) {
    const n = parseInt(v, 10);
    return isNaN(n) ? fallback : n;
  },

  /** Escapes a string for safe inclusion inside a RegExp. */
  escapeRegExp: function (s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  },

  /** Case-insensitive whole-word-ish containment check (handles multi-word phrases). */
  containsPhrase: function (haystack, phrase) {
    const h = Util.str(haystack).toLowerCase();
    const p = Util.str(phrase).toLowerCase();
    if (!h || !p) return false;
    return new RegExp('(^|[^a-z0-9])' + Util.escapeRegExp(p) + '($|[^a-z0-9])').test(h);
  },

  formatPercent: function (numerator, denominator) {
    if (!denominator) return 'n/a';
    return (Math.round((numerator / denominator) * 1000) / 10) + '%';
  },

  /** 'Real' | 'Synthetic' for recognized values (any case), '' for blank, null for anything else. */
  normalizeOrigin: function (v) {
    const s = Util.slug(v);
    if (!s) return '';
    if (s === 'real') return DATA_ORIGIN.REAL;
    if (s === 'synthetic') return DATA_ORIGIN.SYNTHETIC;
    return null;
  },

  /** Hex SHA-256 of a string (Utilities.computeDigest returns signed bytes). */
  sha256Hex: function (s) {
    const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
    return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
  },

  safeJson: function (obj) {
    try { return JSON.stringify(obj); } catch (e) { return String(obj); }
  },
};

/**
 * Issue lists are stored in one cell as "CODE: message; CODE: message".
 * Codes make issues machine-checkable (e.g. "does this block approval?") while the
 * message keeps them readable for a non-technical user.
 */
const Issues = {
  make: function (code, message) { return { code: code, message: message }; },

  format: function (issues) {
    return (issues || []).map(function (i) { return i.code + ': ' + i.message; }).join('; ');
  },

  parse: function (text) {
    const s = Util.str(text);
    if (!s) return [];
    return s.split(/;\s+/).map(function (part) {
      const m = /^([A-Z_]+):\s*(.*)$/.exec(part.trim());
      return m ? { code: m[1], message: m[2] } : { code: 'NOTE', message: part.trim() };
    });
  },

  codes: function (text) {
    return Issues.parse(text).map(function (i) { return i.code; });
  },

  hasAny: function (text, codes) {
    const present = Issues.codes(text);
    return codes.some(function (c) { return present.indexOf(c) !== -1; });
  },
};

/** Thrown for problems the user can fix (bad config, wrong sheet). Shown verbatim in the UI. */
function UserError(message) {
  this.name = 'UserError';
  this.message = message;
  this.stack = (new Error(message)).stack;
}
UserError.prototype = Object.create(Error.prototype);
UserError.prototype.constructor = UserError;
