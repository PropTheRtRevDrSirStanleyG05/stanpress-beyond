#!/usr/bin/env node
// Generate wordpress/plugins/stanpress-ai/assets/stanpress-ai-kb.js by
// parsing the hand-checked knowledge tables out of Synthexis KeimKern
// Studio's src/pseudo_kb.rs (read as text data only; never built/run)
// and wrapping them in a faithful JS port of that module's logic
// (norm/stem/canonical/tokens, fact_answer, kb_bonus,
// commonsense_bonus). Tables are parsed, never hand-retyped: this
// script fails loudly if any expected table is missing, malformed, or
// fails the Rust module's own internal-sanity checks.
//
// Usage: node scripts/gen-stanpress-ai-kb.mjs [path-to-pseudo_kb.rs]
// Default source path: /tmp/synthexis-src/src/pseudo_kb.rs
// The generated asset is committed, so neither the site nor the tests
// need the Rust source at runtime. GPLv2+ (part of StanPress Beyond);
// the ported tables/mechanisms are MIT (Synthexis).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = process.argv[2] || "/tmp/synthexis-src/src/pseudo_kb.rs";
const OUT = join(
  root, "wordpress/plugins/stanpress-ai/assets/stanpress-ai-kb.js");

// Every const table in pseudo_kb.rs, in source order. PATTERNS is the
// negation-pattern table local to is_negated(); the rest are module
// level. EDIBLE..READABLE are single &-separated strings, not arrays.
const TABLES = [
  "IRREGULAR", "SYNONYMS", "NO_STEM", "STOPWORDS", "PATTERNS",
  "COUNTRIES", "AMBIGUOUS_CONTINENT", "ELEMENTS", "PLANETS", "ORDINALS",
  "FACT_TRIGGERS", "ASSOCIATIONS", "CATEGORIES", "QUANTITY_UNITS",
  "EVENT_YEARS", "SYNONYM_PAIRS", "ANTONYM_PAIRS", "PLAUSIBLE",
  "IMPLAUSIBLE", "EDIBLE", "INEDIBLE", "DRINKABLE", "WEARABLE",
  "READABLE", "SIZE_ORDER", "OBJECT_SIZE_ORDER", "SPEED_ORDER",
  "WORKS", "UNITS",
];

// --- Minimal Rust const-value parser ---------------------------------
// Handles exactly the shapes pseudo_kb.rs uses: `&[ ... ]` arrays of
// string literals, numbers, or tuples of those, and bare string
// literals. Comments between elements are skipped. Anything else is
// an error, so a source change cannot silently drop table entries.

function fail(msg) {
  throw new Error("gen-stanpress-ai-kb: " + msg);
}

function skipWsAndComments(src, pos) {
  for (;;) {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
    if (src.startsWith("//", pos)) {
      const nl = src.indexOf("\n", pos);
      pos = nl === -1 ? src.length : nl + 1;
      continue;
    }
    if (src.startsWith("/*", pos)) {
      const end = src.indexOf("*/", pos + 2);
      if (end === -1) fail("unterminated block comment at " + pos);
      pos = end + 2;
      continue;
    }
    return pos;
  }
}

function parseRustString(src, pos) {
  // src[pos] === '"'. Returns [decoded, nextPos].
  let out = "";
  pos++;
  for (;;) {
    if (pos >= src.length) fail("unterminated string literal");
    const ch = src[pos];
    if (ch === '"') return [out, pos + 1];
    if (ch !== "\\") {
      out += ch;
      pos++;
      continue;
    }
    const esc = src[pos + 1];
    const simple = { n: "\n", r: "\r", t: "\t", 0: "\0", "\\": "\\",
      '"': '"', "'": "'" };
    if (esc in simple) {
      out += simple[esc];
      pos += 2;
    } else if (esc === "u" && src[pos + 2] === "{") {
      const close = src.indexOf("}", pos + 3);
      if (close === -1) fail("unterminated \\u{...} escape");
      const hex = src.slice(pos + 3, close).replace(/_/g, "");
      out += String.fromCodePoint(parseInt(hex, 16));
      pos = close + 1;
    } else if (esc === "x") {
      out += String.fromCharCode(parseInt(src.slice(pos + 2, pos + 4), 16));
      pos += 4;
    } else if (esc === "\n") {
      // Rust line continuation: backslash-newline eats following ws.
      pos = skipWsAndComments(src, pos + 2);
    } else {
      fail("unsupported string escape \\" + esc + " at " + pos);
    }
  }
}

function parseRustNumber(src, pos) {
  const m = /^-?\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/.exec(src.slice(pos));
  if (!m) fail("expected number at " + pos + ": " + src.slice(pos, pos + 24));
  return [Number(m[0].replace(/_/g, "")), pos + m[0].length];
}

function parseElement(src, pos) {
  pos = skipWsAndComments(src, pos);
  const ch = src[pos];
  if (ch === '"') return parseRustString(src, pos);
  if (ch === "(") {
    const tuple = [];
    pos++;
    for (;;) {
      pos = skipWsAndComments(src, pos);
      if (src[pos] === ")") return [tuple, pos + 1];
      const [value, next] = parseElement(src, pos);
      if (Array.isArray(value)) fail("nested tuple at " + pos);
      tuple.push(value);
      pos = skipWsAndComments(src, next);
      if (src[pos] === ",") { pos++; continue; }
      if (src[pos] === ")") return [tuple, pos + 1];
      fail("expected , or ) in tuple at " + pos);
    }
  }
  if (ch === "-" || (ch >= "0" && ch <= "9")) return parseRustNumber(src, pos);
  fail("unexpected character " + JSON.stringify(ch) + " at " + pos +
    ": " + src.slice(pos, pos + 40));
}

function parseConstValue(src, pos, name) {
  pos = skipWsAndComments(src, pos);
  let value;
  if (src.startsWith("&[", pos)) {
    value = [];
    pos += 2;
    for (;;) {
      pos = skipWsAndComments(src, pos);
      if (src[pos] === "]") { pos++; break; }
      const [element, next] = parseElement(src, pos);
      value.push(element);
      pos = skipWsAndComments(src, next);
      if (src[pos] === ",") { pos++; continue; }
      if (src[pos] === "]") { pos++; break; }
      fail(name + ": expected , or ] at " + pos);
    }
  } else if (src[pos] === '"') {
    [value, pos] = parseRustString(src, pos);
  } else {
    fail(name + ": unsupported const value at " + pos +
      ": " + src.slice(pos, pos + 40));
  }
  pos = skipWsAndComments(src, pos);
  if (src[pos] !== ";") fail(name + ": expected ; after value at " + pos);
  return value;
}

function extractTables(src) {
  const tables = {};
  for (const name of TABLES) {
    const decl = new RegExp("\\bconst " + name + "\\s*:", "g");
    const matches = [...src.matchAll(decl)];
    if (matches.length !== 1) {
      fail("expected exactly one `const " + name + ":` in source, found " +
        matches.length);
    }
    const eq = src.indexOf("=", matches[0].index);
    if (eq === -1) fail(name + ": no = after declaration");
    const value = parseConstValue(src, eq + 1, name);
    // Shape check: non-empty; tuples all same arity; scalars uniform.
    if (Array.isArray(value)) {
      if (value.length === 0) fail(name + ": parsed as empty array");
      const arity = Array.isArray(value[0]) ? value[0].length : 0;
      for (const row of value) {
        if (Array.isArray(row) !== (arity > 0) ||
            (arity > 0 && row.length !== arity)) {
          fail(name + ": inconsistent element shapes");
        }
        for (const cell of Array.isArray(row) ? row : [row]) {
          if (typeof cell !== "string" && typeof cell !== "number") {
            fail(name + ": non-string/number cell " + JSON.stringify(cell));
          }
        }
      }
    } else if (typeof value !== "string" || value.length === 0) {
      fail(name + ": expected non-empty string const");
    }
    tables[name] = value;
  }
  return tables;
}

// The Rust module's own tables_are_internally_sane checks, plus the
// size floors it asserts, run at generation time.
function sanityCheck(t) {
  const bad = (msg) => fail("sanity: " + msg);
  for (const e of t.ELEMENTS) {
    if (!(e[2] >= 1 && e[2] <= 118)) bad("atomic number for " + e[0]);
    if (e[1].length > 2) bad("symbol for " + e[0]);
  }
  for (const table of ["ASSOCIATIONS", "PLAUSIBLE", "IMPLAUSIBLE"]) {
    for (const row of t[table]) {
      if (!(row[2] > 0 && row[2] <= 2)) bad(table + " weight " + row[2]);
    }
  }
  if (t.PLANETS.length !== 8) bad("PLANETS.length !== 8");
  if (!(t.COUNTRIES.length > 80)) bad("COUNTRIES.length <= 80");
  if (!(t.FACT_TRIGGERS.length > 150)) bad("FACT_TRIGGERS.length <= 150");
  if (!(t.ASSOCIATIONS.length > 100)) bad("ASSOCIATIONS.length <= 100");
  if (!(t.PLAUSIBLE.length > 100)) bad("PLAUSIBLE.length <= 100");
}

// --- Ported logic ------------------------------------------------------
// Faithful JS port of pseudo_kb.rs's non-table code. Kept as a raw
// string so the emitted asset is exactly this text; it must not
// contain backticks or dollar-brace sequences.
let LOGIC = String.raw`
	/* ---- normalisation helpers (pseudo_kb.rs) ---- */

	// First-match-wins lookup maps (Rust lookup() is a linear find, and
	// the tables contain a few duplicate keys whose first row wins).
	function firstWins(pairs) {
		var m = new Map();
		for (var i = 0; i < pairs.length; i++) {
			if (!m.has(pairs[i][0])) m.set(pairs[i][0], pairs[i][1]);
		}
		return m;
	}
	var IRREGULAR_MAP = firstWins(T.IRREGULAR);
	var SYNONYMS_MAP = firstWins(T.SYNONYMS);
	var NO_STEM_SET = new Set(T.NO_STEM);
	var STOPWORDS_SET = new Set(T.STOPWORDS);
	var AMBIGUOUS_CONTINENT_SET = new Set(T.AMBIGUOUS_CONTINENT);

	// Lowercase, replace every non-alphanumeric run with one space, trim.
	function norm(s) {
		var out = '';
		var lastSpace = true;
		for (var ch of String(s)) {
			if (/[\p{L}\p{N}]/u.test(ch)) {
				out += ch.toLowerCase();
				lastSpace = false;
			} else if (!lastSpace) {
				out += ' ';
				lastSpace = true;
			}
		}
		return out.replace(/ +$/, '');
	}

	function undouble(base) {
		var n = base.length;
		if (n >= 2 && base[n - 1] === base[n - 2] &&
				'aeiouls'.indexOf(base[n - 1]) === -1) {
			return base.slice(0, n - 1);
		}
		return base;
	}

	// Light suffix stemmer: plurals and common verb endings only.
	function stem(w) {
		if (w.length <= 3 || NO_STEM_SET.has(w)) return w;
		var s = w, base, i, suf;
		if (s.endsWith('ies')) {
			base = s.slice(0, -3);
			if (base.length >= 2) return base + 'y';
		}
		if (s.endsWith('ing')) {
			base = s.slice(0, -3);
			if (base.length >= 3) {
				s = undouble(base);
				// making -> make, writing -> write (known patterns only)
				if (['mak', 'tak', 'writ', 'rid', 'driv', 'giv', 'liv',
						'mov', 'us', 'clos', 'danc', 'bak'].indexOf(s) !== -1) {
					s += 'e';
				}
				return s;
			}
		}
		if (s.endsWith('ied')) {
			base = s.slice(0, -3);
			if (base.length >= 2) return base + 'y';
		}
		if (s.endsWith('ed')) {
			base = s.slice(0, -2);
			if (base.length >= 3 && !base.endsWith('e')) return undouble(base);
			if (base.length >= 3) return base;
		}
		var suffixes = ['ches', 'shes', 'sses', 'xes', 'zes', 'oes'];
		for (i = 0; i < suffixes.length; i++) {
			suf = suffixes[i];
			if (s.endsWith(suf)) {
				base = s.slice(0, -suf.length);
				if (base.length >= 2) return base;
			}
		}
		if (s.endsWith('es')) {
			base = s.slice(0, -2);
			if (base.length >= 3 &&
					(base.endsWith('s') || base.endsWith('x') || base.endsWith('z'))) {
				return base;
			}
		}
		if (s.endsWith('s') && !s.endsWith('ss') && !s.endsWith('us') &&
				!s.endsWith('is') && s.length >= 4) {
			s = s.slice(0, -1);
		}
		return s;
	}

	// Synonym / hypernym / inflection normalisation (memoized, as in Rust).
	var canonicalCache = new Map();
	function canonical(word) {
		var hit = canonicalCache.get(word);
		if (hit !== undefined) return hit;
		var out = canonicalUncached(word);
		canonicalCache.set(word, out);
		return out;
	}
	function canonicalUncached(word) {
		var n = norm(word);
		if (!n) return n;
		// Whole-phrase synonym first (e.g. "train station", "per cent").
		if (SYNONYMS_MAP.has(n)) return SYNONYMS_MAP.get(n);
		return n.split(' ').map(function (tok) {
			if (IRREGULAR_MAP.has(tok)) return IRREGULAR_MAP.get(tok);
			if (SYNONYMS_MAP.has(tok)) return SYNONYMS_MAP.get(tok);
			var st = stem(tok);
			if (IRREGULAR_MAP.has(st)) return IRREGULAR_MAP.get(st);
			if (SYNONYMS_MAP.has(st)) return SYNONYMS_MAP.get(st);
			return st;
		}).join(' ');
	}

	// Canonical tokens of a text, stopwords removed when contentOnly.
	// Short table phrases are memoized (the hot path in MC scoring).
	var tokensCache = new Map();
	function tokens(s, contentOnly) {
		if (s.length < 96) {
			var key = s + '\u0001' + (contentOnly ? '1' : '0');
			var hit = tokensCache.get(key);
			if (hit !== undefined) return hit.slice();
			var out = tokensUncached(s, contentOnly);
			tokensCache.set(key, out);
			return out.slice();
		}
		return tokensUncached(s, contentOnly);
	}
	function tokensUncached(s, contentOnly) {
		var out = [];
		var parts = norm(s).split(' ');
		for (var i = 0; i < parts.length; i++) {
			if (!parts[i]) continue;
			var canon = canonical(parts[i]).split(' ');
			for (var j = 0; j < canon.length; j++) {
				if (!contentOnly || !STOPWORDS_SET.has(canon[j])) out.push(canon[j]);
			}
		}
		return out;
	}

	var tokenSetCache = new WeakMap();
	function tokenSet(arr) {
		var set = tokenSetCache.get(arr);
		if (!set) { set = new Set(arr); tokenSetCache.set(arr, set); }
		return set;
	}

	// Does text contain phrase (after canonicalisation of both)?
	// Multi-word phrases match when all their content tokens are present.
	function containsPhrase(textTokens, phrase) {
		var set = tokenSet(textTokens);
		var pt = tokens(phrase, true);
		if (pt.length === 0) {
			// Phrase was all stopwords: fall back to raw token presence.
			pt = tokens(phrase, false);
			return pt.length > 0 && pt.every(function (t) { return set.has(t); });
		}
		return pt.every(function (t) { return set.has(t); });
	}

	// Any of the |-separated alternatives present in the token list?
	var anyOfCache = new Map();
	function anyOf(textTokens, alternatives) {
		var key = textTokens.join(' ') + '\u0001' + alternatives;
		var hit = anyOfCache.get(key);
		if (hit !== undefined) return hit;
		var out = alternatives.split('|').some(function (alt) {
			return containsPhrase(textTokens, alt.trim());
		});
		if (anyOfCache.size > 200000) anyOfCache.clear();
		anyOfCache.set(key, out);
		return out;
	}

	// First number (integer, decimal, or signed) in raw text.
	function firstNumber(s) {
		var cur = '';
		var seenDigit = false;
		for (var ch of String(s)) {
			if ((ch >= '0' && ch <= '9') ||
					(ch === '.' && seenDigit && cur.indexOf('.') === -1) ||
					((ch === '-' || ch === '+') && cur === '')) {
				if (ch >= '0' && ch <= '9') seenDigit = true;
				cur += ch;
			} else if (seenDigit) {
				break;
			} else {
				cur = '';
			}
		}
		if (!seenDigit) return null;
		var v = parseFloat(cur);
		return isNaN(v) ? null : v;
	}

	function allNumbers(s) {
		var out = [];
		var cur = '';
		var seen = false;
		var text = String(s) + ' ';
		for (var ch of text) {
			if ((ch >= '0' && ch <= '9') ||
					(ch === '.' && seen && cur.indexOf('.') === -1)) {
				if (ch >= '0' && ch <= '9') seen = true;
				cur += ch;
			} else {
				if (seen) {
					var v = parseFloat(cur);
					if (!isNaN(v)) out.push(v);
				}
				cur = '';
				seen = false;
			}
		}
		return out;
	}

	// Is the stem negated ("which is NOT", "EXCEPT", "which is false")?
	function isNegated(question) {
		var q = ' ' + norm(question) + ' ';
		return T.PATTERNS.some(function (p) { return q.indexOf(p) !== -1; });
	}

	// Ordered contiguous match of a phrase in a content-token sequence.
	function containsOrdered(seq, phrase) {
		var pt = tokens(phrase, true);
		if (pt.length === 0 || pt.length > seq.length) return false;
		for (var i = 0; i + pt.length <= seq.length; i++) {
			var ok = true;
			for (var j = 0; j < pt.length; j++) {
				if (seq[i + j] !== pt[j]) { ok = false; break; }
			}
			if (ok) return true;
		}
		return false;
	}

	// 1.0 ordered phrase match, 0.5 unordered token co-occurrence, else 0.
	function termMatchFactor(choiceTokens, alternatives) {
		var seq = choiceTokens.filter(function (t) { return !STOPWORDS_SET.has(t); });
		var unordered = false;
		var alts = alternatives.split('|');
		for (var i = 0; i < alts.length; i++) {
			var alt = alts[i].trim();
			if (containsOrdered(seq, alt)) return 1.0;
			if (containsPhrase(choiceTokens, alt)) unordered = true;
		}
		return unordered ? 0.5 : 0.0;
	}

	function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

	function fmtNumber(v) {
		if (Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) < 1e15) {
			return String(Math.round(v));
		}
		if (Math.abs(v) >= 0.01 && Math.abs(v) < 100000.0) {
			return v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
		}
		// Rust LowerExp: no '+' in the exponent.
		return v.toExponential(6).replace('e+', 'e');
	}

	// Longest table name (by token count) present in the question tokens.
	function longestPresent(q, names) {
		var best = null;
		var bestLen = 0;
		for (var i = 0; i < names.length; i++) {
			var n = tokens(names[i], true).length;
			if (n > bestLen && containsPhrase(q, names[i])) {
				best = names[i];
				bestLen = n;
			}
		}
		return best;
	}
`;

LOGIC += String.raw`
	/* ---- fact_answer ---- */

	// Direct answer string when the question matches a known fact
	// pattern, else null. Declines rather than guessing. (Memoized.)
	var factCache = new Map();
	function factAnswer(question) {
		if (question == null) return null;
		question = String(question);
		if (factCache.has(question)) return factCache.get(question);
		var out = factAnswerUncached(question);
		factCache.set(question, out);
		return out;
	}
	function factAnswerUncached(question) {
		var q = tokens(question, false);
		var qn = ' ' + norm(question) + ' ';
		function has(alts) { return anyOf(q, alts); }
		var i, c, country, cap;

		// Geography: capital / continent / currency, both directions.
		if (has('capital')) {
			if (has('which country|what country|which nation|what nation')) {
				cap = longestPresent(q, T.COUNTRIES.map(function (r) { return r[1]; }));
				if (cap !== null) {
					c = T.COUNTRIES.find(function (r) { return r[1] === cap; });
					if (c) return c[0];
				}
			}
			country = longestPresent(q, T.COUNTRIES.map(function (r) { return r[0]; }));
			if (country !== null) {
				c = T.COUNTRIES.find(function (r) { return r[0] === country; });
				if (c) return c[1];
			}
		}
		if (has('continent')) {
			country = longestPresent(q, T.COUNTRIES.map(function (r) { return r[0]; }));
			if (country !== null && !AMBIGUOUS_CONTINENT_SET.has(country)) {
				c = T.COUNTRIES.find(function (r) { return r[0] === country; });
				if (c) return c[2];
			}
		}
		if (has('currency|money used|legal tender')) {
			if (has('which country|what country')) {
				// Reverse lookup only when the currency is unambiguous.
				for (i = 0; i < T.COUNTRIES.length; i++) {
					c = T.COUNTRIES[i];
					if (c[3] !== 'euro' && containsPhrase(q, c[3]) &&
							T.COUNTRIES.filter(function (x) { return x[3] === c[3]; }).length === 1) {
						return c[0];
					}
				}
			}
			country = longestPresent(q, T.COUNTRIES.map(function (r) { return r[0]; }));
			if (country !== null) {
				c = T.COUNTRIES.find(function (r) { return r[0] === country; });
				if (c) return c[3];
			}
		}

		// Chemistry: symbol / atomic number / protons / electrons.
		if (has('symbol|atomic number|protons|electrons in a neutral|element')) {
			// Longest element name present wins; ties go to the later
			// row, matching Rust Iterator::max_by_key.
			var elem = null;
			for (i = 0; i < T.ELEMENTS.length; i++) {
				if (containsPhrase(q, T.ELEMENTS[i][0]) &&
						(elem === null || T.ELEMENTS[i][0].length >= elem[0].length)) {
					elem = T.ELEMENTS[i];
				}
			}
			if (elem !== null) {
				if (has('atomic number|how many protons|number of protons|protons in')) {
					return String(elem[2]);
				}
				if (has('electrons in a neutral|neutral atom electrons')) {
					return String(elem[2]);
				}
				if (has('symbol')) return elem[1];
			}
			// Reverse: symbol token (case-sensitive) -> element name.
			if (has('symbol|element')) {
				var raws = question.split(/[^\p{L}\p{N}]+/u);
				for (i = 0; i < raws.length; i++) {
					var raw = raws[i];
					if (!raw) continue;
					var e = T.ELEMENTS.find(function (r) { return r[1] === raw; });
					if (e) {
						// Single-letter symbols collide with pronouns /
						// variables; require an uppercase letter.
						if (raw.length === 2 || /^[A-Z]+$/.test(raw)) return e[0];
					}
				}
			}
		}

		// Planets by ordinal position.
		if (has('planet') && has('sun|order from')) {
			for (i = 0; i < T.ORDINALS.length; i++) {
				if (qn.indexOf(' ' + T.ORDINALS[i][0] + ' ') !== -1) {
					return T.PLANETS[T.ORDINALS[i][1] - 1];
				}
			}
		}
		if (qn.indexOf(' how many planets') !== -1 ||
				qn.indexOf(' number of planets') !== -1) {
			return '8';
		}

		// Unit conversion: "how many X in a Y" / "convert ...".
		if (has('how many|convert|conversion')) {
			var found = T.UNITS.filter(function (u) { return containsPhrase(q, u[0]); });
			// Two distinct units of one dimension, in stem order:
			// "how many centimetres in a metre" -> target first.
			var ordered = [];
			var normToks = norm(question).split(' ');
			for (i = 0; i < normToks.length; i++) {
				var tok = normToks[i];
				var canon = canonical(tok);
				for (var j = 0; j < found.length; j++) {
					var u = found[j];
					if ((tok === u[0] || canon === canonical(u[0])) &&
							!ordered.some(function (x) {
								return canonical(x[0]) === canonical(u[0]);
							})) {
						ordered.push(u);
					}
				}
			}
			if (ordered.length >= 2) {
				// "how many X in a Y": target first.
				// "convert N Y to X": source first.
				var target = has('convert') ? ordered[1] : ordered[0];
				var source = has('convert') ? ordered[0] : ordered[1];
				if (target[1] === source[1] && target[0] !== source[0]) {
					var amount = firstNumber(question);
					if (amount === null) amount = 1.0;
					return fmtNumber(amount * source[2] / target[2]);
				}
			}
		}

		// Authors / artists / composers.
		if (has('who wrote|who painted|who composed|who created|author of|' +
				'artist who|composer of|written by|painted by|composed by')) {
			var title = longestPresent(q, T.WORKS.map(function (w) { return w[0]; }));
			if (title !== null) {
				var w = T.WORKS.find(function (r) { return r[0] === title; });
				if (w) return w[1];
			}
		}

		// Direct fact triggers: longest matching trigger wins, so
		// specific facts beat generic ones.
		var best = null;
		var bestLen = 0;
		for (i = 0; i < T.FACT_TRIGGERS.length; i++) {
			var alts = T.FACT_TRIGGERS[i][0].split('|');
			for (var k = 0; k < alts.length; k++) {
				var alt = alts[k].trim();
				if (containsPhrase(q, alt)) {
					var len = tokens(alt, true).length;
					if (len <= 1 &&
							!has('what|which|define|definition|meaning|called|known as')) {
						continue;
					}
					if (best === null || len > bestLen) {
						best = T.FACT_TRIGGERS[i][1];
						bestLen = len;
					}
				}
			}
		}
		if (best !== null) return best;
		return null;
	}

	// How well a choice matches a known answer: 1.0 exact/contained,
	// ~0.6 partial, 0.0 no match, negative for an explicitly negated match.
	function answerMatch(choice, answer) {
		var primary = answer.split('(')[0].trim();
		// Numeric answers.
		var ansNums = allNumbers(primary);
		var choiceNums = allNumbers(choice);
		if (ansNums.length > 0 && choiceNums.length > 0) {
			for (var i = 0; i < ansNums.length; i++) {
				for (var j = 0; j < choiceNums.length; j++) {
					var tol = Math.max(Math.abs(ansNums[i]) * 0.02, 0.011);
					if (Math.abs(ansNums[i] - choiceNums[j]) <= tol) return 1.0;
				}
			}
			// Both numeric but different: a clear mismatch, unless the
			// choice also names the answer in words (handled below).
			if (tokens(primary, true).every(function (t) { return /^[0-9]+$/.test(t); })) {
				return 0.0;
			}
		}
		// Element symbol <-> name cross-match.
		for (var e = 0; e < T.ELEMENTS.length; e++) {
			var el = T.ELEMENTS[e];
			if (primary === el[1] && containsPhrase(tokens(choice, false), el[0])) {
				return 0.6;
			}
			if (primary.toLowerCase() === el[0].toLowerCase() &&
					choice.split(/[^\p{L}\p{N}]+/u).some(function (t) { return t === el[1]; })) {
				return 0.6;
			}
		}
		var ansToks = tokens(primary, true);
		var choiceToks = tokens(choice, false);
		if (ansToks.length === 0 || choiceToks.length === 0) return 0.0;
		var choiceSet = tokenSet(choiceToks);
		var negatedChoice = choiceToks.some(function (t) {
			return t === 'not' || t === 'never' || t === 'no';
		});
		var present = ansToks.filter(function (t) { return choiceSet.has(t); }).length;
		var frac = present / ansToks.length;
		var score;
		if (frac >= 0.99) score = 1.0;
		else if (frac >= 0.66) score = 0.8;
		else if (frac >= 0.5) score = 0.6;
		else if (frac > 0.0) score = 0.3 * frac * 2.0;
		else score = 0.0;
		return negatedChoice && score > 0.3 ? -score : score;
	}
`;

LOGIC += String.raw`
	/* ---- kb_bonus ---- */

	// Factual-knowledge bonus for one choice, roughly -3.0..=+6.0.
	// Returns 0.0 when the knowledge base has nothing to say.
	function kbBonus(question, choice) {
		if (question == null || choice == null) return 0.0;
		question = String(question);
		choice = String(choice);
		if (!question.trim() || !choice.trim()) return 0.0;
		var q = tokens(question, false);
		var c = tokens(choice, false);
		var neg = isNegated(question);
		var score = 0.0;
		var i;

		// "None / all of the above" carry no content to match.
		var metaChoice = anyOf(c,
			'none of the above|all of the above|none of these|all of these');

		// 1) Direct fact match / contradiction.
		var answer = factAnswer(question);
		if (answer !== null) {
			if (metaChoice) {
				// A known concrete answer exists, so "none" is wrong;
				// "all" is unknowable from one choice — leave neutral.
				if (anyOf(c, 'none of the above|none of these')) {
					score += neg ? 1.0 : -2.0;
				}
			} else {
				var m = answerMatch(choice, answer);
				if (m > 0.3) score += neg ? -4.0 * m : 5.0 * m;
				else if (m < -0.3) score += neg ? 2.0 : -2.0;
				else score += neg ? 0.4 : -1.2; // known answer, not stated
			}
		}

		// 2) Topical associations (capped).
		var assoc = 0.0;
		for (i = 0; i < T.ASSOCIATIONS.length; i++) {
			if (anyOf(q, T.ASSOCIATIONS[i][0])) {
				assoc += T.ASSOCIATIONS[i][2] * termMatchFactor(c, T.ASSOCIATIONS[i][1]);
			}
		}
		assoc = Math.min(assoc, 3.0);
		score += neg ? -0.6 * assoc : assoc;

		// 3) Categories, both directions (capped, sign flips when negated).
		var category = 0.0;
		var asksCategory = anyOf(q,
			'which|what|example|following|type of|kind of|classified|belongs|category|is a|are a');
		// Classification stems ask for the category of a named member;
		// the forward rule would credit e.g. "fish" merely for being an
		// animal, so disable it there.
		var classificationQ = anyOf(q,
			'classified|belongs|category does|group does|type of animal|kind of animal|class does');
		// Most specific category named in the stem wins the forward rule:
		// "which noble gas" must not credit oxygen merely for being a gas.
		function catLen(cat) {
			var best = 0;
			var alts = cat.split('|');
			for (var k = 0; k < alts.length; k++) {
				var alt = alts[k].trim();
				if (containsPhrase(q, alt)) {
					best = Math.max(best, tokens(alt, true).length);
				}
			}
			return best;
		}
		var maxCatLen = 0;
		for (i = 0; i < T.CATEGORIES.length; i++) {
			maxCatLen = Math.max(maxCatLen, catLen(T.CATEGORIES[i][0]));
		}
		for (i = 0; i < T.CATEGORIES.length; i++) {
			var cat = T.CATEGORIES[i][0];
			var members = T.CATEGORIES[i][1];
			var catInQ = anyOf(q, cat);
			var memberInC = anyOf(c, members);
			if (!classificationQ && catInQ && memberInC && asksCategory &&
					catLen(cat) >= maxCatLen) {
				category = Math.max(category, 2.5);
			}
			// Reverse: stem names a member, choice names the category.
			if (anyOf(q, members) && anyOf(c, cat) &&
					anyOf(q, 'classified|type of|kind of|belongs|category|example of|is a|are')) {
				category = Math.max(category, 2.5);
			}
		}
		if (category === 0.0 && asksCategory) {
			// Stem asks for a known category, choice is a known member
			// of a different category only: mild evidence against.
			var askedKnown = T.CATEGORIES.some(function (r) { return anyOf(q, r[0]); });
			var choiceKnownMember = T.CATEGORIES.some(function (r) { return anyOf(c, r[1]); });
			if (askedKnown && choiceKnownMember && !metaChoice) category = -1.0;
		}
		score += neg ? -category : category;

		// 4) Units: right quantity's unit vs another quantity's unit.
		var unitScore = 0.0;
		if (anyOf(q, 'unit|measured in|measure|measurement|expressed in')) {
			for (i = 0; i < T.QUANTITY_UNITS.length; i++) {
				var quantity = T.QUANTITY_UNITS[i][0];
				var units = T.QUANTITY_UNITS[i][1];
				if (anyOf(q, quantity)) {
					if (anyOf(c, units)) {
						unitScore = Math.max(unitScore, 2.0);
					} else if (T.QUANTITY_UNITS.some(function (r) {
						return r[0] !== quantity && anyOf(c, r[1]);
					})) {
						unitScore = Math.min(unitScore, -1.2);
					}
				}
			}
		}
		score += neg ? -unitScore : unitScore;

		// 5) Event years.
		var choiceYears = allNumbers(choice).filter(function (v) {
			return v >= 400.0 && v <= 2100.0 && v % 1 === 0.0;
		});
		if (choiceYears.length > 0 &&
				(anyOf(q, 'when|what year|which year|in what year|date') ||
					tokens(choice, true).length <= 6)) {
			for (i = 0; i < T.EVENT_YEARS.length; i++) {
				if (anyOf(q, T.EVENT_YEARS[i][0])) {
					if (choiceYears.some(function (y) { return y === T.EVENT_YEARS[i][1]; })) {
						score += neg ? -3.0 : 3.0;
					} else {
						score += neg ? 0.5 : -1.5;
					}
					break;
				}
			}
		}

		// 6) Vocabulary: synonym / antonym questions.
		function vocab(pairs) {
			return pairs.some(function (p) {
				return (containsPhrase(q, p[0]) && containsPhrase(c, p[1])) ||
					(containsPhrase(q, p[1]) && containsPhrase(c, p[0]));
			});
		}
		if (anyOf(q, 'synonym|similar meaning|closest in meaning|same meaning|means the same')) {
			if (vocab(T.SYNONYM_PAIRS)) score += neg ? -2.5 : 3.0;
			else if (vocab(T.ANTONYM_PAIRS)) score += neg ? 1.0 : -2.0;
		} else if (anyOf(q, 'antonym|opposite meaning|opposite of|opposite in meaning')) {
			if (vocab(T.ANTONYM_PAIRS)) score += neg ? -2.5 : 3.0;
			else if (vocab(T.SYNONYM_PAIRS)) score += neg ? 1.0 : -2.0;
		}

		// 7) Country -> capital / continent / currency association
		// (soft version of the hard fact, for differently-worded stems).
		var geo = 0.0;
		for (i = 0; i < T.COUNTRIES.length; i++) {
			if (containsPhrase(q, T.COUNTRIES[i][0])) {
				if (containsPhrase(c, T.COUNTRIES[i][1])) geo += 1.2;
				if (containsPhrase(c, T.COUNTRIES[i][2])) geo += 0.8;
				if (containsPhrase(c, T.COUNTRIES[i][3])) geo += 0.8;
			}
		}
		geo = Math.min(geo, 2.0);
		score += neg ? -0.6 * geo : geo;

		return clamp(score, -3.0, 6.0);
	}

	/* ---- commonsense_bonus ---- */

	// Commonsense plausibility bonus for one choice, roughly
	// -4.0..=+4.0, 0.0 when nothing applies.
	function commonsenseBonus(question, choice) {
		if (question == null || choice == null) return 0.0;
		question = String(question);
		choice = String(choice);
		if (!question.trim() || !choice.trim()) return 0.0;
		var q = tokens(question, false);
		var c = tokens(choice, false);
		var score = 0.0;
		var i;

		// Plausible / implausible pattern tables (each capped).
		var plausible = 0.0;
		for (i = 0; i < T.PLAUSIBLE.length; i++) {
			if (anyOf(q, T.PLAUSIBLE[i][0])) {
				plausible += T.PLAUSIBLE[i][2] * termMatchFactor(c, T.PLAUSIBLE[i][1]);
			}
		}
		var implausible = 0.0;
		for (i = 0; i < T.IMPLAUSIBLE.length; i++) {
			if (anyOf(q, T.IMPLAUSIBLE[i][0])) {
				implausible += T.IMPLAUSIBLE[i][2] * termMatchFactor(c, T.IMPLAUSIBLE[i][1]);
			}
		}
		score += Math.min(plausible, 3.0) - Math.min(implausible, 3.0);

		// Category-error checks for everyday actions.
		if (anyOf(q, 'eat|eating|food|hungry|snack|breakfast|lunch|dinner|meal')) {
			if (anyOf(c, T.EDIBLE)) score += 1.0;
			else if (anyOf(c, T.INEDIBLE)) score -= 1.8;
		}
		if (anyOf(q, 'drink|drinking|thirsty|beverage')) {
			if (anyOf(c, T.DRINKABLE)) score += 1.0;
			else if (anyOf(c, T.INEDIBLE)) score -= 1.5;
		}
		if (anyOf(q, 'wear|wearing|put on clothes|dress in')) {
			if (anyOf(c, T.WEARABLE)) score += 1.0;
			else if (anyOf(c, T.EDIBLE) || anyOf(c, T.INEDIBLE)) score -= 1.2;
		}
		if (anyOf(q, 'read|reading')) {
			if (anyOf(c, T.READABLE)) score += 1.0;
			else if (anyOf(c, T.INEDIBLE) && !anyOf(c, T.READABLE)) score -= 1.2;
		}
		if (anyOf(q, 'sit on|sit in|take a seat')) {
			if (anyOf(c, 'chair|sofa|bench|stool|seat|bed|floor cushion')) score += 1.0;
			else if (anyOf(c, 'knife|fire|water pool|ceiling|wall top')) score -= 1.5;
		}
		if (anyOf(q, 'sleep in|sleep on|go to sleep')) {
			if (anyOf(c, 'bed|sofa|couch|tent|hammock|mattress')) score += 1.0;
			else if (anyOf(c, 'bathtub water|standing up|bicycle|tree branch')) score -= 1.2;
		}

		// Size / speed comparisons. The choice names one entity; the
		// stem names the comparison set (or one entity to compare against).
		function rankBonus(order) {
			var choiceRank = -1;
			var stemRanks = [];
			for (var k = 0; k < order.length; k++) {
				if (choiceRank === -1 && containsPhrase(c, order[k])) choiceRank = k;
				if (containsPhrase(q, order[k])) stemRanks.push(k);
			}
			if (choiceRank === -1 || stemRanks.length === 0) return 0.0;
			var max = Math.max.apply(null, stemRanks);
			var min = Math.min.apply(null, stemRanks);
			if (stemRanks.indexOf(choiceRank) !== -1) {
				// Choice is one of the compared entities.
				if (choiceRank === max && max !== min) return 2.0;
				if (choiceRank === min && max !== min) return -2.0;
				return 0.0;
			}
			// Choice is a new entity vs the stem's entity.
			return clamp((choiceRank - max) * 0.35, -2.0, 2.0);
		}
		if (anyOf(q, 'larger|bigger|heavier|taller|biggest|largest|heaviest|tallest')) {
			// Use whichever scale matched the choice (rankBonus returns
			// 0 for a non-matching scale, and a genuine negative only
			// when the choice is on that scale).
			var a = rankBonus(T.SIZE_ORDER);
			var b = rankBonus(T.OBJECT_SIZE_ORDER);
			score += a !== 0.0 ? a : b;
		} else if (anyOf(q, 'smaller|lighter|shorter|smallest|lightest|shortest')) {
			var a2 = rankBonus(T.SIZE_ORDER);
			var b2 = rankBonus(T.OBJECT_SIZE_ORDER);
			score -= a2 !== 0.0 ? a2 : b2;
		} else if (anyOf(q, 'faster|quickest|fastest|speedier')) {
			score += rankBonus(T.SPEED_ORDER);
		} else if (anyOf(q, 'slower|slowest')) {
			score -= rankBonus(T.SPEED_ORDER);
		}

		// Absolute claims in a choice are a weak implausibility cue in
		// everyday-commonsense stems (not in factual ones — keep tiny).
		if (anyOf(c, 'always|never|everyone|nobody|no one|impossible for anyone') &&
				anyOf(q, 'usually|typically|generally|most people|everyday')) {
			score -= 0.3;
		}

		// Negated / "which is unsafe" stems invert plausibility.
		if (isNegated(question) ||
				anyOf(q, 'unsafe|avoid doing|dangerous practice|should avoid|not safe')) {
			score = -0.8 * score;
		}
		return clamp(score, -4.0, 4.0);
	}
`;

LOGIC += String.raw`
	/* ---- public API ---- */

	// Entry counts per ported table (string tables count their
	// |-separated alternatives), computed from the tables themselves.
	var statsTables = {};
	var statsTotal = 0;
	Object.keys(T).forEach(function (name) {
		var n = typeof T[name] === 'string'
			? T[name].split('|').length
			: T[name].length;
		statsTables[name] = n;
		statsTotal += n;
	});
	var stats = {
		source: 'Synthexis KeimKern Studio src/pseudo_kb.rs',
		tables: statsTables,
		totalEntries: statsTotal,
	};

	var api = {
		factAnswer: factAnswer,
		kbBonus: kbBonus,
		commonsenseBonus: commonsenseBonus,
		stats: stats,
	};
	global.StanPressAIKB = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
`;

// --- Assemble and write the asset --------------------------------------

const HEADER = `/**
 * Orion-Synthexis knowledge-base module (lazy-loaded) by STANBEYOND.
 *
 * GENERATED FILE — do not edit by hand. Regenerate with:
 *   node scripts/gen-stanpress-ai-kb.mjs [path-to-pseudo_kb.rs]
 *
 * Faithful JS port of Synthexis KeimKern Studio's src/pseudo_kb.rs
 * (2,887 lines): hand-checked general-knowledge and commonsense
 * tables plus the fact_answer / kb_bonus / commonsense_bonus scoring
 * logic, including canonicalisation (synonyms, irregular inflections,
 * light stemming), negation handling, and memoization. Every table
 * below was parsed out of the Rust source by the generator script,
 * never hand-retyped. The tables contain general textbook / everyday
 * knowledge only — no benchmark questions, answer labels, or
 * training data — and must stay that way.
 *
 * Scoring contract (as in the Rust module): callers add the returned
 * bonus to a choice's base score. kbBonus is roughly -3.0..=+6.0
 * (known-fact match about +5, contradiction about -1, topical
 * association up to about +3; exactly 0.0 when nothing applies).
 * commonsenseBonus is roughly -4.0..=+4.0 (0.0 when nothing
 * applies). factAnswer returns a direct answer string or null,
 * declining rather than guessing. Negated stems invert the signals.
 *
 * Exposes global.StanPressAIKB = { factAnswer, kbBonus,
 * commonsenseBonus, stats } and module.exports for tests.
 * GPL-2.0-or-later (part of StanPress Beyond); tables/mechanisms MIT.
 */
`;

function main() {
  let src;
  try {
    src = readFileSync(SRC, "utf8");
  } catch {
    fail("cannot read Rust source at " + SRC +
      " — pass its path: node scripts/gen-stanpress-ai-kb.mjs <pseudo_kb.rs>");
  }
  const tables = extractTables(src);
  sanityCheck(tables);

  const tableLines = TABLES.map(
    (name) => "\t" + name + ": " + JSON.stringify(tables[name]) + ",");
  const asset =
    HEADER +
    "(function (global) {\n\t'use strict';\n\n" +
    "\t/* Tables parsed from pseudo_kb.rs by gen-stanpress-ai-kb.mjs. */\n" +
    "\tvar T = {\n" + tableLines.join("\n") + "\n\t};\n" +
    LOGIC +
    "})(typeof window !== 'undefined' ? window : globalThis);\n";

  writeFileSync(OUT, asset);
  const bytes = Buffer.byteLength(asset, "utf8");
  const gz = gzipSync(Buffer.from(asset, "utf8"), { level: 9 }).length;
  console.log("wrote " + OUT);
  for (const name of TABLES) {
    const v = tables[name];
    const n = typeof v === "string" ? v.split("|").length : v.length;
    console.log("  " + name + ": " + n);
  }
  console.log("  bytes: " + bytes + "  gzip(9): " + gz);
}

main();
