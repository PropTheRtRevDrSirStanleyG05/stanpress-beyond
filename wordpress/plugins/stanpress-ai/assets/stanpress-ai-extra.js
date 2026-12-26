/**
 * Orion-Synthexis extra module (lazy-loaded) by STANBEYOND.
 *
 * Faithful JS ports of the previously unledgered Synthexis KeimKern
 * Studio (MIT) files, scoped to Stanley's rule (2026-12-19): Chimera
 * Layers + Pseudo-AI Tier only, client-side. GGUF/Seed/GPU/training/
 * cluster mechanisms are NOT ported; where a Rust file mixes scopes,
 * only its in-scope mechanisms live here and the excluded parts are
 * named in the section header (host seams replace filesystem/process/
 * network/signature-verification surfaces, fail-closed).
 *
 * Classification (evidence: file headers + `use` deps):
 *  IN      agent_memory (Titans/HDC associative store), alternatives
 *          (HDC/lookup/spiking benches), cascade tiers 0-5 + gate
 *          (core/expert = host Responder seams; MixingExpert +
 *          mixing_policy conductor blending OUT), corpus_semantics,
 *          moslora (Chimera adapter), procedural_qa (+structured
 *          submodule), self_improve (verifier gate + cascade learner;
 *          no weight training), pseudo_ai_coding_extra,
 *          pseudo_ai_coding_tasks, pseudo_ai_generation_learning.
 *  PARTIAL community_knowledge (store/install/retrieval in; Ed25519
 *          signed-catalog verification + disk store are host seams),
 *          lit_tech (ACT halting + FiLM conditioning in; SeedLM LFSR
 *          basis, KD/DKD distillation losses, participation-ratio
 *          basis sizing OUT), lowram_coding (index/diff/completion/
 *          patch-balance/streaming-edit logic in over host-supplied
 *          file texts; git/LSP/test process execution, RSS, native
 *          syn/tree-sitter binaries OUT), session_state (dialogue/
 *          facts/verified-QA/absorbed-prefix/KEIMSES codec in;
 *          chimera/TTT/JEPA blobs opaque host bytes, seeded KeimState
 *          absorb/restore OUT).
 *  OUT     auto_learn (depends on training::SeededContextModel +
 *          sandbox checks: seed training, excluded by design).
 *
 * Registration follows the other lazy modules: this file assigns
 * global.StanPressAIExtra (and module.exports under Node/vm tests).
 * Core wiring needed (parent): loadModule('stanpress-ai-extra.js',
 * 'StanPressAIExtra') in ensureModules + an answer() consultation in
 * KnowledgeBase.ask + export asset in src/lib/stanpressAi.ts.
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 */
(function (global) {
'use strict';

/* ------------------------------------------------------------ utils */
var MASK64 = (1n << 64n) - 1n;
function u64(x) { return BigInt(x) & MASK64; }
function mix64(v) {
  v = u64(v);
  v = u64((v ^ (v >> 30n)) * 0xbf58476d1ce4e5b9n);
  v = u64((v ^ (v >> 27n)) * 0x94d049bb133111ebn);
  return v ^ (v >> 31n);
}
function splitmixNext(state) { /* state: {v:BigInt}; returns BigInt */
  state.v = u64(state.v + 0x9e3779b97f4a7c15n);
  return mix64(state.v);
}
var TE = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
var TD = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: true }) : null;
function utf8(s) {
  s = String(s);
  if (TE) return TE.encode(s);
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.codePointAt(i);
    if (c > 0xffff) i++;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}
function utf8Len(s) { return utf8(s).length; }
function fromUtf8(bytes) { /* throws on invalid, like String::from_utf8 */
  if (TD) return TD.decode(bytes);
  return decodeURIComponent(escape(String.fromCharCode.apply(null, Array.from(bytes))));
}
function fnv1a(bytes) {
  var h = 0xcbf29ce484222325n;
  for (var i = 0; i < bytes.length; i++) h = u64((h ^ BigInt(bytes[i])) * 0x100000001b3n);
  return h;
}
function crc32(data) {
  var crc = 0xffffffff;
  for (var i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (var k = 0; k < 8; k++) crc = (crc & 1) ? ((crc >>> 1) ^ 0xedb88320) : (crc >>> 1);
  }
  return (~crc) >>> 0;
}
function popcount64(x) {
  x = u64(x); var n = 0;
  while (x) { x &= x - 1n; n++; }
  return n;
}
function normalizeQ(q) { /* cascade/self_improve normalize */
  return String(q == null ? '' : q).trim().toLowerCase().split(/\s+/).filter(Boolean)
    .join(' ').replace(/[?.!]+$/, '');
}
function tokensOf(q) {
  return normalizeQ(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function f32(v) { return Math.fround(v); }

/* SHA-256 (FIPS 180-4), needed by community_knowledge hash checks and
 * session_state store filenames; synchronous, no host crypto seam. */
var SHA_K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
function sha256Hex(bytes) {
  if (typeof bytes === 'string') bytes = utf8(bytes);
  var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var len = bytes.length;
  var padded = new Uint8Array((((len + 9 + 63) >> 6) << 6));
  padded.set(bytes); padded[len] = 0x80;
  var dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 4, (len << 3) >>> 0);
  dv.setUint32(padded.length - 8, Math.floor(len / 0x20000000));
  var w = new Uint32Array(64);
  function rr(x, n) { return (x >>> n) | (x << (32 - n)); }
  for (var off = 0; off < padded.length; off += 64) {
    var t;
    for (t = 0; t < 16; t++) w[t] = dv.getUint32(off + t * 4);
    for (t = 16; t < 64; t++) {
      var s0 = rr(w[t-15],7) ^ rr(w[t-15],18) ^ (w[t-15] >>> 3);
      var s1 = rr(w[t-2],17) ^ rr(w[t-2],19) ^ (w[t-2] >>> 10);
      w[t] = (w[t-16] + s0 + w[t-7] + s1) >>> 0;
    }
    var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
    for (t = 0; t < 64; t++) {
      var S1 = rr(e,6) ^ rr(e,11) ^ rr(e,25);
      var ch = (e & f) ^ (~e & g);
      var t1 = (h + S1 + ch + SHA_K[t] + w[t]) >>> 0;
      var S0 = rr(a,2) ^ rr(a,13) ^ rr(a,22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var t2 = (S0 + maj) >>> 0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    H = [(H[0]+a)>>>0,(H[1]+b)>>>0,(H[2]+c)>>>0,(H[3]+d)>>>0,
         (H[4]+e)>>>0,(H[5]+f)>>>0,(H[6]+g)>>>0,(H[7]+h)>>>0];
  }
  return H.map(function (x) { return x.toString(16).padStart(8, '0'); }).join('');
}
function isSha256Hex(s) { return typeof s === 'string' && /^[0-9a-f]{64}$/.test(s); }

/* Byte writer/reader for the KEIM* binary formats (little-endian). */
function ByteWriter() { this.parts = []; this.len = 0; }
ByteWriter.prototype.push = function (bytes) { this.parts.push(bytes); this.len += bytes.length; };
ByteWriter.prototype.raw = function (s) { this.push(utf8(s)); };
ByteWriter.prototype.u8 = function (v) { this.push(Uint8Array.of(v & 255)); };
ByteWriter.prototype.u32 = function (v) {
  var b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); this.push(b);
};
ByteWriter.prototype.u64 = function (v) {
  var b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, u64(BigInt(v)), true); this.push(b);
};
ByteWriter.prototype.i16 = function (v) {
  var b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v, true); this.push(b);
};
ByteWriter.prototype.f32 = function (v) {
  var b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); this.push(b);
};
ByteWriter.prototype.str = function (s) { var b = utf8(s); this.u32(b.length); this.push(b); };
ByteWriter.prototype.finish = function () {
  var out = new Uint8Array(this.len), pos = 0;
  for (var i = 0; i < this.parts.length; i++) { out.set(this.parts[i], pos); pos += this.parts[i].length; }
  return out;
};
function ByteReader(buf, pos, errPrefix) {
  this.buf = buf; this.pos = pos || 0; this.err = errPrefix || 'truncated';
}
ByteReader.prototype.take = function (n) {
  if (this.pos + n > this.buf.length) throw new Error(this.err);
  var s = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return s;
};
ByteReader.prototype.u8 = function () { return this.take(1)[0]; };
ByteReader.prototype.u32 = function () {
  var b = this.take(4); return new DataView(b.buffer, b.byteOffset, 4).getUint32(0, true);
};
ByteReader.prototype.u64 = function () {
  var b = this.take(8); return new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0, true);
};
ByteReader.prototype.f32 = function () {
  var b = this.take(4); return new DataView(b.buffer, b.byteOffset, 4).getFloat32(0, true);
};
ByteReader.prototype.i16 = function () {
  var b = this.take(2); return new DataView(b.buffer, b.byteOffset, 2).getInt16(0, true);
};
ByteReader.prototype.string = function (cap, capErr, utfErr) {
  var n = this.u32();
  if (cap != null && n > cap) throw new Error(capErr || this.err);
  try { return fromUtf8(this.take(n)); } catch (e) {
    if (e && /truncated|keimses|memory/.test(e.message)) throw e;
    throw new Error(utfErr || 'invalid utf-8');
  }
};
function jsonStr(s) { /* self_improve json_str */
  var out = '"';
  for (var ch of String(s)) {
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch.codePointAt(0) < 0x20) out += '\\u' + ch.codePointAt(0).toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

/* ============================================ alternatives.rs =====
 * HDC-10,000-bit role/filler classifier, lookup-table vs compute,
 * dense vs event-driven spiking net. Timing fields are measured with
 * performance.now() (Rust: Instant); counts/accuracy are exact. */
var ALT_BITS = 10000, ALT_WORDS = Math.ceil(ALT_BITS / 64);
function SplitMix64(seed) { this.v = u64(BigInt(seed)); }
SplitMix64.prototype.next = function () {
  this.v = u64(this.v + 0x9e3779b97f4a7c15n);
  return mix64(this.v);
};
function altRandomHypervector(seed) {
  var rng = new SplitMix64(seed), v = [];
  for (var i = 0; i < ALT_WORDS; i++) v.push(rng.next());
  var valid = ALT_BITS % 64;
  if (valid) v[ALT_WORDS - 1] &= (1n << BigInt(valid)) - 1n;
  return v;
}
function altMajorityBundle(vectors) {
  var out = new Array(ALT_WORDS).fill(0n);
  if (!vectors.length) return out;
  for (var wi = 0; wi < ALT_WORDS; wi++) {
    for (var bi = 0; bi < 64; bi++) {
      var mask = 1n << BigInt(bi), ones = 0;
      for (var vi = 0; vi < vectors.length; vi++) if (vectors[vi][wi] & mask) ones++;
      if (ones * 2 > vectors.length ||
          (ones * 2 === vectors.length && (vectors[0][wi] & mask))) out[wi] |= mask;
    }
  }
  var excess = ALT_WORDS * 64 - ALT_BITS;
  if (excess) out[ALT_WORDS - 1] &= (1n << BigInt(64 - excess)) - 1n;
  return out;
}
function altHamming(a, b) {
  var n = 0;
  for (var i = 0; i < a.length; i++) n += popcount64(a[i] ^ b[i]);
  return n;
}
function runHyperdimensionalDemo() {
  var roles = [], fillers = [], f, val;
  for (f = 0; f < 4; f++) roles.push(altRandomHypervector(0x726f6c6500000000n + BigInt(f)));
  for (f = 0; f < 4; f++) {
    fillers.push([]);
    for (val = 0; val < 2; val++)
      fillers[f].push(altRandomHypervector(0x66696c6c00000000n + BigInt(f * 2 + val)));
  }
  var byClass = [[], []], heldOut = [];
  for (var state = 0; state < 16; state++) {
    var features = [0,1,2,3].map(function (i) { return (state & (1 << i)) !== 0; });
    var label = (features[0] ^ features[1]) ? 1 : 0;
    var bound = features.map(function (feat, fi) {
      return roles[fi].map(function (w, wi) { return w ^ fillers[fi][feat ? 1 : 0][wi]; });
    });
    var encoded = altMajorityBundle(bound);
    if (state === 0 || state === 5 || state === 10 || state === 15) heldOut.push([label, encoded]);
    else byClass[label].push(encoded);
  }
  var protos = [altMajorityBundle(byClass[0]), altMajorityBundle(byClass[1])];
  var correct = 0;
  heldOut.forEach(function (pair) {
    var predicted = altHamming(pair[1], protos[1]) < altHamming(pair[1], protos[0]) ? 1 : 0;
    if (predicted === pair[0]) correct++;
  });
  var vectorBytes = Math.ceil(ALT_BITS / 8);
  return {
    dimensionsBits: ALT_BITS, vectorBytes: vectorBytes,
    classPrototypeBytes: vectorBytes * protos.length,
    trainingExamples: 16 - heldOut.length, testExamples: heldOut.length,
    accuracyPercent: f32(correct * 100 / heldOut.length),
  };
}
function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}
function runLookupTableDemo() {
  var DOMAIN = 256, QUERIES = 100000, table = [], v;
  function pop8(x) { var n = 0; while (x) { x &= x - 1; n++; } return n; }
  for (v = 0; v < DOMAIN; v++) table.push(pop8(v) >= 4 ? 1 : 0);
  var mismatches = 0;
  for (v = 0; v < DOMAIN; v++) if (table[v] !== (pop8(v) >= 4 ? 1 : 0)) mismatches++;
  var rng = new SplitMix64(0x1a2b3c4d55667788n), checksum = 0n, i, t0 = nowMs();
  for (i = 0; i < QUERIES; i++) checksum = u64(checksum + BigInt(table[Number(rng.next() & 255n)]));
  var lookupMs = nowMs() - t0;
  rng = new SplitMix64(0x1a2b3c4d55667788n); checksum = 0n; t0 = nowMs();
  for (i = 0; i < QUERIES; i++) checksum = u64(checksum + BigInt(pop8(Number(rng.next() & 255n)) >= 4 ? 1 : 0));
  var computeMs = nowMs() - t0;
  return {
    inputBits: 8, domainStates: DOMAIN, tableBytes: table.length,
    exhaustiveMismatches: mismatches, queryCount: QUERIES,
    lookupElapsedMs: lookupMs, computeElapsedMs: computeMs,
  };
}
function altInputSpikes(tick, input) {
  return mix64(0x4556454e54530000n ^ BigInt(tick * 31 + input)) % 100n < 8n;
}
function altEmit(membrane, threshold, tick, trace) {
  for (var n = 0; n < membrane.length; n++) {
    if (membrane[n] >= threshold || membrane[n] <= -threshold) {
      trace.push([tick, n]); membrane[n] = 0;
    }
  }
}
function runSpikingDemo() {
  var TICKS = 200, INPUTS = 16, NEURONS = 32, THRESHOLD = 3;
  var dense = [], outgoing = [], input, neuron;
  for (input = 0; input < INPUTS; input++) {
    dense.push(new Array(NEURONS).fill(0)); outgoing.push([]);
    for (neuron = 0; neuron < NEURONS; neuron++) {
      var hash = mix64(0x5350494b45000000n ^ BigInt(input * NEURONS + neuron));
      if (hash % 100n < 15n) {
        var w = (hash & (1n << 9n)) === 0n ? -1 : 1;
        dense[input][neuron] = w; outgoing[input].push([neuron, w]);
      }
    }
  }
  var sparse = outgoing.reduce(function (a, e) { return a + e.length; }, 0);
  var t0 = nowMs(), membrane = new Array(NEURONS).fill(0), denseTrace = [],
      active = 0, slots = 0, tick;
  for (tick = 0; tick < TICKS; tick++) {
    for (input = 0; input < INPUTS; input++) {
      slots += NEURONS;
      if (altInputSpikes(tick, input)) {
        active++;
        for (neuron = 0; neuron < NEURONS; neuron++) membrane[neuron] += dense[input][neuron];
      }
    }
    altEmit(membrane, THRESHOLD, tick, denseTrace);
  }
  var denseMs = nowMs() - t0;
  t0 = nowMs(); membrane = new Array(NEURONS).fill(0);
  var eventTrace = [], eventActive = 0, updates = 0;
  for (tick = 0; tick < TICKS; tick++) {
    for (input = 0; input < INPUTS; input++) {
      if (altInputSpikes(tick, input)) {
        eventActive++;
        outgoing[input].forEach(function (edge) { membrane[edge[0]] += edge[1]; updates++; });
      }
    }
    altEmit(membrane, THRESHOLD, tick, eventTrace);
  }
  var eventMs = nowMs() - t0;
  return {
    ticks: TICKS, inputChannels: INPUTS, neurons: NEURONS,
    sparseSynapses: sparse,
    activeInputEvents: Math.max(active, eventActive),
    denseSynapseSlots: Math.max(slots, TICKS * INPUTS * NEURONS),
    eventDrivenUpdates: updates, outputSpikes: eventTrace.length,
    logicalStateBytes: NEURONS * 2 + Math.ceil(INPUTS / 8),
    tracesMatch: JSON.stringify(denseTrace) === JSON.stringify(eventTrace),
    denseElapsedMs: denseMs, eventElapsedMs: eventMs,
  };
}

/* ============================================ lit_tech.rs (part) ===
 * IN: ACT halting (recurrence-loop budget) + FiLM hypernetwork
 * conditioning. OUT: SeedLM LFSR basis/fit, KD/DKD distillation,
 * participation-ratio basis sizing (seed/training scope). */
function actWeights(haltingProbs, epsilon) {
  var weights = [], cum = 0;
  for (var t = 0; t < haltingProbs.length; t++) {
    var p = clamp(f32(haltingProbs[t]), 0, 1);
    if (cum + p >= 1 - epsilon || t + 1 === haltingProbs.length) {
      var remainder = Math.max(1 - cum, 0);
      weights.push(f32(remainder));
      return { weights: weights, ponderCost: f32(t + 1 + remainder), loopsUsed: t + 1 };
    }
    weights.push(p); cum = f32(cum + p);
  }
  return { weights: weights, ponderCost: weights.length, loopsUsed: haltingProbs.length };
}
function filmCondition(x, latent, wGamma, wBeta) {
  var d = x.length, l = latent.length, out = [];
  for (var i = 0; i < d; i++) {
    var g = 1, b = 0;
    for (var j = 0; j < l; j++) { g += wGamma[i * l + j] * latent[j]; b += wBeta[i * l + j] * latent[j]; }
    out.push(f32(g * x[i] + b));
  }
  return out;
}

/* ============================================ moslora.rs ==========
 * MoSLoRA Chimera adapter: delta = (alpha/rank) * B * W * A * h,
 * deterministic Kaiming-uniform init (B zero), analytic gradients,
 * gradient-clipped apply. Rank <= 8, alpha <= 16 (Rust bounds). */
var MOS_MAX_RANK = 8, MOS_MAX_ALPHA = 16, MOS_GRAD_CLIP = 5;
function mosValidateConfig(rank, alpha, inputWidth) {
  if (!inputWidth || rank < 1 || rank > MOS_MAX_RANK || rank > inputWidth ||
      alpha < 1 || alpha > MOS_MAX_ALPHA)
    throw new Error('The runnable MoSLoRA adapter supports rank 1–' + MOS_MAX_RANK +
      ' (no greater than input width) and alpha 1–' + MOS_MAX_ALPHA + '.');
}
function mosKaiming(seed, index, salt, bound) {
  var sample = Number(mix64(seed ^ salt ^ BigInt(index)) >> 40n) / ((1 << 24) - 1);
  return f32((2 * f32(sample) - 1) * bound);
}
function MosLoraAdapter(masterSeed, inputWidth, outputWidth, config) {
  mosValidateConfig(config.rank, config.alpha, inputWidth);
  if (!outputWidth) throw new Error('The MoSLoRA adapter output width must be nonzero.');
  this.rank = config.rank; this.alpha = config.alpha;
  this.inputWidth = inputWidth; this.outputWidth = outputWidth;
  this.initializationSeed = mix64(u64(BigInt(masterSeed)) ^ 0x4d4f534c4f524101n);
  var inBound = f32(1 / Math.sqrt(inputWidth)), mixBound = f32(1 / Math.sqrt(config.rank)), i;
  this.inputFactors = new Float32Array(config.rank * inputWidth);
  for (i = 0; i < this.inputFactors.length; i++)
    this.inputFactors[i] = mosKaiming(this.initializationSeed, i, 0x4d4f534c4f524102n, inBound);
  this.mixer = new Float32Array(config.rank * config.rank);
  for (i = 0; i < this.mixer.length; i++)
    this.mixer[i] = mosKaiming(this.initializationSeed, i, 0x4d4f534c4f524103n, mixBound);
  this.outputFactors = new Float32Array(outputWidth * config.rank);
}
MosLoraAdapter.prototype.config = function () { return { rank: this.rank, alpha: this.alpha }; };
MosLoraAdapter.prototype.parameterCount = function () {
  return this.inputFactors.length + this.mixer.length + this.outputFactors.length;
};
MosLoraAdapter.prototype.validate = function (expectedInput, expectedOutput) {
  mosValidateConfig(this.rank, this.alpha, expectedInput);
  var all = [this.inputFactors, this.mixer, this.outputFactors];
  var finite = all.every(function (a) { return Array.from(a).every(Number.isFinite); });
  if (this.inputWidth !== expectedInput || this.outputWidth !== expectedOutput ||
      this.inputFactors.length !== this.rank * this.inputWidth ||
      this.mixer.length !== this.rank * this.rank ||
      this.outputFactors.length !== this.outputWidth * this.rank || !finite)
    throw new Error('MoSLoRA adapter shape or values failed validation.');
};
function dotF(a, aOff, b, bOff, n) {
  var s = 0;
  for (var i = 0; i < n; i++) s = f32(s + f32(a[aOff + i] * b[bOff + i]));
  return s;
}
MosLoraAdapter.prototype.forward = function (input) {
  if (input.length !== this.inputWidth) throw new Error('MoSLoRA input width mismatch');
  var r, o, inputProjection = new Float32Array(this.rank),
      mixedProjection = new Float32Array(this.rank), delta = new Float32Array(this.outputWidth);
  for (r = 0; r < this.rank; r++)
    inputProjection[r] = dotF(this.inputFactors, r * this.inputWidth, input, 0, this.inputWidth);
  for (r = 0; r < this.rank; r++)
    mixedProjection[r] = dotF(this.mixer, r * this.rank, inputProjection, 0, this.rank);
  var scale = f32(this.alpha / this.rank);
  for (o = 0; o < this.outputWidth; o++)
    delta[o] = f32(scale * dotF(this.outputFactors, o * this.rank, mixedProjection, 0, this.rank));
  return { delta: delta, cache: { inputProjection: inputProjection, mixedProjection: mixedProjection } };
};
MosLoraAdapter.prototype.backward = function (input, cache, outputGradient) {
  if (input.length !== this.inputWidth || cache.inputProjection.length !== this.rank ||
      cache.mixedProjection.length !== this.rank || outputGradient.length !== this.outputWidth)
    throw new Error('MoSLoRA backward shape mismatch');
  var scale = f32(this.alpha / this.rank), r, o, i;
  var gA = new Float32Array(this.inputFactors.length),
      gW = new Float32Array(this.mixer.length),
      gB = new Float32Array(this.outputFactors.length),
      mixedGrad = new Float32Array(this.rank),
      projGrad = new Float32Array(this.rank),
      inputGrad = new Float32Array(this.inputWidth);
  for (o = 0; o < this.outputWidth; o++) {
    var grad = outputGradient[o], start = o * this.rank;
    for (r = 0; r < this.rank; r++) {
      gB[start + r] = f32(scale * grad * cache.mixedProjection[r]);
      mixedGrad[r] = f32(mixedGrad[r] + f32(scale * grad * this.outputFactors[start + r]));
    }
  }
  for (r = 0; r < this.rank; r++) {
    var s2 = r * this.rank;
    for (i = 0; i < this.rank; i++) {
      gW[s2 + i] = f32(mixedGrad[r] * cache.inputProjection[i]);
      projGrad[i] = f32(projGrad[i] + f32(mixedGrad[r] * this.mixer[s2 + i]));
    }
  }
  for (r = 0; r < this.rank; r++) {
    var s3 = r * this.inputWidth;
    for (i = 0; i < this.inputWidth; i++) {
      gA[s3 + i] = f32(projGrad[r] * input[i]);
      inputGrad[i] = f32(inputGrad[i] + f32(projGrad[r] * this.inputFactors[s3 + i]));
    }
  }
  return { inputFactors: gA, mixer: gW, outputFactors: gB, input: inputGrad };
};
MosLoraAdapter.prototype.applyGradients = function (gradients, learningRate) {
  var pairs = [[this.inputFactors, gradients.inputFactors],
               [this.mixer, gradients.mixer],
               [this.outputFactors, gradients.outputFactors]];
  pairs.forEach(function (pair) {
    if (pair[0].length !== pair[1].length) throw new Error('MoSLoRA gradient shape mismatch');
    for (var i = 0; i < pair[0].length; i++)
      pair[0][i] = f32(pair[0][i] - learningRate * clamp(pair[1][i], -MOS_GRAD_CLIP, MOS_GRAD_CLIP));
  });
};

/* ============================================ corpus_semantics.rs =
 * DIM=64 random-indexing semantic lexicon: builder observes tokens
 * with a 2-token context window, i16-quantized TSV serialization,
 * strict loader, n-gram expansion via 2 nearest neighbours
 * (similarity >= 0.25, common words excluded). Streams become
 * strings/Uint8Array (host owns IO). */
var SEM_DIM = 64, SEM_MAX_VOCAB = 8192, SEM_MAX_EXPANSIONS = 128,
    SEM_MAX_LINE = 64 + 1 + SEM_DIM * 7 + 1;
var SEM_COMMON = new Set(('a about after all also an and any are as at be been before being but by ' +
  'can could did do does for from had has have he her here hers him his how i if in into is it its ' +
  'me more most my no not of on one or our out she so some such than that the their them then there ' +
  'these they this those to too up us was we were what when where which who why will with would you your').split(' '));
function semRandomIndex(word) {
  var hash = fnv1a(utf8(word)), out = [], i;
  for (i = 0; i < 8; i++) {
    hash = u64(hash + 0x9e3779b97f4a7c15n);
    hash = mix64(hash);
    out.push([Number(hash % BigInt(SEM_DIM)), (hash >> 63n) === 1n ? 1 : -1]);
  }
  return out;
}
function SemanticIndexBuilder() {
  this.wordIds = new Map(); this.words = []; this.accumulators = new Int32Array(0);
}
SemanticIndexBuilder.prototype.intern = function (word) {
  if (this.wordIds.has(word)) return this.wordIds.get(word);
  if (this.words.length >= SEM_MAX_VOCAB) return null;
  var id = this.words.length;
  this.words.push(word); this.wordIds.set(word, id);
  var next = new Int32Array(this.words.length * SEM_DIM);
  next.set(this.accumulators); this.accumulators = next;
  return id;
};
SemanticIndexBuilder.prototype.addVector = function (wordId, features) {
  var start = wordId * SEM_DIM, self = this;
  features.forEach(function (pair) {
    var slot = start + pair[0];
    self.accumulators[slot] = clamp(self.accumulators[slot] + pair[1], -2147483648, 2147483647);
  });
};
SemanticIndexBuilder.prototype.observe = function (token, preceding) {
  var targetId = this.intern(token);
  if (targetId == null) return;
  var targetIndex = semRandomIndex(token);
  var ctx = preceding.slice(-2).reverse();
  for (var i = 0; i < ctx.length; i++) {
    var context = Array.isArray(ctx[i]) ? ctx[i][0] : ctx[i];
    if (!this.wordIds.has(context)) continue;
    this.addVector(targetId, semRandomIndex(context));
    this.addVector(this.wordIds.get(context), targetIndex);
  }
};
SemanticIndexBuilder.prototype.vocabularySize = function () { return this.words.length; };
SemanticIndexBuilder.prototype.writeToString = function () {
  var order = this.words.map(function (_, i) { return i; });
  var words = this.words;
  order.sort(function (a, b) { return words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : 0; });
  var out = '', self = this;
  order.forEach(function (id) {
    var start = id * SEM_DIM, scale = 0, i, v;
    for (i = 0; i < SEM_DIM; i++) scale = Math.max(scale, Math.abs(self.accumulators[start + i]));
    var vals = [];
    for (i = 0; i < SEM_DIM; i++) {
      v = self.accumulators[start + i];
      vals.push(scale === 0 ? 0 : clamp(Math.round(v * 32767 / scale), -32768, 32767));
    }
    out += words[id] + '\t' + vals.join(',') + '\n';
  });
  return out;
};
function SemanticLexicon(entries) { this.entries = entries || []; }
SemanticLexicon.load = function (text, expectedCount) {
  if (expectedCount > SEM_MAX_VOCAB) throw new Error('Semantic lexicon exceeds its vocabulary bound.');
  var bytes = typeof text === 'string' ? utf8(text) : text;
  var entries = [], previous = null, pos = 0;
  while (pos < bytes.length) {
    var nl = bytes.indexOf(10, pos);
    var line = nl === -1 ? bytes.subarray(pos) : bytes.subarray(pos, nl + 1);
    pos = nl === -1 ? bytes.length : nl + 1;
    if (line.length > SEM_MAX_LINE) throw new Error('Semantic index record exceeds its size bound.');
    var str;
    try { str = fromUtf8(line); } catch (e) { throw new Error('Semantic index contains invalid UTF-8 bytes.'); }
    str = str.replace(/\n$/, '');
    var tab = str.indexOf('\t');
    if (tab === -1) throw new Error('Semantic index record is missing its vector.');
    var term = str.slice(0, tab), values = str.slice(tab + 1);
    if (!/^[a-z0-9_]{1,64}$/.test(term) || (previous != null && previous >= term))
      throw new Error('Semantic index terms are invalid, duplicated, or unordered.');
    var vector = values.split(',').map(function (v) {
      if (!/^-?\d+$/.test(v)) throw new Error('Semantic index contains an invalid vector value.');
      var n = parseInt(v, 10);
      if (n < -32768 || n > 32767) throw new Error('Semantic index contains an invalid vector value.');
      return n;
    });
    if (vector.length !== SEM_DIM) throw new Error('Semantic index vector has the wrong dimension.');
    previous = term;
    entries.push({ term: term, vector: Int16Array.from(vector) });
    if (entries.length > SEM_MAX_VOCAB)
      throw new Error('Semantic index contains more terms than its bound allows.');
  }
  if (entries.length !== expectedCount)
    throw new Error('Semantic index term count does not match its manifest.');
  return new SemanticLexicon(entries);
};
SemanticLexicon.prototype.nearest = function (term) {
  var lo = 0, hi = this.entries.length - 1, idx = -1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    if (this.entries[mid].term === term) { idx = mid; break; }
    if (this.entries[mid].term < term) lo = mid + 1; else hi = mid - 1;
  }
  if (idx === -1) return [];
  var query = this.entries[idx].vector;
  function sqNorm(v) { var s = 0; for (var i = 0; i < v.length; i++) s += v[i] * v[i]; return s; }
  var qn = sqNorm(query);
  if (!qn) return [];
  var scored = [];
  this.entries.forEach(function (entry) {
    if (entry.term === term || SEM_COMMON.has(entry.term)) return;
    var cn = sqNorm(entry.vector);
    if (!cn) return;
    var dot = 0;
    for (var i = 0; i < SEM_DIM; i++) dot += query[i] * entry.vector[i];
    var sim = dot / (Math.sqrt(qn) * Math.sqrt(cn));
    if (sim >= 0.25) scored.push([entry.term, f32(sim)]);
  });
  scored.sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
  return scored.slice(0, 2);
};
SemanticLexicon.prototype.expandNgrams = function (terms) {
  var exact = new Set(terms), candidates = [], self = this;
  terms.forEach(function (term) {
    var words = term.split(' ');
    if (words.length < 2 || words.length > 4) return;
    var options = words.map(function (word) {
      var choices = [[word, 1]];
      if (!SEM_COMMON.has(word)) choices = choices.concat(self.nearest(word));
      return choices;
    });
    var generated = [];
    (function enumerate(pos, current, score, changed) {
      if (pos === options.length) {
        if (changed) generated.push([current.join(' '), score]);
        return;
      }
      options[pos].forEach(function (pair) {
        current.push(pair[0]);
        enumerate(pos + 1, current, f32(score * pair[1]), changed || pair[1] !== 1);
        current.pop();
      });
    })(0, [], 1, false);
    generated.forEach(function (g) { if (!exact.has(g[0])) candidates.push(g); });
  });
  candidates.sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); });
  var seen = new Set(exact), output = [];
  for (var i = 0; i < candidates.length && output.length < SEM_MAX_EXPANSIONS; i++) {
    if (!seen.has(candidates[i][0])) { seen.add(candidates[i][0]); output.push(candidates[i][0]); }
  }
  return output;
};

/* ============================================ procedural_qa.rs ====
 * Conservative prompt-grounded solvers + structured submodule
 * (procedural_qa/structured.rs: policy/intent/ordinal/extraction/
 * adequacy/routing label envelopes). Declines (null) when ambiguous.
 * Compute: uses pseudo_ai eval_math semantics via a local evaluator
 * (+ - * / % ^ parens, right-assoc power; see evalMath below). */
function evalMath(expr) {
  var s = String(expr).replace(/\s+/g, '');
  if (!/^[-+*/%^().\d]+$/.test(s) || !/\d/.test(s)) return null;
  var pos = 0;
  function peek() { return s[pos]; }
  function parseAdd() {
    var v = parseMul();
    while (peek() === '+' || peek() === '-') { var op = s[pos++]; var r = parseMul(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  function parseMul() {
    var v = parsePow();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      var op = s[pos++]; var r = parsePow();
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  }
  function parsePow() {
    var v = parseAtom();
    if (peek() === '^') { pos++; v = Math.pow(v, parsePow()); }
    return v;
  }
  function parseAtom() {
    if (peek() === '(') { pos++; var v = parseAdd(); if (peek() === ')') pos++; else return NaN; return v; }
    if (peek() === '-') { pos++; return -parseAtom(); }
    if (peek() === '+') { pos++; return parseAtom(); }
    var m = s.slice(pos).match(/^\d+(\.\d+)?/);
    if (!m) { pos = s.length; return NaN; }
    pos += m[0].length; return parseFloat(m[0]);
  }
  var value = parseAdd();
  return pos === s.length && isFinite(value) ? value : null;
}
function pqBare(s) { return String(s).trim().replace(/[.?!`]+$/, ''); }
function pqAfterCi(s, prefix) {
  if (s.length < prefix.length) return null;
  return s.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
    ? s.slice(prefix.length) : null;
}
function pqPossessive(s) {
  var idx = pqBare(s).indexOf("'s ");
  if (idx === -1) return null;
  var subject = pqBare(s).slice(0, idx).trim(), relation = pqBare(s).slice(idx + 3).trim();
  if (!subject || !relation) return null;
  return [subject.toLowerCase(), relation.toLowerCase()];
}
function pqFactValue(line) {
  var t = String(line).trim(), idx = t.indexOf(' is ');
  if (idx === -1) return null;
  var key = pqPossessive(t.slice(0, idx));
  if (!key) return null;
  var value = pqBare(t.slice(idx + 4)).trim();
  return value ? [key[0], key[1], value] : null;
}
function pqFactLookup(input, question) {
  var query = pqAfterCi(question, 'What is ');
  if (query == null) return null;
  var key = pqPossessive(query);
  if (!key) return null;
  var lines = input.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var fact = pqFactValue(lines[i]);
    if (fact && fact[0] === key[0] && fact[1] === key[1]) return fact[2];
  }
  return null;
}
var PQ_DEEPQA_LIMITS = {
  maxDepth: 3,
  maxCandidates: 16,
  maxSubquestions: 48,
  maxProofPaths: 16,
};
function pqDeepQaNormalize(value) {
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}
function pqStripSuffixCi(value, suffix) {
  if (value.length < suffix.length) return null;
  return value.slice(value.length - suffix.length).toLowerCase() === suffix.toLowerCase()
    ? value.slice(0, -suffix.length) : null;
}
function pqDeepQaUniqueValues(input, prefix, suffix, maxCandidates) {
  var lines = input.split('\n'), seen = Object.create(null), values = [];
  for (var i = 0; i < lines.length; i++) {
    var evidence = lines[i].trim(), rest = pqAfterCi(evidence, prefix);
    if (rest == null) continue;
    rest = pqBare(rest).trim();
    if (suffix != null) {
      var withoutSuffix = pqStripSuffixCi(rest, suffix);
      if (withoutSuffix == null) continue;
      rest = withoutSuffix.trim();
    }
    var key = pqDeepQaNormalize(rest);
    if (!key || Object.prototype.hasOwnProperty.call(seen, key)) continue;
    if (values.length >= maxCandidates) return { kind: 'limit' };
    seen[key] = true;
    values.push({ value: rest, line: i + 1, evidence: evidence });
  }
  return { kind: 'values', values: values };
}
function pqDeepQaSubquestion(input, question, maxCandidates) {
  question = pqBare(question);
  var rest = pqAfterCi(question, 'Which project does ');
  if (rest != null) {
    var person = pqStripSuffixCi(rest, ' lead');
    if (person == null || !person.trim()) return { kind: 'none' };
    return pqDeepQaUniqueValues(input, person.trim() + ' leads the ', ' project', maxCandidates);
  }
  rest = pqAfterCi(question, 'Who does the ');
  if (rest != null) {
    var project = pqStripSuffixCi(rest, ' project report to');
    if (project == null || !project.trim()) return { kind: 'none' };
    return pqDeepQaUniqueValues(input, 'The ' + project.trim() + ' project reports to ', null, maxCandidates);
  }
  rest = pqAfterCi(question, 'Which city is ');
  if (rest != null) {
    var manager = pqStripSuffixCi(rest, "'s office in");
    if (manager == null || !manager.trim()) return { kind: 'none' };
    return pqDeepQaUniqueValues(input, manager.trim() + "'s office is in ", null, maxCandidates);
  }
  return { kind: 'none' };
}
function pqDeepQaAsk(input, question, limits, state) {
  if (state.used >= limits.maxSubquestions) return { kind: 'limit' };
  state.used++;
  return pqDeepQaSubquestion(input, question, limits.maxCandidates);
}
function pqDeepQaExcerpt(evidence) {
  evidence = String(evidence);
  return evidence.length > 120 ? evidence.slice(0, 120) + '…' : evidence;
}
function pqDeepQaWithLimits(input, question, overrides) {
  var limits = {};
  Object.keys(PQ_DEEPQA_LIMITS).forEach(function (key) {
    var requested = overrides && overrides[key];
    limits[key] = typeof requested === 'number' && isFinite(requested)
      ? Math.max(0, Math.min(PQ_DEEPQA_LIMITS[key], Math.floor(requested)))
      : PQ_DEEPQA_LIMITS[key];
  });
  var rest = pqAfterCi(question, 'Which city is the project led by ');
  if (rest == null) return { kind: 'none' };
  var person = pqStripSuffixCi(pqBare(rest), ' ultimately associated with');
  if (person == null || !person.trim()) return { kind: 'none' };
  person = person.trim();
  if (limits.maxDepth < 3 || limits.maxCandidates === 0 || limits.maxProofPaths === 0)
    return { kind: 'limit' };

  var state = { used: 0 };
  var projects = pqDeepQaAsk(input, 'Which project does ' + person + ' lead?', limits, state);
  if (projects.kind !== 'values') return projects;
  var candidates = [], pathKeys = Object.create(null), pathCount = 0;
  for (var p = 0; p < projects.values.length; p++) {
    var project = projects.values[p];
    var managers = pqDeepQaAsk(input, 'Who does the ' + project.value + ' project report to?', limits, state);
    if (managers.kind === 'limit') return managers;
    if (managers.kind !== 'values') continue;
    for (var m = 0; m < managers.values.length; m++) {
      var manager = managers.values[m];
      var cities = pqDeepQaAsk(input, "Which city is " + manager.value + "'s office in?", limits, state);
      if (cities.kind === 'limit') return cities;
      if (cities.kind !== 'values') continue;
      for (var c = 0; c < cities.values.length; c++) {
        var city = cities.values[c];
        var pathKey = JSON.stringify([
          pqDeepQaNormalize(project.value),
          pqDeepQaNormalize(manager.value),
          pqDeepQaNormalize(city.value),
        ]);
        if (Object.prototype.hasOwnProperty.call(pathKeys, pathKey)) continue;
        pathKeys[pathKey] = true;
        pathCount++;
        if (pathCount > limits.maxProofPaths) return { kind: 'limit' };
        var path = { project: project, manager: manager, city: city };
        var cityKey = pqDeepQaNormalize(city.value), candidate = null;
        for (var a = 0; a < candidates.length; a++) {
          if (pqDeepQaNormalize(candidates[a].answer) === cityKey) {
            candidate = candidates[a]; break;
          }
        }
        if (candidate) candidate.paths.push(path);
        else candidates.push({ answer: city.value, paths: [path] });
      }
    }
  }
  if (!candidates.length) return { kind: 'none' };
  var competing = candidates.length - 1;
  candidates.forEach(function (candidate) {
    candidate.score = 2 * candidate.paths.length - competing;
  });
  var bestScore = Math.max.apply(null, candidates.map(function (candidate) { return candidate.score; }));
  var winners = candidates.filter(function (candidate) { return candidate.score === bestScore; });
  if (winners.length !== 1) return { kind: 'none', reason: 'tie' };
  var winner = winners[0];
  var consistency = candidates.length === 1 ? 'consistent' : 'contested';
  var proofs = winner.paths.map(function (path) {
    return '#' + path.project.line + ' "' + pqDeepQaExcerpt(path.project.evidence) + '"' +
      ' -> #' + path.manager.line + ' "' + pqDeepQaExcerpt(path.manager.evidence) + '"' +
      ' -> #' + path.city.line + ' "' + pqDeepQaExcerpt(path.city.evidence) + '"';
  }).join(' | ');
  return {
    kind: 'answer',
    text: winner.answer + ' [DeepQA score=' + bestScore + '; support_paths=' + winner.paths.length +
      '; consistency=' + consistency + '; proof=' + proofs + ']',
  };
}
function pqMultiHop(input, question, overrides) {
  var result = pqDeepQaWithLimits(input, question, overrides || null);
  return result.kind === 'answer' ? result.text : null;
}
function pqTemporal(input, question) {
  var rest = pqAfterCi(question, 'What was ');
  if (rest == null) return null;
  var idx = rest.indexOf(' as of ');
  if (idx === -1) return null;
  var key = pqPossessive(rest.slice(0, idx));
  var queryDate = pqBare(rest.slice(idx + 7));
  if (!key || queryDate.length !== 10) return null;
  var latest = null;
  input.split('\n').forEach(function (line) {
    var r = pqAfterCi(line.trim(), 'On ');
    if (r == null) return;
    var ci = r.indexOf(', ');
    if (ci === -1) return;
    var date = r.slice(0, ci), event = r.slice(ci + 2);
    if (date.length !== 10 || date > queryDate) return;
    var vi = event.indexOf(' changed to ');
    if (vi === -1) return;
    var ek = pqPossessive(event.slice(0, vi));
    if (!ek || ek[0] !== key[0] || ek[1] !== key[1]) return;
    if (!latest || date > latest[0]) latest = [date, pqBare(event.slice(vi + 12)).trim()];
  });
  return latest ? latest[1] : null;
}
function pqContradiction(input, question) {
  var rest = pqAfterCi(question, 'Do the records agree about ');
  if (rest == null) return null;
  var idx = rest.indexOf(' on ');
  if (idx === -1) return null;
  var key = pqPossessive(rest.slice(0, idx));
  var queryDate = pqBare(rest.slice(idx + 4));
  if (!key) return null;
  var values = [];
  input.split('\n').forEach(function (line) {
    var record = pqAfterCi(line.trim(), 'Record ');
    if (record == null) return;
    var ci = record.indexOf(': ');
    if (ci === -1) return;
    var metadata = record.slice(0, ci), body = record.slice(ci + 2), date = null;
    if (metadata.startsWith('A, dated ')) date = metadata.slice(9);
    else if (metadata.startsWith('B, dated ')) date = metadata.slice(9);
    if (date !== queryDate) return;
    var fact = pqFactValue(body);
    if (fact && fact[0] === key[0] && fact[1] === key[1]) values.push(fact[2].toLowerCase());
  });
  if (values.length < 2) return null;
  return values.every(function (v) { return v === values[0]; }) ? 'consistent' : 'conflict';
}
function pqCleanToken(s) {
  return String(s).trim().replace(/^[.,;?!'"`]+|[.,;?!'"`]+$/g, '');
}
function pqRequestPath(request) {
  var prefixes = ['Read the file ', 'Run the tests for '], i, rest;
  for (i = 0; i < prefixes.length; i++) {
    rest = pqAfterCi(request, prefixes[i]);
    if (rest != null) {
      var token = rest.split(/\s+/)[0];
      if (!token) return null;
      var value = pqCleanToken(token);
      return value || null;
    }
  }
  if (pqAfterCi(request, 'Search for ') != null) {
    var idx = request.lastIndexOf(' in ');
    if (idx === -1) return null;
    var v2 = pqCleanToken(request.slice(idx + 4).trim());
    return v2 || null;
  }
  rest = pqAfterCi(request, 'List the contents of the ');
  if (rest != null) {
    var dir = null;
    if (rest.endsWith(' directory.')) dir = rest.slice(0, -11);
    else if (rest.endsWith(' directory')) dir = rest.slice(0, -10);
    if (dir == null) return null;
    var v3 = pqCleanToken(dir.trim());
    return v3 || null;
  }
  return null;
}
function pqQuotedAfter(text, prefix) {
  var rest = pqAfterCi(text, prefix);
  if (rest == null) return null;
  var m = rest.match(/['"]/);
  if (!m) return null;
  var start = m.index, quote = m[0], tail = rest.slice(start + 1), end = tail.indexOf(quote);
  return end === -1 ? null : tail.slice(0, end);
}
function pqToolCall(input) {
  var lines = input.split('\n'), schema = null, request = null, i;
  for (i = 0; i < lines.length; i++) {
    if (schema == null && lines[i].startsWith('- ')) schema = lines[i].replace(/^(- )+/, '');
    if (request == null && lines[i].startsWith('Request: ')) request = lines[i].slice(9);
  }
  if (schema == null || request == null) return null;
  var open = schema.indexOf('('), close = schema.lastIndexOf(')');
  if (open === -1 || close === -1) return null;
  var tool = schema.slice(0, open).trim();
  if (!tool) return null;
  var path = pqRequestPath(request), query = pqQuotedAfter(request, 'Search for '), fields = [];
  var specs = schema.slice(open + 1, close).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  for (i = 0; i < specs.length; i++) {
    var name = specs[i].split(':')[0].trim(), value;
    if (name === 'path') value = path;
    else if (name === 'query') value = query;
    else return null;
    if (value == null) return null;
    fields.push(jsonStr(name) + ':' + jsonStr(value));
  }
  return '{"tool":' + jsonStr(tool) + ',"args":{' + fields.join(',') + '}}';
}
function pqQuotedValues(s) {
  var out = [], i = 0;
  while (i < s.length) {
    var start = s.indexOf('"', i);
    if (start === -1) break;
    var end = s.indexOf('"', start + 1);
    if (end === -1) break;
    out.push(s.slice(start + 1, end));
    i = end + 2;
  }
  return out;
}
function pqCodePatch(input) {
  var codePart = input.split('```rust\n')[1];
  if (codePart == null) return null;
  var code = codePart.split('```')[0];
  var lines = [];
  code.split('\n').forEach(function (line) {
    var ci = line.indexOf(':');
    if (ci === -1) return;
    var number = parseInt(line.slice(0, ci).trim(), 10);
    if (isNaN(number)) return;
    var rest = line.slice(ci + 1);
    lines.push([number, rest.startsWith(' ') ? rest.slice(1) : rest]);
  });
  var testPart = input.split('Failing test:\n```rust\n')[1];
  if (testPart == null) return null;
  var tests = testPart.split('```')[0];
  var firstLine = lines.filter(function (l) { return l[0] === 1; })[0];
  if (!firstLine || !firstLine[1].trim().startsWith('fn ')) return null;
  var number = null;
  input.split('\n').forEach(function (line) {
    var pre = 'Fix the bug in this Rust function. Reply with exactly one replacement line for line ';
    if (number == null && line.startsWith(pre)) {
      var m = line.slice(pre.length).match(/^\d+/);
      if (m) number = parseInt(m[0], 10);
    }
  });
  if (number == null) return null;
  var buggyEntry = lines.filter(function (l) { return l[0] === number; })[0];
  if (!buggyEntry) return null;
  var buggy = buggyEntry[1], first = buggy.trim();
  var indent = buggy.slice(0, buggy.length - buggy.trimStart().length);
  var repaired = null, rest;
  if (first.startsWith('x * x - ')) repaired = 'x * x + ' + first.slice(8);
  else if (first.startsWith('x - ')) repaired = 'x + ' + first.slice(4);
  else if (first.startsWith('x + ')) {
    rest = first.slice(4);
    if (/^[+-]?\d+$/.test(rest)) repaired = 'x * ' + rest; else return null;
  }
  else if (first === 'x % 2 == 1') repaired = 'x % 2 == 0';
  else if (first.startsWith('x % ') && first.endsWith(' == 1'))
    repaired = first.slice(0, -6) + ' == 0';
  else if (first === 'b' && lines.some(function (l) {
    var s = l[1].trim(); return s === 'if a > b {' || s === 'if a < b {';
  })) repaired = 'a';
  else if (first.startsWith('if x < ') && first.endsWith(' {'))
    repaired = first.replace('if x < ', 'if x > ');
  else if (first === 'for i in 1..n {') repaired = 'for i in 1..=n {';
  else if (first === 'if *v >= 0 {') repaired = 'if *v > 0 {';
  else if (first === 'if x > 0 { -x } else { x }') repaired = 'if x < 0 { -x } else { x }';
  else if (first === '(a - b) / 2') repaired = '(a + b) / 2';
  else if (first === 'xs[xs.len()]') repaired = 'xs[xs.len() - 1]';
  else if (first.startsWith('if *v % 2 == 1 {')) repaired = first.replace('== 1', '== 0');
  else if (first.startsWith("s.starts_with('") && first.endsWith("')")) {
    var positive = null;
    tests.split('\n').forEach(function (line) {
      if (positive != null) return;
      var t = line.trim();
      if (!t.startsWith('assert!(') || t.startsWith('assert!(!')) return;
      var vals = pqQuotedValues(t);
      if (vals.length && vals[0].length) positive = Array.from(vals[0])[0];
    });
    if (positive == null) return null;
    repaired = "s.starts_with('" + positive + "')";
  }
  else if (first.startsWith('s.repeat(') && first.endsWith(')')) {
    var pair = null;
    tests.split('\n').forEach(function (line) {
      if (pair) return;
      var vals = pqQuotedValues(line);
      if (vals.length >= 2) pair = [vals[0], vals[1]];
    });
    if (!pair) return null;
    var inLen = Array.from(pair[0]).length, outLen = Array.from(pair[1]).length;
    if (!inLen || outLen % inLen !== 0) return null;
    repaired = 's.repeat(' + (outLen / inLen) + ')';
  }
  else return null;
  return indent + repaired;
}

/* ---- structured submodule ---- */
function stNormalize(text) {
  var result = '', lastSpace = true;
  for (var ch of String(text)) {
    if (/[\p{L}\p{N}_]/u.test(ch)) { result += ch.toLowerCase(); lastSpace = false; }
    else if (!lastSpace) { result += ' '; lastSpace = true; }
  }
  return result.trim();
}
function stHasPhrase(text, phrase) {
  var p = ' ' + stNormalize(phrase) + ' ';
  return p.trim() !== '' && (' ' + stNormalize(text) + ' ').includes(p);
}
function stHasAny(text, phrases) {
  return phrases.some(function (p) { return stHasPhrase(text, p); });
}
function stParseTask(input) {
  if (utf8Len(input) > 64 * 1024 || !input.startsWith('Task family: ')) return null;
  var family = null, taskType = null, instructions = null, criteria = [],
      state = '', allowed = null, inCriteria = false, inState = false;
  input.split('\n').forEach(function (line) {
    var v;
    if (line.startsWith('Task family: ')) { family = line.slice(13).trim().toLowerCase(); inCriteria = inState = false; }
    else if (line.startsWith('Task type: ')) { taskType = line.slice(11).trim().toLowerCase(); inCriteria = inState = false; }
    else if (line.startsWith('Instructions: ')) { instructions = line.slice(14).trim(); inCriteria = inState = false; }
    else if (line === 'Criteria:') { inCriteria = true; inState = false; }
    else if (line.startsWith('State: ')) { inCriteria = false; inState = true; state += line.slice(7); }
    else if (line.startsWith('Allowed labels: ')) {
      inCriteria = inState = false;
      allowed = line.slice(16).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    }
    else if (inCriteria) {
      if (!line.startsWith('- ')) return;
      var row = line.slice(2), ci = row.indexOf(': ');
      if (ci !== -1) criteria.push({ label: row.slice(0, ci).trim(), description: row.slice(ci + 2).trim() });
      else criteria.push({ label: String(criteria.length), description: row.trim() });
    }
    else if (inState) { state += '\n' + line; }
    v = null;
  });
  if (!family || !taskType || instructions == null || !allowed ||
      !criteria.length || !allowed.length || !state.trim()) return null;
  return { family: family, taskType: taskType, instructions: instructions,
           criteria: criteria, state: state.trim(), allowed: allowed };
}
function stBoolLabel(task, value) {
  var sought = value ? ['yes','true','allowed','permitted','adequate','pass']
                     : ['no','false','denied','prohibited','inadequate','fail'];
  var found = task.allowed.filter(function (label) {
    return sought.some(function (w) { return label.toLowerCase() === w; });
  })[0];
  return found == null ? null : found;
}
function stCriterionKind(label, description) {
  var text = (label + ' ' + description).toLowerCase();
  function has() {
    for (var i = 0; i < arguments.length; i++) if (text.includes(arguments[i])) return true;
    return false;
  }
  if (has('coding_agent','inspect/edit repository','repository files','run tests')) return 'coding_agent';
  if (has('change_address','delivery address','shipping address')) return 'change_address';
  if (has('refund','return money','money already charged')) return 'refund';
  if (has('cancel','end an existing subscription','stop renewing')) return 'cancel';
  if (has('status','delivery progress','shipment progress','tracking')) return 'status';
  if (has('document','contract','agreement')) return 'document';
  if (has('tools','external service action','calendar service')) return 'tools';
  if (has('math','calculation','proof')) return 'math';
  if (has('coding','code writing','programming')) return 'coding';
  if (has('other','none of these','none of the specialist')) return 'other';
  if (has('courier')) return 'courier';
  if (has('pickup','collection')) return 'pickup';
  if (has('postal','postal service','mail service')) return 'post';
  if (has('unknown','no final confirmed')) return 'unknown';
  return '';
}
function stLabelForKind(task, kind) {
  var crit = task.criteria.filter(function (c) {
    return stCriterionKind(c.label, c.description) === kind;
  })[0];
  if (!crit) return null;
  var ok = task.allowed.some(function (a) { return a.toLowerCase() === crit.label.toLowerCase(); });
  return ok ? crit.label : null;
}
function stPolicy(task) {
  var state = task.state.toLowerCase();
  var hasRequirement = stHasAny(state, ['require','required','must have','must be','only when','only if','mandatory','needs']);
  var overrideBlocks = stHasPhrase(state, 'suspended') &&
    stHasAny(state, ['overrides all access','blocks access','suspension overrides']);
  var disputeBlocks = (stHasPhrase(state, 'open dispute') || stHasPhrase(state, 'dispute is open')) &&
    stHasAny(state, ['no dispute is open','absence of disputes','no open dispute','without an open dispute']);
  var evidenceMissing = stHasAny(state, ['is absent','are absent','was absent','were absent',
    'not provided','not supplied','proof is missing','no receipt','without a receipt',
    'without proof','has no receipt','has not been signed','not signed']) && hasRequirement;
  if (overrideBlocks || disputeBlocks || evidenceMissing) return stBoolLabel(task, false);
  if (stHasPhrase(state, 'unless') || stHasPhrase(state, 'exempts') || stHasPhrase(state, 'exempt')) {
    var terms = ['registered contractor','approved guest','authorized operator','emergency responder'];
    if (terms.some(function (t) { return stHasPhrase(state, t); })) return stBoolLabel(task, true);
  }
  if (stHasAny(state, ['may','rules allow','policy allows','is allowed','are allowed','permitted',
      'eligible','free cancellation is allowed','can be cancelled free']))
    return stBoolLabel(task, true);
  if (stHasAny(state, ['is prohibited','are prohibited','not permitted','not allowed',
      'blocks access','overrides all access']))
    return stBoolLabel(task, false);
  return null;
}
function stIntentScore(state, kind) {
  var best = 0;
  state.split(/[. ;\n]/).forEach(function () {});
  state.split(/[.;\n]/).forEach(function (clause) {
    var lower = clause.trim().toLowerCase();
    if (!lower) return;
    if (kind === 'cancel') {
      if (stHasAny(lower, ['do not cancel',"don't cancel",'keep my subscription active',
          'keep the membership active','not cancel'])) return;
      if (stHasAny(lower, ['cancelled yesterday','canceled yesterday','already cancelled',
          'already canceled','cancellation is already done','i cancelled','i canceled'])) return;
      if (stHasAny(lower, ['stop renewing','end the membership','end my membership',
          'end the subscription','cancel my membership','cancel my subscription',
          'terminate my subscription'])) best = Math.max(best, 3);
    } else if (kind === 'refund') {
      if (stHasAny(lower, ['no refund','not asking for money back','not asking for a refund',
          'do not want a refund','not requesting a refund','no money back requested'])) return;
      if (stHasAny(lower, ['policy is clearer','policy is clear','thanks for explaining',
            'understand the policy','refund policy']) &&
          stHasAny(lower, ['thanks','thank you','clearer','understand','explaining'])) return;
      if (stHasAny(lower, ['please return','return the duplicate charge','charge refunded',
          'charge to be refunded','want the charge refunded','want the second charge refunded',
          'money back','refund the charge','refund my','please refund','request a refund']))
        best = Math.max(best, 3);
      else if (stHasPhrase(lower, 'refund') &&
          stHasAny(lower, ['please','want','only want','request','asking for','return']))
        best = Math.max(best, 2);
    } else if (kind === 'status') {
      if (stHasAny(lower, ['where is',"where's",'where are','tell me the package progress',
          'tell me the parcel progress','what is the status','track the shipment',
          'track my package','delivered yet','arrived yet','whether the shipment has arrived',
          'whether the parcel has arrived','shipment has arrived','parcel has arrived',
          'package progress'])) best = Math.max(best, 3);
      else if (stHasAny(lower, ['where',"where's"]) &&
          stHasAny(lower, ['parcel','package','shipment']) &&
          stHasAny(lower, ['tell me','please','want to know'])) best = Math.max(best, 3);
      else if (stHasAny(lower, ['progress','tracking','delivery status']) &&
          stHasAny(lower, ['tell me','please','what','where','question','ask']))
        best = Math.max(best, 2);
    } else if (kind === 'change_address') {
      if (stHasAny(lower, ['no address changes','no address change','keep the delivery address',
          'keep my address','address as it is','address unchanged','no address update'])) return;
      if (stHasAny(lower, ['replace my shipping address','change my delivery address',
          'update my delivery address','modify the shipping address','send it to my new office',
          'send it to the new office','new delivery address','change my address','update my address']))
        best = Math.max(best, 3);
      else if (stHasPhrase(lower, 'address') &&
          stHasAny(lower, ['replace','change','update','modify','send it to']))
        best = Math.max(best, 2);
    }
  });
  return best;
}
function stIntent(task) {
  var best = null, kinds = ['refund','status','change_address','cancel'];
  for (var i = 0; i < kinds.length; i++) {
    var kind = kinds[i];
    var present = task.criteria.some(function (c) {
      return stCriterionKind(c.label, c.description) === kind;
    });
    if (!present) continue;
    var score = stIntentScore(task.state, kind);
    if (score > (best ? best[1] : 0)) best = [kind, score];
    else if (score > 0 && best && best[1] === score) return null;
  }
  if (best && best[1] > 0 && best[1] >= 2) return stLabelForKind(task, best[0]);
  return stLabelForKind(task, 'other');
}
function stRubricLabel(task, level) {
  var crit = task.criteria.filter(function (c) { return c.label.trim() === String(level); })[0];
  if (!crit) return null;
  return task.allowed.includes(crit.label) ? crit.label : null;
}
function stOrdinal(task) {
  var state = task.state.toLowerCase();
  var noLoss = stHasAny(state, ['no data loss','no records lost','no records are lost',
    'no missing data','nothing has been lost','stored data remains intact','records remain intact']);
  var catastrophicDenied = stHasAny(state, ['possible data loss','no irreversible data loss','no physical harm']);
  var catastrophic = !catastrophicDenied && stHasAny(state, ['irreversibly deleted',
    'permanently gone','permanently deleted','confirmed irreversible data loss',
    'physical harm occurred','irreversible loss confirmed']);
  if (catastrophic) return stRubricLabel(task, 3);
  var negated = stHasAny(state, ['no function failure','no function impaired','no failure','no users are blocked']);
  var impairment = !negated && stHasAny(state, ['cannot',"can't",'blocked','down','unavailable',
    'failure','failed','impaired','cannot edit','cannot sign in','cannot log in']);
  var many = stHasAny(state, ['many users','all customers','every customer','every subscriber','all users','everyone']);
  var core = stHasAny(state, ['core function','sign in','sign-in','login','order editing','edit orders']);
  if (impairment && many && core && noLoss) return stRubricLabel(task, 2);
  var single = stHasAny(state, ['one user','single user','a single user','one customer',
    'single customer','one support agent','one agent']);
  var workaround = stHasAny(state, ['workaround','can still','still works','still working',
    'can open it','viewing the attachment online still works','but can export','but can open']);
  if (impairment && single && workaround) return stRubricLabel(task, 1);
  var cosmetic = stHasAny(state, ['cosmetic','icon is misaligned','only an icon',
    'only a visual issue','banner says possible data loss']);
  var functionsOk = stHasAny(state, ['every function works','all features work normally',
    'every function working','no function failure','functions work normally','all functions work']);
  if ((cosmetic && functionsOk) ||
      (stHasAny(state, ['no function impaired','no missing data','every function working']) && !impairment))
    return stRubricLabel(task, 0);
  return null;
}
function stExtractionTerms(label, description, kind) {
  var terms = [];
  if (kind === 'courier') terms = ['courier','courier delivery'];
  else if (kind === 'pickup') terms = ['pickup','pick up','collection','depot pickup'];
  else if (kind === 'post') terms = ['postal service','postal','by post','post'];
  else {
    var l = stNormalize(label).replace(/_/g, ' ');
    if (l) terms.push(l);
    var first = stNormalize(description).split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
    if (first) terms.push(first);
  }
  terms.sort(function (a, b) { return b.length - a.length; });
  return Array.from(new Set(terms));
}
function stExtraction(task) {
  var state = task.state.toLowerCase(), latest = null, anyConfirmed = false;
  task.criteria.forEach(function (criterion) {
    var kind = stCriterionKind(criterion.label, criterion.description);
    if (kind === 'unknown') return;
    var terms = stExtractionTerms(criterion.label, criterion.description, kind);
    var mostRecent = null;
    terms.forEach(function (term) {
      var offset = 0;
      while (offset < state.length) {
        var found = state.indexOf(term, offset);
        if (found === -1) break;
        var start = found, end = start + term.length;
        var before = state.slice(Math.max(0, start - 40), start);
        var after = state.slice(end, Math.min(state.length, end + 40));
        var context = state.slice(Math.max(0, start - 40), Math.min(state.length, end + 40));
        var beforeNear = before.slice(Math.max(0, before.length - 24));
        var cancelled = stHasAny(after, ['was cancelled','was canceled','cancelled','canceled']) ||
          stHasAny(beforeNear, ['cancelling','cancelled','canceled']);
        var speculative = stHasAny(before, ['considered','earlier','old email','old plan',
            'asked about','question about','superseded']) ||
          stHasAny(context, ['might use','might be','if approved','possible','possibility',
            'awaiting approval','not booked','not confirmed','unavailable','did not change',
            'did not alter','asked whether']);
        var committed = stHasAny(before, ['confirmed','booked','final','signed','handed','sent',
            'selected','chosen','arrangement','order says','order is']) ||
          stHasAny(after, ['booked','confirmed','handed','sent','selected','chosen']);
        if (cancelled) {
          if (!mostRecent || start > mostRecent[0]) mostRecent = [start, false];
        } else if (committed && !speculative) {
          if (!mostRecent || start > mostRecent[0]) mostRecent = [start, true];
        }
        offset = Math.max(end, start + 1);
      }
    });
    if (mostRecent && mostRecent[1]) {
      anyConfirmed = true;
      if (!latest || mostRecent[0] > latest[0]) latest = [mostRecent[0], criterion.label];
    }
  });
  if (anyConfirmed) return latest ? latest[1] : null;
  return stLabelForKind(task, 'unknown');
}
function stRequestText(state) {
  var markers = ['Request: ', 'Task: '];
  for (var i = 0; i < markers.length; i++) {
    var start = state.indexOf(markers[i]);
    if (start !== -1) {
      var rest = state.slice(start + markers[i].length), lower = rest.toLowerCase();
      var ends = ['Response:','Answer:','Answer is ','the answer gives','the answer says',
        'answer gives','answer says','is answered']
        .map(function (m) { return lower.indexOf(m.toLowerCase()); })
        .filter(function (p) { return p !== -1; });
      var end = ends.length ? Math.min.apply(null, ends) : rest.length;
      return rest.slice(0, end).trim();
    }
  }
  return state;
}
function stResponseText(state) {
  var lower = state.toLowerCase();
  var markers = ['Response:','Answer:','Answer is ','the answer gives ','the answer says ',
    'answer gives ','answer says ','is answered '];
  var best = null;
  markers.forEach(function (marker) {
    var pos = lower.indexOf(marker.toLowerCase());
    if (pos !== -1 && (!best || pos < best[0])) best = [pos, marker];
  });
  if (!best) return null;
  var text = state.slice(best[0] + best[1].length).trim();
  return text.replace(/^[. `]+|[. `]+$/g, '');
}
function stExactWordCount(request) {
  var words = request.split(/\s+/).filter(Boolean);
  for (var i = 0; i + 1 < words.length; i++) {
    if (words[i] === 'exactly') {
      var digits = words[i + 1].replace(/^\D+|\D+$/g, '');
      if (/^\d+$/.test(digits)) return parseInt(digits, 10);
    }
  }
  return null;
}
function stExtractNumbers(text) {
  var values = [], i = 0;
  while (i < text.length) {
    if (/\d/.test(text[i])) {
      var start = i;
      while (i < text.length && /[\d.]/.test(text[i])) i++;
      var v = parseFloat(text.slice(start, i));
      if (!isNaN(v)) values.push(v);
    } else i++;
  }
  return values;
}
function stReferenceText(state) {
  var lower = state.toLowerCase();
  var markers = ['Reference: ','Reference lists ','Reference contains ','Reference says ',
    'Reference departures are '];
  for (var i = 0; i < markers.length; i++) {
    var pos = lower.indexOf(markers[i].toLowerCase());
    if (pos !== -1) {
      var rest = state.slice(pos + markers[i].length), rl = rest.toLowerCase();
      var ends = ['Response:','Answer:','Answer is ','the answer','answer gives','answer says']
        .map(function (m) { return rl.indexOf(m.toLowerCase()); })
        .filter(function (p) { return p !== -1; });
      var end = ends.length ? Math.min.apply(null, ends) : rest.length;
      return rest.slice(0, end).trim().replace(/\.$/, '');
    }
  }
  return null;
}
function stListItems(reference) {
  var value = reference.trim().toLowerCase();
  var prefixes = ['lists ','contains ','both colors ','both items ','the colors are '];
  for (var i = 0; i < prefixes.length; i++) {
    if (value.startsWith(prefixes[i])) { value = value.slice(prefixes[i].length).trim(); break; }
  }
  var items = [];
  value.split(/[,;]/).forEach(function (part) {
    part.split(' and ').forEach(function (item) {
      item = item.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (item) items.push(item);
    });
  });
  return items;
}
function stReferenceOpenStatus(state, lowerState) {
  var reference = (stReferenceText(state) || lowerState).toLowerCase();
  var closed = stHasPhrase(reference, 'closed') || stHasPhrase(lowerState, 'closed sunday');
  var open = stHasPhrase(reference, 'open') || stHasPhrase(lowerState, 'library is open');
  var asksOpen = stHasAny(lowerState, ['open sunday','opens sunday','whether it opens','is the library open']);
  if (!asksOpen || (!closed && !open)) return null;
  return [open && !closed, true];
}
function stEarliestLabeledTime(state) {
  var lower = state.toLowerCase(), best = null, i = 0;
  var stop = ['at','for','is','are','departs','departure','leaves','train','and','the'];
  while (i + 4 < lower.length) {
    if (/\d\d:\d\d/.test(lower.slice(i, i + 5))) {
      var hour = parseInt(lower.slice(i, i + 2), 10), minute = parseInt(lower.slice(i + 3, i + 5), 10);
      if (hour < 24 && minute < 60) {
        var before = lower.slice(0, i).split(/\s+/).filter(Boolean).reverse().slice(0, 4);
        var after = lower.slice(i + 5).split(/\s+/).filter(Boolean).slice(0, 4);
        function pick(words) {
          var w = words.filter(function (x) { return !stop.includes(x); })[0];
          return w == null ? null : w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        }
        var label = pick(after);
        if (label == null) label = pick(before);
        if (label == null) return best;
        label = label.trim();
        var mod = hour * 60 + minute;
        if (!best || mod < best[1]) best = [label, mod];
      }
      i += 5;
    } else i++;
  }
  return best;
}
function stAdequacy(task) {
  var state = task.state, request = stRequestText(state), response = stResponseText(state);
  var lowerRequest = request.toLowerCase(), lowerState = state.toLowerCase();
  var required = stExactWordCount(lowerRequest);
  if (required != null) {
    if (response == null) return null;
    var count = response.replace(/^[^\p{L}\p{N}\s]+|[^\p{L}\p{N}\s]+$/gu, '')
      .split(/\s+/).filter(Boolean).length;
    return stBoolLabel(task, count === required);
  }
  if (stHasAny(lowerRequest, ['json array','array containing','output an array','return an array'])) {
    if (response == null) return null;
    var parsed = null, parseOk = true;
    try { parsed = JSON.parse(response.trim()); } catch (e) { parseOk = false; }
    if (parseOk) {
      var isArray = Array.isArray(parsed);
      var expectedNumbers = stExtractNumbers(lowerRequest);
      var contains = isArray && expectedNumbers.every(function (expected) {
        return parsed.some(function (item) {
          return typeof item === 'number' && Math.abs(item - expected) < 1e-9;
        });
      });
      return stBoolLabel(task, isArray && contains);
    }
    if (stHasAny(lowerState, ['object with','response is an object','answer is an object']))
      return stBoolLabel(task, false);
    return null;
  }
  if (stHasAny(lowerRequest, ['sum','add','plus','product','multiply','times','multiplied']) ||
      lowerRequest.includes('+') || lowerRequest.includes('*')) {
    var values = stExtractNumbers(lowerRequest);
    if (values.length >= 2) {
      var expected = stHasAny(lowerRequest, ['product','multiply','times','multiplied','*'])
        ? values[0] * values[1] : values[0] + values[1];
      if (response == null) return null;
      var actual = parseFloat(response.trim().replace(/^[^\d.+-]+|[^\d.+-]+$/g, ''));
      if (isNaN(actual) || !/^[+-]?[\d.]+$/.test(response.trim().replace(/^[^\d.+-]+|[^\d.+-]+$/g, '')))
        return null;
      return stBoolLabel(task, Math.abs(actual - expected) < 1e-9);
    }
  }
  if (stHasPhrase(lowerState, 'both')) {
    var reference = stReferenceText(state);
    if (reference != null && response != null) {
      var items = stListItems(reference);
      if (items.length >= 2) {
        var complete = items.every(function (item) { return stHasPhrase(response, item); });
        return stBoolLabel(task, complete);
      }
    }
  }
  var openStatus = stReferenceOpenStatus(state, lowerState);
  if (openStatus) {
    if (response == null) return null;
    var answer = response.toLowerCase();
    var saysYes = stHasAny(answer, ['yes','it is open','open on sunday','it opens']);
    var saysNo = stHasAny(answer, ['no','it is closed','closed on sunday','does not open','is not open']);
    if (saysYes || saysNo) {
      var expectedAnswer = openStatus[1] ? openStatus[0] : !openStatus[0];
      return stBoolLabel(task, expectedAnswer ? saysYes : saysNo);
    }
  }
  var earliest = stEarliestLabeledTime(state);
  if (earliest) {
    if (response == null) return null;
    return stBoolLabel(task, stHasPhrase(response, earliest[0]));
  }
  return null;
}
function stRouting(task) {
  var text = task.state.toLowerCase();
  var noRepo = stHasAny(text, ['do not modify any repository files',"don't modify any repository files",
    'do not modify repository files',"don't modify repository files",'without repository operations',
    'no repository operations','without modifying the repository','without changing the repository',
    'no files need editing']);
  var repoWork = stHasAny(text, ['inspect repository','inspect repo','inspect the project',
    'edit repository files','edit repo files','edit files','run the test suite',
    'execute the test suite','run tests','repair the parser','modify the codebase',
    'modify repository','modify repo']);
  var kind;
  if (repoWork && !noRepo) kind = 'coding_agent';
  else if (stHasAny(text, ['calendar service','calendar app','use the calendar','move my meeting',
      'reschedule my meeting','external service','send this through the service'])) kind = 'tools';
  else if ((stHasAny(text, ['attached','provided document','supplied document','this document',
        'the document','the file']) &&
      stHasAny(text, ['read','open','extract','summarize','review','according to','find the'])) ||
      stHasAny(text, ['attached contract','attached agreement','provided document','supplied document',
        'read the contract','read the agreement','from the provided','from the attached'])) kind = 'document';
  else if (stHasAny(text, ['least common multiple','lcm','compute','calculate','prove','arithmetic',
      'what is the sum'])) kind = 'math';
  else if (stHasAny(text, ['write a ','write code','code for','function that','program to',
      'implement a function','without repository','no files need editing'])) kind = 'coding';
  else kind = 'other';
  return stLabelForKind(task, kind);
}
function structuredAnswer(input) {
  var task = stParseTask(input);
  if (!task) return null;
  var candidate = null, key = task.family + '/' + task.taskType;
  if (key === 'policy/noul') candidate = stPolicy(task);
  else if (key === 'intent/choice') candidate = stIntent(task);
  else if (key === 'ordinal/score') candidate = stOrdinal(task);
  else if (key === 'extraction/choice') candidate = stExtraction(task);
  else if (key === 'adequacy/noul') candidate = stAdequacy(task);
  else if (key === 'routing/choice') candidate = stRouting(task);
  else return null;
  if (candidate == null) return null;
  var allowed = task.allowed.filter(function (label) {
    return label.toLowerCase() === candidate.toLowerCase();
  })[0];
  return allowed == null ? null : allowed;
}
function proceduralAnswer(input, deepQaOverrides) {
  input = String(input == null ? '' : input);
  if (utf8Len(input) > 64 * 1024) return null;
  var structured = structuredAnswer(input);
  if (structured != null) return structured;
  if (input.startsWith('Fix the bug in this Rust function.')) return pqCodePatch(input);
  if (input.startsWith('You have one tool:')) return pqToolCall(input);
  if (input.startsWith('Compute:')) {
    var expr = input.slice(8).split('\n')[0].trim();
    var value = evalMath(expr);
    if (value == null || !isFinite(value) || Math.abs(value - Math.round(value)) > 1e-9 ||
        value < -9223372036854775808 || value > 9223372036854775807) return null;
    return String(Math.round(value));
  }
  var question = null;
  input.split('\n').forEach(function (line) {
    if (question == null && line.startsWith('Question: ')) question = line.slice(10);
  });
  if (question == null) return null;
  if (question.startsWith('Do the records agree about ')) return pqContradiction(input, question);
  if (question.startsWith('What was ') && question.includes(' as of ')) return pqTemporal(input, question);
  if (question.startsWith('Which city is the project led by ')) return pqMultiHop(input, question, deepQaOverrides);
  var fact = pqFactLookup(input, question);
  if (fact != null) return fact;
  if (input.includes('INSUFFICIENT_EVIDENCE')) return 'INSUFFICIENT_EVIDENCE';
  return null;
}

/* ================= pseudo_ai_coding_extra.rs + _tasks.rs ==========
 * Bounded deterministic coding-task templates (15 languages for
 * gcd/count-vowels/two-fer; Rust fill_vec/let; GDScript rotate/input;
 * GDevelop double-jump recipe; landing-page + etch-a-sketch HTML).
 * Template text extracted verbatim from the Rust sources. */
var GCD_TEMPLATES={"python": "def gcd(a, b):\n    while b != 0:\n        a, b = b, a % b\n    return a", "javascript": "function gcd(a, b) {\n  a = Math.abs(a); b = Math.abs(b);\n  while (b !== 0) [a, b] = [b, a % b];\n  return a;\n}", "typescript": "function gcd(a: number, b: number): number {\n  a = Math.abs(a); b = Math.abs(b);\n  while (b !== 0) [a, b] = [b, a % b];\n  return a;\n}", "rust": "fn gcd(mut a: u64, mut b: u64) -> u64 {\n    while b != 0 {\n        let remainder = a % b;\n        a = b;\n        b = remainder;\n    }\n    a\n}", "gdscript": "func gcd(a: int, b: int) -> int:\n\twhile b != 0:\n\t\tvar remainder: int = a % b\n\t\ta = b\n\t\tb = remainder\n\treturn a", "go": "func gcd(a int, b int) int {\n    for b != 0 {\n        a, b = b, a%b\n    }\n    return a\n}", "java": "static int gcd(int a, int b) {\n    while (b != 0) {\n        int remainder = a % b;\n        a = b;\n        b = remainder;\n    }\n    return a;\n}", "c": "int gcd(int a, int b) {\n    while (b != 0) {\n        int remainder = a % b;\n        a = b;\n        b = remainder;\n    }\n    return a;\n}", "cpp": "int gcd(int a, int b) {\n    while (b != 0) {\n        int remainder = a % b;\n        a = b;\n        b = remainder;\n    }\n    return a;\n}", "csharp": "static int Gcd(int a, int b) {\n    while (b != 0) {\n        int remainder = a % b;\n        a = b;\n        b = remainder;\n    }\n    return a;\n}", "ruby": "def gcd(a, b)\n  a, b = b, a % b while b != 0\n  a\nend", "php": "function gcd(int $a, int $b): int {\n    while ($b !== 0) {\n        [$a, $b] = [$b, $a % $b];\n    }\n    return $a;\n}", "swift": "func gcd(_ a: Int, _ b: Int) -> Int {\n    var (a, b) = (abs(a), abs(b))\n    while b != 0 {\n        let remainder = a % b\n        a = b\n        b = remainder\n    }\n    return a\n}", "kotlin": "fun gcd(a: Long, b: Long): Long {\n    var x = kotlin.math.abs(a)\n    var y = kotlin.math.abs(b)\n    while (y != 0L) {\n        val remainder = x % y\n        x = y\n        y = remainder\n    }\n    return x\n}", "bash": "gcd() {\n  local a=$1 b=$2 remainder\n  while (( b != 0 )); do\n    remainder=$((a % b))\n    a=$b\n    b=$remainder\n  done\n  printf '%d\\n' \"$a\"\n}"};
var VOWEL_TEMPLATES={"python": "def count_vowels(text):\n    return sum(char.lower() in \"aeiou\" for char in text)", "javascript": "function countVowels(text) {\n  let count = 0;\n  for (const char of text.toLowerCase()) {\n    if (\"aeiou\".includes(char)) count++;\n  }\n  return count;\n}", "typescript": "function countVowels(text: string): number {\n  let count = 0;\n  for (const char of text.toLowerCase()) {\n    if (\"aeiou\".includes(char)) count++;\n  }\n  return count;\n}", "rust": "fn count_vowels(text: &str) -> usize {\n    text.chars().filter(|c| \"aeiouAEIOU\".contains(*c)).count()\n}", "gdscript": "func count_vowels(text: String) -> int:\n\tvar count := 0\n\tfor character in text.to_lower():\n\t\tif \"aeiou\".contains(character):\n\t\t\tcount += 1\n\treturn count", "go": "import \"strings\"\n\nfunc countVowels(text string) int {\n    count := 0\n    for _, character := range strings.ToLower(text) {\n        if strings.ContainsRune(\"aeiou\", character) { count++ }\n    }\n    return count\n}", "java": "static int countVowels(String text) {\n    int count = 0;\n    for (int i = 0; i < text.length(); i++) {\n        if (\"aeiou\".indexOf(Character.toLowerCase(text.charAt(i))) >= 0) count++;\n    }\n    return count;\n}", "c": "#include <ctype.h>\n#include <stddef.h>\n\nsize_t count_vowels(const char *text) {\n    size_t count = 0;\n    for (const unsigned char *p = (const unsigned char *)text; *p; p++) {\n        int c = tolower(*p);\n        if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') count++;\n    }\n    return count;\n}", "cpp": "#include <cctype>\n#include <cstddef>\n#include <string>\n\nstd::size_t countVowels(const std::string& text) {\n    std::size_t count = 0;\n    for (unsigned char ch : text) {\n        char lower = static_cast<char>(std::tolower(ch));\n        if (lower == 'a' || lower == 'e' || lower == 'i' || lower == 'o' || lower == 'u') count++;\n    }\n    return count;\n}", "csharp": "static int CountVowels(string text) {\n    int count = 0;\n    foreach (char ch in text) {\n        if (\"aeiouAEIOU\".IndexOf(ch) >= 0) count++;\n    }\n    return count;\n}", "ruby": "def count_vowels(text)\n  text.count(\"aeiouAEIOU\")\nend", "php": "function countVowels(string $text): int {\n    preg_match_all('/[aeiou]/i', $text, $matches);\n    return count($matches[0]);\n}", "swift": "func countVowels(_ text: String) -> Int {\n    text.lowercased().filter { \"aeiou\".contains($0) }.count\n}", "kotlin": "fun countVowels(text: String): Int = text.count { it.lowercaseChar() in \"aeiou\" }", "bash": "count_vowels() {\n  local text=${1-} count=0 i character\n  for ((i = 0; i < ${#text}; i++)); do\n    character=${text:i:1}\n    case \"$character\" in [aeiouAEIOU]) ((count += 1));; esac\n  done\n  printf '%d\\n' \"$count\"\n}"};
var TWO_FER_TEMPLATES={"python": "def two_fer(name=\"you\"):\n    return f\"One for {name}, one for me.\"", "javascript": "function twoFer(name = \"you\") {\n  return `One for ${name}, one for me.`;\n}", "typescript": "function twoFer(name: string = \"you\"): string {\n  return `One for ${name}, one for me.`;\n}", "rust": "pub fn two_fer(name: Option<&str>) -> String {\n    format!(\"One for {}, one for me.\", name.unwrap_or(\"you\"))\n}", "gdscript": "func two_fer(name: String = \"you\") -> String:\n\treturn \"One for %s, one for me.\" % name", "go": "// An empty name represents an omitted name in Go's string-only API.\nfunc TwoFer(name string) string {\n    if name == \"\" {\n        name = \"you\"\n    }\n    return \"One for \" + name + \", one for me.\"\n}", "java": "static String twoFer() {\n    return twoFer(\"you\");\n}\n\nstatic String twoFer(String name) {\n    return \"One for \" + name + \", one for me.\";\n}", "c": "#include <stddef.h>\n#include <stdio.h>\n\nvoid two_fer(char *out, size_t out_size, const char *name) {\n    const char *person = (name == NULL || name[0] == '\\0') ? \"you\" : name;\n    (void)snprintf(out, out_size, \"One for %s, one for me.\", person);\n}", "cpp": "#include <string>\n\nstd::string two_fer(const std::string& name = \"you\") {\n    return \"One for \" + name + \", one for me.\";\n}", "csharp": "static string TwoFer(string name = \"you\") => $\"One for {name}, one for me.\";", "ruby": "def two_fer(name = \"you\")\n  \"One for #{name}, one for me.\"\nend", "php": "function twoFer(?string $name = null): string {\n    $name ??= 'you';\n    return \"One for {$name}, one for me.\";\n}", "swift": "func twoFer(_ name: String? = nil) -> String {\n    \"One for \\(name ?? \\\"you\\\"), one for me.\"\n}", "kotlin": "fun twoFer(name: String = \"you\"): String = \"One for $name, one for me.\"", "bash": "two_fer() {\n  local name=\"${1:-you}\"\n  printf 'One for %s, one for me.' \"$name\"\n}"};
var RUST_FILL_VEC="fn fill_vec(mut vec: Vec<i32>) -> Vec<i32> {\n    vec.push(88);\n    vec\n}";
var GDSCRIPT_ROTATE="extends Sprite2D\n\n@export var rotation_speed: float = 2.0\n\nfunc _process(delta: float) -> void:\n\trotation += rotation_speed * delta";
var GDSCRIPT_INPUT_MOVEMENT="extends Sprite2D\n\n@export var rotation_speed: float = 2.0\n@export var move_speed: float = 400.0\n\nfunc _process(delta: float) -> void:\n\tvar turn_axis: float = Input.get_axis(\"ui_left\", \"ui_right\")\n\tvar moving_forward: bool = Input.is_action_pressed(\"ui_up\")\n\tapply_controls(turn_axis, moving_forward, delta)\n\nfunc apply_controls(turn_axis: float, moving_forward: bool, delta: float) -> void:\n\trotation += turn_axis * rotation_speed * delta\n\tif moving_forward:\n\t\tposition += Vector2.UP.rotated(rotation) * move_speed * delta";
var GDEVELOP_DOUBLE_JUMP="GDevelop visual event-sheet recipe (static/manual; replace Player and input names with the project's names):\n\nScene variable: JumpCount (number).\n\nEvent 1 \u2014 initialize:\n  Condition: At the beginning of the scene\n  Action: Change scene variable JumpCount to 0\n\nEvent 2 \u2014 reset on landing (place before the jump event):\n  Condition: Player's Platformer character behavior is on the floor\n  Action: Change scene variable JumpCount to 0\n\nEvent 3 \u2014 allow at most two jumps:\n  Conditions: Space/jump input is pressed (trigger once); scene variable JumpCount < 2\n  Actions: Simulate the jump input for Player's Platformer character behavior; add 1 to scene variable JumpCount\n\nThis describes native Conditions/Actions, not JavaScript Code-event syntax or validated GDevelop project JSON.";
var LANDING_PAGE_HTML="<!doctype html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  <title>Product landing page</title>\n  <style>\n    :root {\n      /* Replace these starter tokens with the palette and type from the design brief. */\n      --ink: #172033;\n      --muted: #536078;\n      --accent: #3157c8;\n      --surface: #f4f6fb;\n      --paper: #ffffff;\n      --space: clamp(1rem, 4vw, 3rem);\n      font-family: system-ui, sans-serif;\n      color: var(--ink);\n      background: var(--surface);\n    }\n    * { box-sizing: border-box; }\n    body { margin: 0; line-height: 1.55; }\n    .wrap { width: min(70rem, calc(100% - 2rem)); margin-inline: auto; }\n    header, footer { padding: 1rem 0; }\n    nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; }\n    nav a, .button { color: var(--accent); }\n    .hero { display: grid; grid-template-columns: 1.2fr 0.8fr; gap: var(--space); align-items: center; padding-block: clamp(3rem, 9vw, 7rem); }\n    .hero h1 { max-width: 12ch; margin: 0 0 1rem; font-size: clamp(2.5rem, 7vw, 5rem); line-height: 1.02; }\n    .hero p, .feature p { color: var(--muted); }\n    .button { display: inline-block; padding: 0.8rem 1.1rem; border-radius: 0.5rem; background: var(--paper); font-weight: 700; text-decoration: none; }\n    .panel, .feature { padding: var(--space); border-radius: 1rem; background: var(--paper); }\n    .features { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; padding-bottom: var(--space); }\n    footer { color: var(--muted); border-top: 1px solid #d7dce7; }\n    @media (max-width: 700px) { .hero { grid-template-columns: 1fr; } .features { grid-template-columns: 1fr; } }\n  </style>\n</head>\n<body>\n  <header class=\"wrap\">\n    <nav aria-label=\"Main navigation\"><strong>Brand</strong><a href=\"#features\">Features</a><a href=\"#contact\">Contact</a></nav>\n  </header>\n  <main class=\"wrap\">\n    <section class=\"hero\" aria-labelledby=\"hero-title\">\n      <div><p>INTRODUCING</p><h1 id=\"hero-title\">A clear promise for your next big idea.</h1><p>Explain the product's main benefit in one concise sentence, then invite visitors to learn more.</p><a class=\"button\" href=\"#features\">Explore the features</a></div>\n      <div class=\"panel\" aria-label=\"Image placeholder\"><p>Add the supplied artwork or product image here.</p></div>\n    </section>\n    <section id=\"features\" aria-labelledby=\"features-title\">\n      <h2 id=\"features-title\">Made to help you move forward</h2>\n      <div class=\"features\">\n        <article class=\"feature\"><h3>Simple</h3><p>Describe the first useful benefit.</p></article>\n        <article class=\"feature\"><h3>Flexible</h3><p>Describe the second useful benefit.</p></article>\n        <article class=\"feature\"><h3>Reliable</h3><p>Describe the third useful benefit.</p></article>\n      </div>\n    </section>\n    <section id=\"contact\" class=\"panel\"><h2>Ready to get started?</h2><p>Replace this copy with the call to action from the brief.</p><a class=\"button\" href=\"mailto:hello@example.com\">Get in touch</a></section>\n  </main>\n  <footer class=\"wrap\"><small>\u00a9 Brand. Replace with the required footer details.</small></footer>\n</body>\n</html>";
var ETCH_A_SKETCH_HTML="<!doctype html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  <title>Browser Sketchpad</title>\n  <style>\n    body { max-width: 44rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.5 system-ui, sans-serif; }\n    .controls { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; margin-bottom: 1rem; }\n    label { display: grid; gap: 0.25rem; }\n    .canvas { width: min(90vw, 480px); aspect-ratio: 1; display: grid; grid-template-columns: repeat(var(--grid-size, 16), minmax(0, 1fr)); border: 1px solid #555; touch-action: none; }\n    .cell { min-width: 0; background: white; border: 1px solid #e5e7eb; }\n    .cell.drawn { background: #222; }\n  </style>\n</head>\n<body>\n  <main>\n    <h1>Sketchpad</h1>\n    <div class=\"controls\">\n      <label for=\"grid-size\">Grid size (1\u2013100)<input id=\"grid-size\" type=\"number\" min=\"1\" max=\"100\" value=\"16\"></label>\n      <button id=\"resize\" type=\"button\">Resize grid</button>\n    </div>\n    <div id=\"grid\" class=\"canvas\" role=\"grid\" aria-label=\"Drawing grid\"></div>\n  </main>\n  <script>\n    const grid = document.querySelector(\"#grid\");\n    const sizeInput = document.querySelector(\"#grid-size\");\n    function buildGrid(requestedSize) {\n      const parsed = Number.parseInt(requestedSize, 10);\n      const size = Number.isFinite(parsed) ? Math.max(1, Math.min(100, parsed)) : 16;\n      grid.replaceChildren();\n      grid.style.setProperty(\"--grid-size\", String(size));\n      for (let i = 0; i < size * size; i++) {\n        const cell = document.createElement(\"div\");\n        cell.className = \"cell\";\n        cell.setAttribute(\"role\", \"gridcell\");\n        cell.addEventListener(\"pointerenter\", () => cell.classList.add(\"drawn\"));\n        cell.addEventListener(\"pointerdown\", () => cell.classList.add(\"drawn\"));\n        grid.append(cell);\n      }\n    }\n    document.querySelector(\"#resize\").addEventListener(\"click\", () => buildGrid(sizeInput.value));\n    buildGrid(16);\n  </script>\n</body>\n</html>";
function codingExtraTask(n, lang) {
  var asks = ['write','implement','create','build','function','program','code']
    .some(function (w) { return n.includes(w); });
  if (!asks) return null;
  var language = lang || 'python';
  if (n.includes('greatest common divisor') || n.includes('greatest-common-divisor') ||
      n.split(/\s+/).includes('gcd'))
    return GCD_TEMPLATES[language] || null;
  if (n.includes('count vowels') || n.includes('count the vowels') ||
      n.includes('count english vowels') || n.includes('number of vowels') ||
      n.includes('count_vowels'))
    return VOWEL_TEMPLATES[language] || null;
  return null;
}
function developmentTask(prompt, lang) {
  var n = String(prompt == null ? '' : prompt).toLowerCase();
  var extra = codingExtraTask(n, lang || null);
  if (extra != null) return extra;
  if (n.includes('two-fer') || n.includes('two fer') ||
      (n.includes('one for') && n.includes('one for me')))
    return TWO_FER_TEMPLATES[lang || 'python'] || null;
  if (n.includes('etch-a-sketch') || n.includes('sketchpad') ||
      n.includes('16x16 grid') || n.includes('16×16 grid'))
    return ETCH_A_SKETCH_HTML;
  if ((n.includes('landing page') ||
       (n.includes('complete web page') && n.includes('design brief'))) &&
      (n.includes('build') || n.includes('web page')))
    return LANDING_PAGE_HTML;
  if (lang === 'gdevelop' && (n.includes('double jump') || n.includes('double-jump')))
    return GDEVELOP_DOUBLE_JUMP;
  if (lang === 'gdscript' || n.includes('rotating icon') ||
      n.includes('left/right input') || n.includes('up action moves')) {
    if (n.includes('rotate in circles') || n.includes('frame-processing callback') ||
        n.includes('frame processing callback')) return GDSCRIPT_ROTATE;
    if (n.includes('left/right input') || n.includes('delta-scaled movement') ||
        n.includes('up action moves')) return GDSCRIPT_INPUT_MOVEMENT;
  }
  if (lang === 'rust' || n.includes('fill_vec') || n.includes('missing declaration keyword')) {
    if (n.includes('missing declaration keyword') || n.includes('variable x has the value 5'))
      return 'let x = 5;';
    if (n.includes('fill_vec') || n.includes('appends 88') || n.includes('22, 44, 66, 88'))
      return RUST_FILL_VEC;
  }
  return null;
}
var CODING_LANGUAGES = ['python','javascript','typescript','rust','gdscript','go','java',
  'c','cpp','csharp','ruby','php','swift','kotlin','bash'];

/* ================= pseudo_ai_generation_learning.rs ===============
 * Bounded exact-recall retrieval memory: verifier bar 0.8, caps
 * 512 entries / 2 MiB resident / 4 KiB query / 24 KiB answer,
 * conflict never overwrites, FIFO eviction, versioned JSON snapshot
 * (host owns file IO; serialize/deserialize here). Entry byte
 * accounting uses Rust size_of::<LearnedGeneration>() = 88
 * (3 Strings 24B + enum/f32/u32 padded to 16) + 64. */
var LEARN_VERIFIER_BAR = 0.8;
var GEN_MAX_MEMORIES = 512, GEN_MAX_BYTES = 2 * 1024 * 1024,
    GEN_MAX_QUERY = 4 * 1024, GEN_MAX_ANSWER = 24 * 1024,
    GEN_MAX_FILE = 16 * 1024 * 1024, GEN_ENTRY_OVERHEAD = 88 + 64;
var GENERATION_SOURCES = ['seeded','gguf','frontier_agent','human_authored','other'];
function genNormalizeQuery(query) {
  return String(query).trim().toLowerCase().split(/\s+/).filter(Boolean)
    .join(' ').replace(/[?.]+$/, '');
}
function GenerationMemory() { this.entries = []; this.resident = 0; }
function genEntryBytes(e) {
  return utf8Len(e.question) + utf8Len(e.normalizedQuery) + utf8Len(e.answer) + GEN_ENTRY_OVERHEAD;
}
GenerationMemory.prototype.learn = function (query, answer, source, verifierScore) {
  if (!isFinite(verifierScore) || verifierScore > 1 || verifierScore < LEARN_VERIFIER_BAR ||
      !String(query).trim() || utf8Len(query) > GEN_MAX_QUERY ||
      !String(answer).trim() || utf8Len(answer) > GEN_MAX_ANSWER) return false;
  var normalized = genNormalizeQuery(query);
  if (!normalized) return false;
  var existing = this.entries.filter(function (e) { return e.normalizedQuery === normalized; })[0];
  if (existing) {
    if (existing.answer !== String(answer).trim()) return false;
    existing.verifierScore = Math.max(existing.verifierScore, verifierScore);
    existing.source = source;
    existing.reinforcements = Math.min(existing.reinforcements + 1, 4294967295);
    return true;
  }
  var entry = {
    question: String(query).trim(), normalizedQuery: normalized,
    answer: String(answer).trim(), source: source,
    verifierScore: f32(verifierScore), reinforcements: 1,
  };
  var entryBytes = genEntryBytes(entry);
  if (entryBytes > GEN_MAX_BYTES) return false;
  while (this.entries.length >= GEN_MAX_MEMORIES ||
         this.resident + entryBytes > GEN_MAX_BYTES) {
    var oldest = this.entries.shift();
    if (!oldest) return false;
    this.resident = Math.max(0, this.resident - genEntryBytes(oldest));
  }
  this.resident += entryBytes;
  this.entries.push(entry);
  return true;
};
GenerationMemory.prototype.answer = function (query) {
  var normalized = genNormalizeQuery(query);
  for (var i = this.entries.length - 1; i >= 0; i--) {
    var e = this.entries[i];
    if (e.normalizedQuery === normalized)
      return { text: e.answer, source: e.source, verifierScore: e.verifierScore };
  }
  return null;
};
GenerationMemory.prototype.len = function () { return this.entries.length; };
GenerationMemory.prototype.isEmpty = function () { return this.entries.length === 0; };
GenerationMemory.prototype.residentBytes = function () { return this.resident; };
GenerationMemory.prototype.verifiedRecords = function () {
  return this.entries.map(function (e) {
    return {
      question: e.question.trim() ? e.question : e.normalizedQuery,
      answer: e.answer, source: e.source, verifierScore: e.verifierScore,
    };
  });
};
GenerationMemory.prototype.serialize = function () {
  var snapshot = {
    version: 1,
    entries: this.entries.map(function (e) {
      return {
        question: e.question, normalized_query: e.normalizedQuery, answer: e.answer,
        source: e.source, verifier_score: e.verifierScore, reinforcements: e.reinforcements,
      };
    }),
  };
  var json = JSON.stringify(snapshot);
  if (utf8Len(json) > GEN_MAX_FILE)
    throw new Error('serialized generation-memory snapshot exceeds file cap');
  return json;
};
GenerationMemory.deserialize = function (json) {
  var bytes = typeof json === 'string' ? utf8(json) : json;
  if (bytes.length > GEN_MAX_FILE)
    throw new Error('generation-memory snapshot exceeds ' + GEN_MAX_FILE + ' bytes');
  var snapshot;
  try { snapshot = JSON.parse(fromUtf8(bytes)); }
  catch (e) { throw new Error('invalid generation-memory JSON: ' + e.message); }
  if (snapshot.version !== 1)
    throw new Error('unsupported generation-memory version ' + snapshot.version);
  var memory = new GenerationMemory();
  (snapshot.entries || []).forEach(function (entry) {
    var question = entry.question && entry.question.trim()
      ? entry.question : entry.normalized_query;
    memory.learn(question, entry.answer, entry.source, entry.verifier_score);
  });
  return memory;
};

/* ================= agent_memory.rs ================================
 * Titans surprise-gated MLP + HDC bind/bundle associative store
 * (paradigms_memory TitansMemory/HyperVec/Rng subset, exact init:
 * dense coordinate init, eta .9 theta .05 alpha .0005 gate .3 EMA;
 * agent overrides surprise_ema=.25, gate_floor=.002). KEIMMEM1 v2
 * binary format (v1 readable, cold momentum), CRC-32, strict caps.
 * Disk save/load = host seam over toBytes/fromBytes + storeKey(). */
function ParadigmsRng(seed) { this.v = u64(BigInt(seed)); }
ParadigmsRng.prototype.nextU64 = function () {
  this.v = u64(this.v + 0x9e3779b97f4a7c15n);
  return mix64(this.v);
};
ParadigmsRng.prototype.unit = function () {
  return f32(Number(this.nextU64() >> 40n) / 16777216);
};
ParadigmsRng.prototype.gauss = function () {
  var u1 = Math.max(Number(this.nextU64() >> 11n) / 9007199254740992, 1e-12);
  var u2 = Number(this.nextU64() >> 11n) / 9007199254740992;
  return f32(Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2));
};
function agentHashStr(s) {
  var h = fnv1a(utf8(s));
  return mix64(u64(h + 0x9e3779b97f4a7c15n));
}
function TitansParadigms(d, h) {
  if (!(d > 0 && h > 0)) throw new Error('Titans dimensions must be non-zero');
  this.d = d; this.h = h;
  var s1 = f32(1 / Math.sqrt(d)), s2 = f32(1 / Math.sqrt(h)), i;
  this.w1 = new Float32Array(h * d); this.b1 = new Float32Array(h);
  this.w2 = new Float32Array(d * h); this.b2 = new Float32Array(d);
  for (i = 0; i < h * d; i++) this.w1[i] = f32((((i * 37 + 11) % 29) - 14) / 14 * s1);
  for (i = 0; i < d * h; i++) this.w2[i] = f32((((i * 19 + 7) % 31) - 15) / 15 * s2);
  this.sW1 = new Float32Array(h * d); this.sB1 = new Float32Array(h);
  this.sW2 = new Float32Array(d * h); this.sB2 = new Float32Array(d);
  this.eta = 0.9; this.theta = 0.05; this.alpha = 0.0005;
  this.surpriseEma = 1; this.gateFrac = 0.3; this.gateFloor = 0.005;
  this.writes = 0; this.seen = 0;
}
TitansParadigms.prototype.payloadBytes = function () {
  return (this.w1.length + this.b1.length + this.w2.length + this.b2.length) * 4;
};
TitansParadigms.prototype.stateBytes = function () {
  return (this.sW1.length + this.sB1.length + this.sW2.length + this.sB2.length) * 4;
};
TitansParadigms.prototype.hidden = function (k) {
  var out = new Float32Array(this.h);
  for (var i = 0; i < this.h; i++)
    out[i] = f32(Math.tanh(f32(dotF(this.w1, i * this.d, k, 0, this.d) + this.b1[i])));
  return out;
};
TitansParadigms.prototype.read = function (k) {
  var hid = this.hidden(k), out = new Float32Array(this.d);
  for (var i = 0; i < this.d; i++)
    out[i] = f32(dotF(this.w2, i * this.h, hid, 0, this.h) + this.b2[i]);
  return out;
};
TitansParadigms.prototype.loss = function (k, v) {
  var out = this.read(k), s = 0;
  for (var i = 0; i < out.length; i++) s = f32(s + f32((out[i] - v[i]) * (out[i] - v[i])));
  return f32(s / out.length);
};
TitansParadigms.prototype.present = function (k, v, gated) {
  this.seen++;
  var hid = this.hidden(k), out = new Float32Array(this.d), i, j;
  for (i = 0; i < this.d; i++)
    out[i] = f32(dotF(this.w2, i * this.h, hid, 0, this.h) + this.b2[i]);
  var lossSum = 0;
  for (i = 0; i < this.d; i++) lossSum = f32(lossSum + f32((out[i] - v[i]) * (out[i] - v[i])));
  var loss = f32(lossSum / this.d);
  var surprising = loss > this.gateFrac * this.surpriseEma && loss > this.gateFloor;
  this.surpriseEma = f32(0.99 * this.surpriseEma + 0.01 * loss);
  if (gated && !surprising) return false;
  var dOut = new Float32Array(this.d), dHid = new Float32Array(this.h);
  for (i = 0; i < this.d; i++) dOut[i] = f32(2 * (out[i] - v[i]) / this.d);
  for (i = 0; i < this.d; i++)
    for (j = 0; j < this.h; j++) dHid[j] = f32(dHid[j] + f32(dOut[i] * this.w2[i * this.h + j]));
  for (j = 0; j < this.h; j++) dHid[j] = f32(dHid[j] * (1 - hid[j] * hid[j]));
  var gW2 = new Float32Array(this.d * this.h), gW1 = new Float32Array(this.h * this.d);
  for (i = 0; i < this.d; i++)
    for (j = 0; j < this.h; j++) gW2[i * this.h + j] = f32(dOut[i] * hid[j]);
  for (j = 0; j < this.h; j++)
    for (i = 0; i < this.d; i++) gW1[j * this.d + i] = f32(dHid[j] * k[i]);
  var eta = this.eta, theta = this.theta, alpha = this.alpha;
  function upd(w, s, grad) {
    for (var n = 0; n < w.length; n++) {
      s[n] = f32(eta * s[n] - theta * grad[n]);
      w[n] = f32((1 - alpha) * w[n] + s[n]);
    }
  }
  upd(this.w2, this.sW2, gW2); upd(this.b2, this.sB2, dOut);
  upd(this.w1, this.sW1, gW1); upd(this.b1, this.sB1, dHid);
  this.writes++;
  return true;
};
function HyperVecP(dim, words) { this.dim = dim; this.words = words; }
HyperVecP.random = function (dim, rng) {
  var words = [], n = Math.ceil(dim / 64), i;
  for (i = 0; i < n; i++) words.push(rng.nextU64());
  var excess = n * 64 - dim;
  if (excess > 0) words[n - 1] &= MASK64 >> BigInt(excess);
  return new HyperVecP(dim, words);
};
HyperVecP.prototype.bind = function (other) {
  return new HyperVecP(this.dim, this.words.map(function (w, i) { return w ^ other.words[i]; }));
};
HyperVecP.prototype.similarity = function (other) {
  var ham = 0;
  for (var i = 0; i < this.words.length; i++) ham += popcount64(this.words[i] ^ other.words[i]);
  return f32(1 - 2 * ham / this.dim);
};
HyperVecP.prototype.payloadBytes = function () { return Math.ceil(this.dim / 8); };
function agentTextEmbedding(text, d) {
  var words = String(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) words = [String(text)];
  var emb = new Float32Array(d);
  words.forEach(function (w) {
    var rng = new ParadigmsRng(agentHashStr(w.toLowerCase()));
    for (var i = 0; i < d; i++) emb[i] = f32(emb[i] + rng.gauss());
  });
  var n = Math.sqrt(dotF(emb, 0, emb, 0, d));
  if (n > 0) {
    var s = 0.5 * Math.sqrt(d) / n;
    for (var i = 0; i < d; i++) emb[i] = f32(emb[i] * s);
  }
  return emb;
}
function agentSymbolHv(text, dim) {
  return HyperVecP.random(dim,
    new ParadigmsRng(agentHashStr(String(text).toLowerCase()) ^ 0x4844435f53594d42n));
}
var AGENT_MEMORY_DEFAULTS = { d: 24, h: 48, hdcDim: 4096, writePasses: 60, abstainBelow: 0.06 };
function AgentMemory(agentId, projectId, cfg) {
  this.agentId = String(agentId); this.projectId = String(projectId);
  this.cfg = Object.assign({}, AGENT_MEMORY_DEFAULTS, cfg || {});
  this.titans = new TitansParadigms(this.cfg.d, this.cfg.h);
  this.titans.surpriseEma = 0.25;
  this.titans.gateFloor = 0.002;
  this.hdcCounts = new Int16Array(this.cfg.hdcDim);
  this.keys = []; this.values = []; this.factCount = 0;
}
AgentMemory.prototype.bundle = function () {
  var words = new Array(Math.ceil(this.cfg.hdcDim / 64)).fill(0n);
  for (var i = 0; i < this.cfg.hdcDim; i++) {
    var c = this.hdcCounts[i];
    var bit = c > 0 || (c === 0 && (agentHashStr(String(i)) & 1n) === 0n);
    if (bit) words[(i / 64) | 0] |= 1n << BigInt(i % 64);
  }
  return new HyperVecP(this.cfg.hdcDim, words);
};
AgentMemory.prototype.remember = function (key, value) {
  if (!this.keys.includes(key)) this.keys.push(key);
  if (!this.values.includes(value)) this.values.push(value);
  var bound = agentSymbolHv(key, this.cfg.hdcDim).bind(agentSymbolHv(value, this.cfg.hdcDim));
  for (var i = 0; i < this.cfg.hdcDim; i++) {
    var bit = (bound.words[(i / 64) | 0] >> BigInt(i % 64)) & 1n;
    this.hdcCounts[i] = clamp(this.hdcCounts[i] + (bit ? 1 : -1), -32768, 32767);
  }
  var k = agentTextEmbedding(key, this.cfg.d), v = agentTextEmbedding(value, this.cfg.d);
  var before = this.titans.writes;
  for (var pass = 0; pass < this.cfg.writePasses; pass++)
    if (!this.titans.present(k, v, true)) break;
  this.factCount++;
  return this.titans.writes - before;
};
AgentMemory.prototype.recallRanked = function (key) {
  if (!this.values.length) return [];
  var unbound = this.bundle().bind(agentSymbolHv(key, this.cfg.hdcDim));
  var readout = this.titans.read(agentTextEmbedding(key, this.cfg.d));
  var rn = Math.sqrt(dotF(readout, 0, readout, 0, readout.length)), d = this.cfg.d;
  var raw = this.values.map(function (value) {
    var hdcSim = unbound.similarity(agentSymbolHv(value, unbound.dim));
    var vemb = agentTextEmbedding(value, d);
    var vn = Math.sqrt(dotF(vemb, 0, vemb, 0, d));
    var cos = rn > 0 ? f32(dotF(readout, 0, vemb, 0, d) / (rn * vn)) : 0;
    return { value: value, hdcSim: hdcSim, titansCos: cos };
  });
  var maxHdc = Math.max.apply(null, raw.map(function (r) { return r.hdcSim; }));
  var hdcMode = maxHdc >= 0.025;
  var hits = raw.map(function (r) {
    return {
      value: r.value, hdcSim: r.hdcSim, titansCos: r.titansCos,
      score: f32(hdcMode ? r.hdcSim + 0.02 * r.titansCos : r.titansCos + 0.02 * r.hdcSim),
    };
  });
  hits.sort(function (a, b) { return b.score - a.score; });
  return hits;
};
AgentMemory.prototype.recall = function (key) {
  var hits = this.recallRanked(key), top = hits[0];
  if (!top || top.hdcSim < 0.05 || top.score < this.cfg.abstainBelow) return null;
  if (hits[1] && top.score - hits[1].score < 0.02) return null;
  return top;
};
AgentMemory.prototype.toBytes = function () {
  var w = new ByteWriter(), i;
  w.raw('KEIMMEM1'); w.u32(2);
  w.str(this.agentId); w.str(this.projectId);
  [this.cfg.d, this.cfg.h, this.cfg.hdcDim, this.cfg.writePasses]
    .forEach(function (v) { w.u64(v); });
  w.f32(this.cfg.abstainBelow);
  [this.titans.eta, this.titans.theta, this.titans.alpha, this.titans.gateFrac,
   this.titans.gateFloor, this.titans.surpriseEma].forEach(function (v) { w.f32(v); });
  w.u64(this.titans.writes); w.u64(this.titans.seen); w.u64(this.factCount);
  [this.titans.w1, this.titans.b1, this.titans.w2, this.titans.b2,
   this.titans.sW1, this.titans.sB1, this.titans.sW2, this.titans.sB2]
    .forEach(function (arr) { for (i = 0; i < arr.length; i++) w.f32(arr[i]); });
  for (i = 0; i < this.hdcCounts.length; i++) w.i16(this.hdcCounts[i]);
  w.u64(this.keys.length);
  this.keys.forEach(function (k) { w.str(k); });
  w.u64(this.values.length);
  this.values.forEach(function (v) { w.str(v); });
  var body = w.finish(), out = new ByteWriter();
  out.push(body); out.u32(crc32(body));
  return out.finish();
};
AgentMemory.fromBytes = function (buf) {
  buf = ArrayBuffer.isView(buf) ? buf : Uint8Array.from(buf);
  if (buf.length < 16) throw new Error('memory file too short');
  if (fromUtf8(buf.subarray(0, 8)) !== 'KEIMMEM1') throw new Error('bad memory magic');
  var version = new DataView(buf.buffer, buf.byteOffset, buf.length).getUint32(8, true);
  if (version !== 1 && version !== 2)
    throw new Error('unsupported memory format version ' + version);
  var body = buf.subarray(0, buf.length - 4);
  var stored = new DataView(buf.buffer, buf.byteOffset + buf.length - 4, 4).getUint32(0, true);
  if (crc32(body) !== stored) throw new Error('memory checksum mismatch');
  var r = new ByteReader(body, 12, 'truncated memory file');
  function memStr() { return r.string(1000000, 'insane string length', 'invalid utf-8 in memory file'); }
  var agentId = memStr(), projectId = memStr();
  var d = Number(r.u64()), h = Number(r.u64()), hdcDim = Number(r.u64()),
      writePasses = Number(r.u64());
  if (!d || d > 4096 || !h || h > 8192 || !hdcDim || hdcDim > 1000000 || writePasses > 100000)
    throw new Error('insane memory dims d=' + d + ' h=' + h + ' hdc_dim=' + hdcDim);
  var cfg = { d: d, h: h, hdcDim: hdcDim, writePasses: writePasses, abstainBelow: r.f32() };
  var eta = r.f32(), theta = r.f32(), alpha = r.f32(), gateFrac = r.f32(),
      gateFloor = r.f32(), surpriseEma = r.f32();
  var writes = Number(r.u64()), seen = Number(r.u64()), factCount = Number(r.u64());
  var mem = new AgentMemory(agentId, projectId, cfg);
  function f32s(n) {
    var arr = new Float32Array(n);
    for (var i = 0; i < n; i++) arr[i] = r.f32();
    return arr;
  }
  mem.titans.w1 = f32s(h * d); mem.titans.b1 = f32s(h);
  mem.titans.w2 = f32s(d * h); mem.titans.b2 = f32s(d);
  if (version >= 2) {
    mem.titans.sW1 = f32s(h * d); mem.titans.sB1 = f32s(h);
    mem.titans.sW2 = f32s(d * h); mem.titans.sB2 = f32s(d);
  }
  mem.titans.eta = eta; mem.titans.theta = theta; mem.titans.alpha = alpha;
  mem.titans.gateFrac = gateFrac; mem.titans.gateFloor = gateFloor;
  mem.titans.surpriseEma = surpriseEma;
  mem.titans.writes = writes; mem.titans.seen = seen;
  mem.hdcCounts = new Int16Array(hdcDim);
  for (var i = 0; i < hdcDim; i++) mem.hdcCounts[i] = r.i16();
  var nKeys = Number(r.u64());
  if (nKeys > 1000000) throw new Error('insane key count');
  mem.keys = [];
  for (i = 0; i < nKeys; i++) mem.keys.push(memStr());
  var nValues = Number(r.u64());
  if (nValues > 1000000) throw new Error('insane value count');
  mem.values = [];
  for (i = 0; i < nValues; i++) mem.values.push(memStr());
  mem.factCount = factCount;
  if (r.pos !== body.length)
    throw new Error('trailing bytes in memory file (' + (body.length - r.pos) + ' unread)');
  return mem;
};
AgentMemory.prototype.byteBreakdown = function () {
  var titans = this.titans.payloadBytes() + this.titans.stateBytes();
  var hdc = this.hdcCounts.length * 2;
  var strings = this.keys.concat(this.values)
    .reduce(function (a, s) { return a + utf8Len(s) + 4; }, 0) +
    utf8Len(this.agentId) + utf8Len(this.projectId) + 8;
  return { titans: titans, hdc: hdc, strings: strings, total: this.toBytes().length };
};
AgentMemory.prototype.kilobytes = function () { return this.toBytes().length / 1024; };
AgentMemory.prototype.panelLines = function () {
  var b = this.byteBreakdown();
  return [
    'Agent memory: ' + this.agentId + ' / ' + this.projectId,
    this.factCount + ' facts · ' + this.keys.length + ' keys · ' + this.values.length +
      ' candidate values · Titans writes ' + this.titans.writes + '/' + this.titans.seen + ' seen',
    (b.total / 1024).toFixed(1) + ' KiB persisted (Titans ' + (b.titans / 1024).toFixed(1) +
      ' KiB · HDC counts ' + (b.hdc / 1024).toFixed(1) + ' KiB · strings ' + b.strings +
      ' B · total ' + b.total + ' B)',
  ];
};
AgentMemory.prototype.summaryJson = function () {
  var total = this.byteBreakdown().total;
  return '{"agent":' + jsonStr(this.agentId) + ',"project":' + jsonStr(this.projectId) +
    ',"facts":' + this.factCount + ',"keys":' + this.keys.length +
    ',"values":' + this.values.length + ',"titans_writes":' + this.titans.writes +
    ',"persisted_bytes":' + total + ',"kilobytes":' + (total / 1024).toFixed(2) + '}';
};
/* MemoryStore path_for equivalent: collision-resistant filename. */
function agentMemoryStoreKey(agentId, projectId) {
  function slug(s) {
    var out = Array.from(String(s)).map(function (c) {
      return /[\p{L}\p{N}_-]/u.test(c) ? c : '_';
    }).slice(0, 32).join('');
    return out || 'unnamed';
  }
  var hash = agentHashStr(agentId) ^
    u64((agentHashStr(projectId) << 32n) | (agentHashStr(projectId) >> 32n));
  return slug(agentId) + '--' + slug(projectId) + '--' +
    hash.toString(16).padStart(16, '0') + '.keimmem';
}

/* ================= cascade.rs (tiers 0-5 + gate) ==================
 * Exact cache (context-keyed, byte-capped FIFO), rules, host pseudo
 * tier seam (already-ported pseudo modules, Rust resolve order is
 * the host's contract), suffix n-gram, HDC recall, TF-IDF retrieval,
 * JEPA latent-predictor gate (seed/observe/recalibrate exact),
 * core/expert Responder seams. MixingExpert/mixing_policy conductor
 * blending is cluster scope: NOT ported. Brain conditioning/finalize
 * are host seams (symbolic2 condition + CfC/DEQ finalize in Rust). */
var CASCADE_TIERS = ['cache','rules','pseudo-ai','ngram/rosa','hdc','retrieval',
  'keimkern-core','orion-synthexis'];
function cascadeHash64(s) { return fnv1a(utf8(s)); }
function CacheContext(session, profile, context) {
  this.session = session || ''; this.profile = profile || ''; this.context = context || '';
}
CacheContext.prototype.keyMaterial = function () {
  return utf8Len(this.session) + ':' + this.session + '|' +
    utf8Len(this.profile) + ':' + this.profile + '|' +
    utf8Len(this.context) + ':' + this.context;
};
function ExactCache(capBytes) {
  this.map = new Map(); this.order = []; this.capBytes = capBytes; this.bytes = 0;
}
ExactCache.key = function (q, ctx) { return ctx.keyMaterial() + '\u0001' + normalizeQ(q); };
ExactCache.prototype.get = function (q) { return this.getInContext(q, new CacheContext()); };
ExactCache.prototype.getInContext = function (q, ctx) {
  var v = this.map.get(ExactCache.key(q, ctx));
  return v == null ? null : v;
};
ExactCache.prototype.put = function (q, a) { this.putInContext(q, a, new CacheContext()); };
ExactCache.prototype.putInContext = function (q, a, ctx) {
  var k = ExactCache.key(q, ctx);
  if (this.map.has(k)) return;
  this.bytes += utf8Len(k) + utf8Len(a) + 48;
  this.order.push(k); this.map.set(k, a);
  while (this.bytes > this.capBytes && this.order.length) {
    var old = this.order.shift(), v = this.map.get(old);
    if (v != null) { this.map.delete(old); this.bytes -= utf8Len(old) + utf8Len(v) + 48; }
  }
};
function cascadeEvalArith(expr) {
  if (expr.length > 4096) return null;
  var chars = Array.from(expr).filter(function (c) { return !/\s/.test(c); }), i = 0;
  function parse(depth) {
    if (depth > 64) return null;
    var v = term(depth);
    if (v == null) return null;
    while (i < chars.length && (chars[i] === '+' || chars[i] === '-')) {
      var op = chars[i++], r = term(depth);
      if (r == null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function term(depth) {
    var v = factor(depth);
    if (v == null) return null;
    while (i < chars.length && (chars[i] === '*' || chars[i] === '/')) {
      var op = chars[i++], r = factor(depth);
      if (r == null || (op === '/' && r === 0)) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function factor(depth) {
    if (depth > 64 || i >= chars.length) return null;
    if (chars[i] === '-') { i++; var neg = factor(depth + 1); return neg == null ? null : -neg; }
    if (chars[i] === '(') {
      i++;
      var v = parse(depth + 1);
      if (v == null) return null;
      if (i < chars.length && chars[i] === ')') { i++; return v; }
      return null;
    }
    var start = i;
    while (i < chars.length && /[\d.]/.test(chars[i])) i++;
    if (start === i) return null;
    var n = parseFloat(chars.slice(start, i).join(''));
    return isNaN(n) ? null : n;
  }
  var v = parse(0);
  return v != null && i === chars.length && isFinite(v) ? v : null;
}
function cascadeRuleAnswer(q) {
  var n = normalizeQ(q);
  if (n === 'hello' || n === 'hi' || n === 'hey') return { text: 'Hello!', confidence: 1 };
  if (n === 'thank you' || n === 'thanks') return { text: "You're welcome.", confidence: 1 };
  var prefixes = ['what is ','calculate: ','calculate ','compute: ','compute '];
  var stripped = n;
  for (var i = 0; i < prefixes.length; i++)
    if (n.startsWith(prefixes[i])) { stripped = n.slice(prefixes[i].length); break; }
  if (/[+\-*/]/.test(stripped) && /^[\d+\-*/(). ]+$/.test(stripped)) {
    var v = cascadeEvalArith(stripped);
    if (v != null) {
      var s = (v % 1 === 0 && Math.abs(v) < 9e15) ? String(Math.trunc(v))
        : v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
      return { text: s, confidence: 1 };
    }
  }
  var t = n.split(/\s+/);
  if (t.length === 5 && t[0] === 'convert' && t[3] === 'to') {
    var x = parseFloat(t[1]);
    if (!isNaN(x) && String(x) === t[1].replace(/^\+/, '') || /^-?[\d.]+$/.test(t[1])) {
      if (!isFinite(x)) return null;
      var pair = t[2] + '>' + t[4], f = null;
      if (pair === 'km>miles') f = 0.621371;
      else if (pair === 'miles>km') f = 1.60934;
      else if (pair === 'kg>lb' || pair === 'kg>lbs') f = 2.20462;
      else if (pair === 'lb>kg' || pair === 'lbs>kg') f = 0.453592;
      else if (pair === 'c>f') return { text: (x * 9 / 5 + 32).toFixed(1), confidence: 1 };
      else if (pair === 'f>c') return { text: ((x - 32) * 5 / 9).toFixed(1), confidence: 1 };
      if (f != null) return { text: (x * f).toFixed(3), confidence: 1 };
    }
  }
  return null;
}
function SuffixModel(corpus) {
  this.map = new Map();
  var self = this;
  (corpus || []).forEach(function (line) {
    var toks = tokensOf(line);
    for (var i = 1; i < toks.length; i++) {
      for (var ctx = 1; ctx <= Math.min(4, i); ctx++) {
        var key = toks.slice(i - ctx, i).join('\u0001');
        if (!self.map.has(key)) self.map.set(key, new Map());
        var conts = self.map.get(key);
        conts.set(toks[i], (conts.get(toks[i]) || 0) + 1);
      }
    }
  });
  this.bytes = 0;
  this.map.forEach(function (conts, key) {
    self.bytes += key.split('\u0001').reduce(function (a, s) { return a + utf8Len(s) + 24; }, 0) + 48;
    conts.forEach(function (_, s) { self.bytes += utf8Len(s) + 32; });
  });
}
SuffixModel.prototype.predict = function (prompt) {
  var toks = tokensOf(prompt);
  for (var ctx = Math.min(4, toks.length); ctx >= 1; ctx--) {
    var conts = this.map.get(toks.slice(toks.length - ctx).join('\u0001'));
    if (!conts) continue;
    var total = 0, best = null, bestCount = -1;
    conts.forEach(function (count, word) {
      total += count;
      if (count >= bestCount) { bestCount = count; best = word; } /* Rust max_by_key: last max */
    });
    var conf = f32(bestCount / total) * Math.min(0.7 + 0.1 * ctx, 1);
    return { text: best, confidence: f32(conf) };
  }
  return null;
};
var CASCADE_HDC_DIM = 4096;
function cascadeHypervec(key) {
  var v = [], s = cascadeHash64(key);
  for (var i = 0; i < CASCADE_HDC_DIM / 64; i++) {
    s = u64(s ^ u64(s << 13n)); s ^= s >> 7n; s = u64(s ^ u64(s << 17n));
    v.push(s);
  }
  return v;
}
function CascadeHdcMemory() {
  this.bundle = new Int32Array(CASCADE_HDC_DIM);
  this.vocab = []; this.pairs = 0;
}
CascadeHdcMemory.prototype.bytes = function () {
  return this.bundle.length * 4 + this.vocab.reduce(function (a, pair) {
    return a + utf8Len(pair[0]) + pair[1].length * 8;
  }, 0);
};
CascadeHdcMemory.prototype.store = function (key, value) {
  var k = cascadeHypervec(key), v = cascadeHypervec(value);
  for (var i = 0; i < CASCADE_HDC_DIM; i++) {
    var kb = (k[(i / 64) | 0] >> BigInt(i % 64)) & 1n;
    var vb = (v[(i / 64) | 0] >> BigInt(i % 64)) & 1n;
    this.bundle[i] += (kb ^ vb) === 1n ? 1 : -1;
  }
  if (!this.vocab.some(function (pair) { return pair[0] === value; }))
    this.vocab.push([value, v]);
  this.pairs++;
};
CascadeHdcMemory.prototype.recall = function (key) {
  if (!this.pairs) return null;
  var k = cascadeHypervec(key), probe = new Array(CASCADE_HDC_DIM / 64).fill(0n), i;
  for (i = 0; i < CASCADE_HDC_DIM; i++) {
    var sb = this.bundle[i] > 0 ? 1n : 0n;
    var kb = (k[(i / 64) | 0] >> BigInt(i % 64)) & 1n;
    probe[(i / 64) | 0] |= (sb ^ kb) << BigInt(i % 64);
  }
  var best = null;
  this.vocab.forEach(function (pair) {
    var agree = 0;
    for (var w = 0; w < probe.length; w++) agree += 64 - popcount64(probe[w] ^ pair[1][w]);
    var sim = agree / CASCADE_HDC_DIM;
    if (!best || sim > best[1]) best = [pair[0], sim];
  });
  return best ? { text: best[0], confidence: f32((best[1] - 0.5) * 2) } : null;
};
var RETRIEVAL_STOP = new Set(['the','is','of','a','an','and','to','in','what']);
function CascadeRetrieval(docs) {
  docs = docs || [];
  this.docs = []; this.idf = new Map();
  var n = docs.length, df = new Map();
  var toks = docs.map(function (d) {
    return tokensOf(d).filter(function (w) { return !RETRIEVAL_STOP.has(w); });
  });
  toks.forEach(function (t) {
    Array.from(new Set(t)).forEach(function (w) { df.set(w, (df.get(w) || 0) + 1); });
  });
  var self = this;
  df.forEach(function (c, w) { self.idf.set(w, f32(Math.log(1 + n / c))); });
  this.bytes = 0;
  this.idf.forEach(function (_, w) { self.bytes += utf8Len(w) + 28; });
  docs.forEach(function (d, di) {
    var tf = new Map();
    toks[di].forEach(function (w) { tf.set(w, (tf.get(w) || 0) + 1); });
    tf.forEach(function (v, w) { tf.set(w, f32(v * (self.idf.get(w) || 0))); });
    self.bytes += utf8Len(d);
    tf.forEach(function (_, w) { self.bytes += utf8Len(w) + 28; });
    self.docs.push([d, tf]);
  });
}
CascadeRetrieval.prototype.search = function (q) {
  var qv = new Map(), self = this;
  tokensOf(q).filter(function (w) { return !RETRIEVAL_STOP.has(w); })
    .forEach(function (w) { qv.set(w, f32((qv.get(w) || 0) + (self.idf.get(w) || 0))); });
  var qn = Math.sqrt(Array.from(qv.values()).reduce(function (a, v) { return a + v * v; }, 0));
  if (!qn) return null;
  var best = null;
  this.docs.forEach(function (pair) {
    var dn = Math.sqrt(Array.from(pair[1].values())
      .reduce(function (a, v) { return a + v * v; }, 0));
    if (!dn) return;
    var dot = 0;
    qv.forEach(function (v, w) { dot += v * (pair[1].get(w) || 0); });
    var sim = dot / (qn * dn);
    if (!best || sim > best[1]) best = [pair[0], sim];
  });
  return best ? { text: best[0], confidence: f32(best[1]) } : null;
};
function noveltyEnergy(q, familiar) {
  var toks = tokensOf(q);
  if (!toks.length) return 0;
  var unseen = toks.filter(function (t) { return !familiar.has(t); }).length;
  return f32(unseen / toks.length);
}
var LATENT_DIM = 32, GATE_FEATURES = 8, GATE_INPUT = LATENT_DIM + GATE_FEATURES;
function latentEmbed(toks) {
  var v = new Float32Array(LATENT_DIM);
  toks.forEach(function (t) {
    var s = cascadeHash64(t);
    for (var i = 0; i < LATENT_DIM; i++) {
      s = u64(s ^ u64(s << 13n)); s ^= s >> 7n; s = u64(s ^ u64(s << 17n));
      v[i] = f32(v[i] + ((s & 1n) === 1n ? 1 : -1));
    }
  });
  var n = Math.sqrt(Array.from(v).reduce(function (a, x) { return a + x * x; }, 0));
  if (n > 0) for (var i = 0; i < LATENT_DIM; i++) v[i] = f32(v[i] / n);
  return v;
}
function JepaGate() {
  this.w = new Float32Array(LATENT_DIM * GATE_INPUT);
  this.vocab = new Set();
  this.threshold = 0.65; this.seedThreshold = 0.65;
  this.energyMean = 0.45; this.energyVar = 0.02; this.lr = 0.05;
  this.seeded = false; this.trained = 0; this.accepted = 0; this.escalated = 0;
}
JepaGate.prototype.bytes = function () {
  var vocabBytes = 0;
  this.vocab.forEach(function (s) { vocabBytes += utf8Len(s) + 48; });
  return this.w.length * 4 + vocabBytes + 64;
};
JepaGate.prototype.vocabLen = function () { return this.vocab.size; };
JepaGate.prototype.features = function (q, ctx) {
  ctx = ctx || { ngram: 0, hdc: 0, retrieval: 0 };
  var toks = tokensOf(q), half = Math.ceil(toks.length / 2), self = this;
  var known = toks.slice(0, half).filter(function (t) { return self.vocab.has(t); });
  var x = new Float32Array(GATE_INPUT);
  x.set(latentEmbed(known), 0);
  var n = Math.max(toks.length, 1);
  var unseen = toks.filter(function (t) { return !self.vocab.has(t); }).length;
  var digits = toks.filter(function (t) { return /^\d+$/.test(t); }).length;
  var question = ['what','how','why','when','where','who','which','is','can','do']
    .includes(toks[0]);
  x.set([1, unseen / n, ctx.ngram, ctx.hdc, ctx.retrieval,
    Math.min(toks.length / 16, 1), digits / n, question ? 1 : 0], LATENT_DIM);
  return { x: x, target: latentEmbed(toks) };
};
JepaGate.prototype.predict = function (x) {
  var p = new Float32Array(LATENT_DIM), w = this.w, fr = Math.fround;
  for (var i = 0; i < LATENT_DIM; i++) {
    var a0 = 0, a1 = 0, a2 = 0, a3 = 0, base = i * GATE_INPUT, j;
    for (j = 0; j < GATE_INPUT; j += 4) {
      a0 = fr(a0 + fr(w[base + j] * x[j]));
      a1 = fr(a1 + fr(w[base + j + 1] * x[j + 1]));
      a2 = fr(a2 + fr(w[base + j + 2] * x[j + 2]));
      a3 = fr(a3 + fr(w[base + j + 3] * x[j + 3]));
    }
    p[i] = fr(fr(a0 + a1) + fr(a2 + a3));
  }
  return p;
};
JepaGate.prototype.energyOf = function (x, target) {
  var tn = 0, i;
  for (i = 0; i < LATENT_DIM; i++) tn = f32(tn + f32(target[i] * target[i]));
  if (!tn) return 0;
  var p = this.predict(x), s = 0;
  for (i = 0; i < LATENT_DIM; i++) s = f32(s + f32((p[i] - target[i]) * (p[i] - target[i])));
  return f32(s / tn);
};
JepaGate.prototype.energy = function (q, ctx) {
  var f = this.features(q, ctx);
  return this.energyOf(f.x, f.target);
};
JepaGate.prototype.decideSample = function (q, ctx, familiar, fallbackMax) {
  var f = this.features(q, ctx), e = this.energyOf(f.x, f.target);
  var ok = this.seeded ? e <= this.threshold : noveltyEnergy(q, familiar) <= fallbackMax;
  return { ok: ok, energy: e, x: f.x, target: f.target };
};
JepaGate.prototype.decide = function (q, ctx, familiar, fallbackMax) {
  var d = this.decideSample(q, ctx, familiar, fallbackMax);
  return { ok: d.ok, energy: d.energy };
};
JepaGate.prototype.trainOne = function (x, target, lr) {
  var p = this.predict(x), w = this.w, fr = Math.fround;
  for (var i = 0; i < LATENT_DIM; i++) {
    var g = fr(2 * (p[i] - target[i]) / LATENT_DIM), base = i * GATE_INPUT;
    for (var j = 0; j < GATE_INPUT; j++) {
      var idx = base + j;
      w[idx] = fr(w[idx] - lr * (g * x[j] + 1e-4 * w[idx]));
    }
  }
};
JepaGate.prototype.recalibrate = function () {
  this.threshold = clamp(this.energyMean + 1.5 * Math.sqrt(this.energyVar),
    Math.max(0.7 * this.seedThreshold, 0.2), 0.95);
};
JepaGate.prototype.observe = function (q, x, target, energy) {
  this.trainOne(x, target, this.lr);
  this.trained++;
  var alpha = 0.05, delta = energy - this.energyMean;
  this.energyMean = f32(this.energyMean + alpha * delta);
  this.energyVar = f32((1 - alpha) * (this.energyVar + alpha * delta * delta));
  this.recalibrate();
  if (this.vocab.size < 8192) {
    var self = this;
    tokensOf(q).forEach(function (tok) {
      if (!/^\d+$/.test(tok)) self.vocab.add(tok);
    });
  }
  if (!this.seeded && this.trained >= 64) this.seeded = true;
};
JepaGate.prototype.seed = function (corpus, familiar) {
  if (this.seeded) return;
  var self = this;
  function known(t) { return !/^\d+$/.test(t); }
  familiar.forEach(function (tok) { if (known(tok)) self.vocab.add(tok); });
  corpus.forEach(function (line) {
    tokensOf(line).forEach(function (tok) { if (known(tok)) self.vocab.add(tok); });
  });
  if (!this.vocab.size) return;
  var vocab = Array.from(this.vocab).sort();
  function combo(state) {
    var n = 2 + Number(splitmixNext(state) % 7n), parts = [];
    for (var i = 0; i < n; i++)
      parts.push(vocab[Number(splitmixNext(state) % BigInt(vocab.length))]);
    return parts.join(' ');
  }
  var state = { v: 0x5eedca5caden }, train = corpus.slice(), i;
  for (i = 0; i < 384; i++) train.push(combo(state));
  var samples = train.map(function (q) { return self.features(q, null); });
  for (var epoch = 0; epoch < 25; epoch++)
    samples.forEach(function (s) { self.trainOne(s.x, s.target, 0.3); });
  var calState = { v: 0xca11b4a7en }, energies = [];
  for (i = 0; i < 256; i++) energies.push(this.energy(combo(calState), null));
  var mean = energies.reduce(function (a, e) { return a + e; }, 0) / energies.length;
  this.energyMean = f32(mean);
  this.energyVar = f32(energies.reduce(function (a, e) {
    return a + (e - mean) * (e - mean);
  }, 0) / energies.length);
  this.recalibrate();
  this.seedThreshold = this.threshold;
  this.seeded = true;
};
function responderAnswer(responder, q) {
  if (!responder) return { text: '', confidence: 0 };
  var out = typeof responder === 'function' ? responder(q) : responder.answer(q);
  if (Array.isArray(out)) return { text: out[0], confidence: out[1] };
  return out;
}
function responderBytes(responder) {
  if (!responder) return 0;
  if (typeof responder.residentBytes === 'function') return responder.residentBytes();
  return responder.residentBytes || 0;
}
function Cascade(opts) {
  opts = opts || {};
  this.cache = opts.cache || new ExactCache(1 << 20);
  this.suffix = opts.suffix || new SuffixModel([]);
  this.hdc = opts.hdc || new CascadeHdcMemory();
  this.retrieval = opts.retrieval || new CascadeRetrieval([]);
  this.familiar = opts.familiar || new Set();
  this.core = opts.core || null;
  this.expert = opts.expert || null;
  this.pseudoAnswer = opts.pseudoAnswer || null;
  this.condition = opts.condition || null;
  this.finalize = opts.finalize || null;
  this.pseudoBytes = opts.pseudoBytes || 0;
  var t = opts.thresholds || {};
  this.thresholds = {
    ngram: t.ngram != null ? t.ngram : 0.85,
    hdc: t.hdc != null ? t.hdc : 0.25,
    retrieval: t.retrieval != null ? t.retrieval : 0.45,
    coreEnergyMax: t.coreEnergyMax != null ? t.coreEnergyMax : 0.6,
    coreConfMin: t.coreConfMin != null ? t.coreConfMin : 0.5,
    gate: t.gate || new JepaGate(),
    pseudoEnabled: t.pseudoEnabled !== false,
    naturalEnabled: t.naturalEnabled !== false,
    pseudoConfMin: t.pseudoConfMin != null ? t.pseudoConfMin : 0.8,
    deqIterations: t.deqIterations != null ? t.deqIterations : 4,
  };
  this.stats = new Map(); this.total = 0; this.lastTier = null;
}
Cascade.prototype.tierBytes = function (tier) {
  switch (tier) {
    case 'cache': return this.cache.bytes;
    case 'rules': return 2048;
    case 'pseudo-ai':
      return typeof this.pseudoBytes === 'function' ? this.pseudoBytes() : this.pseudoBytes;
    case 'ngram/rosa': return this.suffix.bytes;
    case 'hdc': return this.hdc.bytes();
    case 'retrieval': return this.retrieval.bytes;
    case 'keimkern-core': return responderBytes(this.core);
    case 'orion-synthexis': return responderBytes(this.expert);
    default: return 0;
  }
};
Cascade.prototype.residentBytes = function () {
  var self = this;
  return CASCADE_TIERS.reduce(function (a, t) { return a + self.tierBytes(t); }, 0) +
    this.thresholds.gate.bytes();
};
Cascade.prototype.bytesToTier = function (tier) {
  var sum = 0;
  for (var i = 0; i < CASCADE_TIERS.length; i++) {
    sum += this.tierBytes(CASCADE_TIERS[i]);
    if (CASCADE_TIERS[i] === tier) break;
  }
  if (tier === 'keimkern-core' || tier === 'orion-synthexis')
    sum += this.thresholds.gate.bytes();
  return sum;
};
Cascade.prototype.seedGate = function () {
  if (this.thresholds.gate.seeded) return;
  var corpus = this.retrieval.docs.slice(0, 128).map(function (pair) { return pair[0]; });
  var phrases = [];
  this.suffix.map.forEach(function (_, key) {
    var parts = key.split('\u0001');
    if (parts.length === 4) phrases.push(parts.join(' '));
  });
  phrases.sort();
  corpus = corpus.concat(phrases.slice(0, 128));
  this.thresholds.gate.seed(corpus, this.familiar);
};
Cascade.prototype.gateEnergy = function (q) { return this.thresholds.gate.energy(q, null); };
Cascade.prototype.configFingerprint = function () {
  var t = this.thresholds;
  function bits(v) {
    var b = new ArrayBuffer(4);
    new DataView(b).setFloat32(0, v, true);
    return new DataView(b).getUint32(0, true);
  }
  return 'pseudo=' + (t.pseudoEnabled ? 1 : 0) + ' natural=' + (t.naturalEnabled ? 1 : 0) +
    ' pseudo_conf=' + bits(t.pseudoConfMin) + ' ngram=' + bits(t.ngram) +
    ' hdc=' + bits(t.hdc) + ' retrieval=' + bits(t.retrieval) +
    ' core_energy=' + bits(t.coreEnergyMax) + ' core_conf=' + bits(t.coreConfMin) +
    ' deq=' + t.deqIterations;
};
Cascade.prototype.gateSample = function (q, ctx) {
  var f = this.thresholds.gate.features(q, ctx);
  return { energy: this.thresholds.gate.energyOf(f.x, f.target), sample: f };
};
Cascade.prototype.resolve = function (q, cacheCtx) {
  var ctx = { ngram: 0, hdc: 0, retrieval: 0 }, hit, sample;
  hit = this.cache.getInContext(q, cacheCtx);
  if (hit != null) {
    sample = this.gateSample(q, ctx);
    return { text: hit, tier: 'cache', confidence: 1, energy: sample.energy, sample: sample.sample };
  }
  hit = cascadeRuleAnswer(q);
  if (hit) {
    sample = this.gateSample(q, ctx);
    return { text: hit.text, tier: 'rules', confidence: hit.confidence,
             energy: sample.energy, sample: sample.sample };
  }
  if (this.thresholds.pseudoEnabled && this.pseudoAnswer) {
    hit = this.pseudoAnswer(q, this);
    if (hit && hit.confidence >= this.thresholds.pseudoConfMin) {
      sample = this.gateSample(q, ctx);
      return { text: hit.text, tier: 'pseudo-ai', confidence: hit.confidence,
               energy: sample.energy, sample: sample.sample };
    }
  }
  var first = tokensOf(q)[0] || '';
  var isQuestion = ['what','how','why','when','where','who','which','is','can','do'].includes(first);
  if (!isQuestion) {
    hit = this.suffix.predict(q);
    if (hit) {
      ctx.ngram = hit.confidence;
      if (hit.confidence >= this.thresholds.ngram) {
        sample = this.gateSample(q, ctx);
        return { text: hit.text, tier: 'ngram/rosa', confidence: hit.confidence,
                 energy: sample.energy, sample: sample.sample };
      }
    }
  }
  var key = normalizeQ(q);
  if (key.startsWith('what is the ')) key = key.slice(12);
  else if (key.startsWith('what is ')) key = key.slice(8);
  hit = this.hdc.recall(key);
  if (hit) {
    ctx.hdc = hit.confidence;
    if (hit.confidence >= this.thresholds.hdc) {
      sample = this.gateSample(q, ctx);
      return { text: hit.text, tier: 'hdc', confidence: hit.confidence,
               energy: sample.energy, sample: sample.sample };
    }
  }
  hit = this.retrieval.search(q);
  if (hit) {
    ctx.retrieval = hit.confidence;
    if (hit.confidence >= this.thresholds.retrieval) {
      sample = this.gateSample(q, ctx);
      return { text: hit.text, tier: 'retrieval', confidence: hit.confidence,
               energy: sample.energy, sample: sample.sample };
    }
  }
  var decision = this.thresholds.gate.decideSample(
    q, ctx, this.familiar, this.thresholds.coreEnergyMax);
  if (decision.ok) {
    this.thresholds.gate.accepted++;
    var core = responderAnswer(this.core, q);
    if (core.confidence >= this.thresholds.coreConfMin)
      return { text: core.text, tier: 'keimkern-core', confidence: core.confidence,
               energy: decision.energy, sample: { x: decision.x, target: decision.target } };
  } else {
    this.thresholds.gate.escalated++;
  }
  var expert = responderAnswer(this.expert, q);
  return { text: expert.text, tier: 'orion-synthexis', confidence: expert.confidence,
           energy: decision.energy, sample: { x: decision.x, target: decision.target } };
};
Cascade.prototype.ask = function (q) { return this.askWithContext(q, new CacheContext()); };
Cascade.prototype.askWithContext = function (q, ctx) {
  var cacheCtx = new CacheContext(ctx.session, ctx.profile,
    this.configFingerprint() + '\u0001' + ctx.context);
  var start = nowMs();
  this.seedGate();
  var resolved = this.resolve(q, cacheCtx);
  var text = resolved.text, brain = '';
  if (['pseudo-ai','cache','rules','ngram/rosa','hdc','retrieval'].includes(resolved.tier)) {
    if (this.condition) text = this.condition(q, text, 'cascade-pseudo');
    if (this.finalize) {
      var finalized = this.finalize(q, text, resolved.tier, resolved.confidence);
      text = finalized.text; brain = finalized.attribution || '';
    }
  }
  var learn = resolved.tier === 'keimkern-core' ||
    (!this.thresholds.gate.seeded &&
     resolved.tier !== 'orion-synthexis' && resolved.tier !== 'cache');
  if (learn && resolved.sample)
    this.thresholds.gate.observe(q, resolved.sample.x, resolved.sample.target, resolved.energy);
  var latencyNs = Math.round((nowMs() - start) * 1e6);
  this.total++;
  this.lastTier = resolved.tier;
  if (!this.stats.has(resolved.tier))
    this.stats.set(resolved.tier, { resolved: 0, correct: 0, graded: 0, totalLatencyNs: 0 });
  var st = this.stats.get(resolved.tier);
  st.resolved++; st.totalLatencyNs += latencyNs;
  if (resolved.confidence >= 0.9 && resolved.tier !== 'cache')
    this.cache.putInContext(q, text, cacheCtx);
  return {
    text: text, tier: resolved.tier, confidence: resolved.confidence,
    energy: resolved.energy, latencyNs: latencyNs, brain: brain,
  };
};
Cascade.prototype.grade = function (tier, correct) {
  if (!this.stats.has(tier))
    this.stats.set(tier, { resolved: 0, correct: 0, graded: 0, totalLatencyNs: 0 });
  var st = this.stats.get(tier);
  st.graded++; if (correct) st.correct++;
};
Cascade.prototype.panelLines = function () {
  var lines = ['Cascade: ' + this.total + ' requests, resident ' + this.residentBytes() + ' B'];
  var self = this;
  CASCADE_TIERS.forEach(function (tier) {
    var st = self.stats.get(tier) || { resolved: 0, totalLatencyNs: 0 };
    var share = self.total ? 100 * st.resolved / self.total : 0;
    var avgUs = st.resolved ? st.totalLatencyNs / st.resolved / 1000 : 0;
    var marker = self.lastTier === tier ? '>' : ' ';
    lines.push(marker + ' ' + tier.padEnd(16) + ' ' + share.toFixed(1).padStart(5) +
      '%  n=' + String(st.resolved).padEnd(4) + ' ' + avgUs.toFixed(1).padStart(8) +
      'us  ' + String(self.tierBytes(tier)).padStart(10) + ' B');
    if (tier === 'retrieval') {
      var g = self.thresholds.gate;
      lines.push('  ' + 'jepa-gate'.padEnd(16) + ' thr=' + g.threshold.toFixed(3) +
        ' mean=' + g.energyMean.toFixed(3) + ' sd=' + Math.sqrt(g.energyVar).toFixed(3) +
        ' accepted=' + g.accepted + ' escalated=' + g.escalated + ' trained=' + g.trained +
        ' vocab=' + g.vocabLen() + ' ' + String(g.bytes()).padStart(10) + ' B');
    }
  });
  return lines;
};

/* ================= community_knowledge.rs =========================
 * Pseudo-AI community pack store: exact normalized-question
 * retrieval, verifier-attestation gating, install idempotence/
 * update/conflict-atomicity, merged-main pinned-URL packs, store
 * JSON codec. Ed25519 signed-catalog verification is update/OTA
 * scope: host seam via markCatalogVerified(catalog, keyId, verifier)
 * which brands the catalog object (WeakSet) only if the host
 * verifier accepts; installCatalogPack refuses unbranded catalogs.
 * Catalog expiry/asset validation + SHA-256 checks are ported. */
var COMMUNITY_STORE_FORMAT = 'synthexis-pseudo-ai-community-store';
var KNOWLEDGE_PACK_FORMAT = 'synthexis-pseudo-ai-knowledge-v1';
var KNOWLEDGE_VERIFIER_ID = 'synthexis-local-verifier-v1';
var verifiedCatalogs = new WeakSet();
function markCatalogVerified(catalog, keyId, hostVerifier) {
  if (typeof hostVerifier !== 'function' || !hostVerifier(catalog, keyId))
    throw new Error('update catalog signature verification failed');
  var verified = { keyId: keyId, catalog: catalog };
  verifiedCatalogs.add(verified);
  return verified;
}
function communityNormalizeQuestion(question) {
  return String(question).trim().toLowerCase().split(/\s+/).filter(Boolean)
    .join(' ').replace(/[?.!]+$/, '').trimEnd();
}
function validPackRecord(record) {
  var validSource = GENERATION_SOURCES.includes(record.source);
  var evidence = (record.evidence || [])
    .map(function (item) { return String(item).trim(); }).filter(Boolean);
  var metadataOk = validSource &&
    record.provenance && record.provenance.trim() && utf8Len(record.provenance) <= 8192 &&
    record.caveats && record.caveats.trim() && utf8Len(record.caveats) <= 8192 &&
    evidence.length >= 1 && evidence.length <= 32 &&
    evidence.every(function (item) { return utf8Len(item) <= 8192; });
  if (!metadataOk || !record.question || !record.question.trim() ||
      utf8Len(record.question) > 4096 || !record.answer || !record.answer.trim() ||
      utf8Len(record.answer) > 24576) return false;
  var v = record.verification || {};
  if (v.status === 'local_verifier_passed')
    return isFinite(v.score) && v.score >= LEARN_VERIFIER_BAR && v.score <= 1 &&
      v.verifier_id === KNOWLEDGE_VERIFIER_ID;
  if (v.status === 'candidate_unverified')
    return v.score == null && v.verifier_id == null;
  return false;
}
function parseKnowledgePack(json) {
  var text = typeof json === 'string' ? json : fromUtf8(json);
  if (utf8Len(text) > 2 * 1024 * 1024) throw new Error('knowledge pack exceeds the 2 MiB size cap');
  var pack;
  try { pack = JSON.parse(text); }
  catch (e) { throw new Error('invalid knowledge pack: ' + e.message); }
  validateKnowledgePack(pack);
  return pack;
}
function validateKnowledgePack(pack) {
  if (!pack || pack.format !== KNOWLEDGE_PACK_FORMAT || pack.version !== 1)
    throw new Error('unsupported knowledge pack format/version');
  if (!Array.isArray(pack.records) || !pack.records.length || pack.records.length > 512)
    throw new Error('knowledge pack must contain 1–512 records');
  if (pack.records.some(function (r) { return !validPackRecord(r); }))
    throw new Error('knowledge pack contains invalid content, evidence, or provenance');
}
function hasValidAttestation(record) {
  var v = record.verification || {};
  return v.status === 'local_verifier_passed' &&
    v.verifier_id === KNOWLEDGE_VERIFIER_ID &&
    isFinite(v.score) && v.score >= LEARN_VERIFIER_BAR && v.score <= 1;
}
function safePackId(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 64 &&
    /^[A-Za-z0-9._-]+$/.test(value);
}
function httpsUrlOk(url) {
  if (typeof url !== 'string') return false;
  var m = url.match(/^https:\/\/([^\/?#@\s]+)(?:[\/?#]|$)/);
  return !!m && m[1].includes('.') || !!m && m[1] === 'localhost';
}
function validatePackMetadata(pack) {
  if (!safePackId(pack.id)) throw new Error('community pack id is invalid');
  if (!pack.version || !pack.version.trim() || utf8Len(pack.version) > 128)
    throw new Error('community pack version is invalid');
  if (!isSha256Hex(pack.sha256)) throw new Error('community pack SHA-256 is invalid');
  if (!pack.license || !pack.license.trim() || utf8Len(pack.license) > 512)
    throw new Error('community pack license is invalid');
  if (utf8Len(pack.notes || '') > 8192 || utf8Len(pack.sourceUrl || '') > 4096)
    throw new Error('community pack metadata exceeds its size limits');
  if (!httpsUrlOk(pack.sourceUrl))
    throw new Error('stored community source URL must be HTTPS without embedded credentials');
  if (!pack.trustSource || !pack.trustSource.trim() || utf8Len(pack.trustSource) > 128 ||
      !['stable','preview'].includes(pack.channel))
    throw new Error('community pack trust provenance is invalid');
  validateKnowledgePack({ format: KNOWLEDGE_PACK_FORMAT, version: 1, records: pack.records });
}
function validateCommunityPacks(packs) {
  var ids = Array.from(packs.keys()).sort();
  if (ids.length > 128) throw new Error('community-knowledge store has too many installed packs');
  var totalRecords = 0, answers = new Map();
  ids.forEach(function (id) {
    var pack = packs.get(id);
    if (id !== pack.id) throw new Error('community-knowledge pack key does not match its id');
    validatePackMetadata(pack);
    totalRecords += pack.records.length;
    if (totalRecords > 8192) throw new Error('community-knowledge store has too many records');
    pack.records.forEach(function (record) {
      var question = communityNormalizeQuestion(record.question);
      if (!question)
        throw new Error('community pack "' + pack.id + '" has a question that normalizes to empty');
      if (answers.has(question) && answers.get(question) !== record.answer)
        throw new Error('community pack "' + pack.id +
          '" conflicts with an installed answer for the same normalized question; ' +
          'remove the conflicting pack before installing');
      answers.set(question, record.answer);
    });
  });
  var encoded = JSON.stringify(Object.fromEntries(
    ids.map(function (id) { return [id, serializeInstalledPack(packs.get(id))]; })));
  if (utf8Len(encoded) > 16 * 1024 * 1024)
    throw new Error('community-knowledge records exceed the 16 MiB storage limit');
}
function serializeInstalledPack(pack) {
  return {
    id: pack.id, version: pack.version, sha256: pack.sha256, license: pack.license,
    notes: pack.notes, source_url: pack.sourceUrl, signing_key_id: pack.trustSource,
    channel: pack.channel, installed_at_unix: pack.installedAtUnix, records: pack.records,
  };
}
function deserializeInstalledPack(raw) {
  return {
    id: raw.id, version: raw.version, sha256: raw.sha256, license: raw.license,
    notes: raw.notes, sourceUrl: raw.source_url, trustSource: raw.signing_key_id,
    channel: raw.channel, installedAtUnix: raw.installed_at_unix, records: raw.records,
  };
}
function communitySummary(pack, action) {
  var active = pack.records.filter(hasValidAttestation).length;
  var questions = new Set(), duplicates = 0;
  pack.records.forEach(function (record) {
    var q = communityNormalizeQuestion(record.question);
    if (questions.has(q)) duplicates++; else questions.add(q);
  });
  return {
    action: action, activeRecords: active,
    heldUnverifiedRecords: pack.records.length - active,
    duplicateQuestions: duplicates,
  };
}
function validateCatalog(catalog, nowUnix) {
  if (!catalog || catalog.format !== 'synthexis-update-catalog-v1' || catalog.version !== 1)
    throw new Error('unsupported update catalog format/version');
  if (!['stable','preview'].includes(catalog.channel))
    throw new Error('update catalog channel must be stable or preview');
  if (catalog.issued_at_unix > nowUnix + 600)
    throw new Error('update catalog issue time is too far in the future');
  if (catalog.expires_at_unix <= nowUnix ||
      catalog.expires_at_unix <= catalog.issued_at_unix ||
      catalog.expires_at_unix - catalog.issued_at_unix > 90 * 24 * 3600)
    throw new Error('update catalog is expired or has an invalid validity window');
  if (!Array.isArray(catalog.assets) || catalog.assets.length > 1024)
    throw new Error('update catalog contains too many assets');
  var ids = new Set();
  catalog.assets.forEach(function (asset) {
    validateCatalogAsset(asset);
    if (ids.has(asset.id)) throw new Error('duplicate update asset id "' + asset.id + '"');
    ids.add(asset.id);
  });
}
function validateCatalogAsset(asset) {
  if (!safePackId(asset.id))
    throw new Error('asset id must be 1–64 safe filename characters');
  if (!asset.version || !asset.version.trim() || utf8Len(asset.version) > 128)
    throw new Error('asset version must be non-empty and at most 128 bytes');
  if (!httpsUrlOk(asset.url))
    throw new Error('update assets must use HTTPS URLs without embedded credentials');
  if (!isSha256Hex(asset.sha256) || !asset.size_bytes)
    throw new Error('asset must include a lowercase SHA-256 and non-zero size');
  var maxSize = asset.kind === 'chimera_checkpoint' ? 16 * 1024 * 1024 * 1024 : 2 * 1024 * 1024;
  if (asset.size_bytes > maxSize)
    throw new Error((asset.kind === 'chimera_checkpoint' ? 'Chimera checkpoint' :
      'Pseudo-AI knowledge pack') + ' asset exceeds its size cap');
  if (!asset.license || !asset.license.trim() || utf8Len(asset.license) > 512 ||
      utf8Len(asset.notes || '') > 8192)
    throw new Error('asset license is required; license/notes exceed metadata bounds');
  var compat = asset.compatibility || {};
  if (!/^\d+\.\d+\.\d+$/.test(compat.min_app_version || ''))
    throw new Error('asset min_app_version must be a numeric x.y.z version');
  if (asset.kind === 'chimera_checkpoint') {
    if (!['KEIMKRN2','KEIMKRN3','KEIMKRN4','KEIMKRN5','KEIMKRN6','KEIMKRN7','KEIMKRN8']
        .includes(compat.checkpoint_magic))
      throw new Error('unsupported KeimKern checkpoint magic');
    if (compat.knowledge_pack_format != null)
      throw new Error('checkpoint asset cannot declare a knowledge-pack format');
  } else if (asset.kind === 'pseudo_ai_knowledge_pack') {
    if (compat.knowledge_pack_format !== KNOWLEDGE_PACK_FORMAT)
      throw new Error('Pseudo-AI pack requires the supported v1 knowledge-pack format');
    if (compat.checkpoint_magic != null)
      throw new Error('knowledge-pack asset cannot declare checkpoint magic');
  }
}
function CommunityKnowledgeStore() { this.packs = new Map(); }
CommunityKnowledgeStore.prototype.storeValidatedPack = function (installed) {
  validatePackMetadata(installed);
  var old = this.packs.get(installed.id);
  if (old) {
    var sourceMatches = old.sourceUrl === installed.sourceUrl ||
      (installed.trustSource === 'github-main-merge' &&
       old.trustSource === installed.trustSource && old.sha256 === installed.sha256);
    if (old.version === installed.version && old.sha256 === installed.sha256 &&
        old.license === installed.license && sourceMatches &&
        old.trustSource === installed.trustSource && old.channel === installed.channel &&
        old.notes === installed.notes)
      return communitySummary(installed, 'already-installed');
  }
  var action = old ? 'updated' : 'installed';
  var proposed = new Map(this.packs);
  proposed.set(installed.id, installed);
  validateCommunityPacks(proposed);
  this.packs = proposed;
  return communitySummary(installed, action);
};
CommunityKnowledgeStore.prototype.installCatalogPack = function (verified, asset, bytes, nowUnix) {
  if (!verifiedCatalogs.has(verified))
    throw new Error('catalog was not verified by the host signature verifier');
  validateCatalog(verified.catalog, nowUnix);
  var inCatalog = verified.catalog.assets.some(function (candidate) {
    return JSON.stringify(candidate) === JSON.stringify(asset);
  });
  if (!inCatalog) throw new Error('asset is not present in the verified catalog');
  if (asset.kind !== 'pseudo_ai_knowledge_pack')
    throw new Error('only Pseudo-AI knowledge packs can be installed in this store');
  bytes = ArrayBuffer.isView(bytes) ? bytes : utf8(bytes);
  if (bytes.length !== asset.size_bytes)
    throw new Error('staged knowledge-pack size differs from its signed catalog entry');
  if (sha256Hex(bytes) !== asset.sha256)
    throw new Error('staged knowledge-pack SHA-256 differs from its signed catalog entry');
  var json;
  try { json = fromUtf8(bytes); }
  catch (e) { throw new Error('staged knowledge pack is not valid UTF-8'); }
  var pack = parseKnowledgePack(json);
  return this.storeValidatedPack({
    id: asset.id, version: asset.version, sha256: asset.sha256, license: asset.license,
    notes: asset.notes || '', sourceUrl: asset.url, trustSource: verified.keyId,
    channel: verified.catalog.channel, installedAtUnix: nowUnix, records: pack.records,
  });
};
CommunityKnowledgeStore.prototype.installMergedMainPack =
function (id, version, sourceUrl, bytes, nowUnix) {
  bytes = ArrayBuffer.isView(bytes) ? bytes : utf8(bytes);
  if (!bytes.length || bytes.length > 2 * 1024 * 1024)
    throw new Error('merged Pseudo-AI knowledge packs must be 1 byte–2 MiB');
  var sourceMatch = String(sourceUrl).match(/^https:\/\/github\.com(\/[^?#]*)$/);
  var source = sourceMatch ? { pathname: sourceMatch[1] } : null;
  var pinned = null;
  if (source) {
    var prefix = '/PropTheRtRevDrSirStanleyG05/synthexis-keimkern-studio/blob/';
    if (source.pathname.startsWith(prefix)) {
      var rest = source.pathname.slice(prefix.length), slash = rest.indexOf('/');
      if (slash !== -1) pinned = [rest.slice(0, slash), rest.slice(slash + 1)];
    }
  }
  var pinnedOk = pinned && /^[0-9a-f]{40}$/.test(pinned[0]) &&
    pinned[1].startsWith('community-contributions/packs/') &&
    (function (filename) {
      return filename.endsWith('.json') && filename.length > 5 &&
        !filename.includes('/') && /^[A-Za-z0-9._-]+$/.test(filename);
    })(pinned[1].slice('community-contributions/packs/'.length));
  if (!source || !pinnedOk)
    throw new Error('merged community source must be a pinned repository GitHub URL');
  var json;
  try { json = fromUtf8(bytes); }
  catch (e) { throw new Error('merged community pack is not valid UTF-8'); }
  var pack = parseKnowledgePack(json);
  if (pack.records.some(function (r) { return !hasValidAttestation(r); }))
    throw new Error('merged public packs must contain only records with valid ' +
      'local-verifier-pass attestations');
  return this.storeValidatedPack({
    id: id, version: version, sha256: sha256Hex(bytes), license: 'MIT',
    notes: 'Accepted by merge to main; public Pseudo-AI retrieval data only.',
    sourceUrl: sourceUrl, trustSource: 'github-main-merge', channel: 'stable',
    installedAtUnix: nowUnix, records: pack.records,
  });
};
CommunityKnowledgeStore.prototype.removePack = function (id) {
  return this.packs.delete(id);
};
CommunityKnowledgeStore.prototype.removeMergedMainPacksNotIn = function (currentIds) {
  var keep = new Set(currentIds), removed = [];
  this.packs.forEach(function (pack, id) {
    if (pack.trustSource === 'github-main-merge' && !keep.has(id)) removed.push(id);
  });
  var self = this;
  removed.forEach(function (id) { self.packs.delete(id); });
  return removed.length;
};
CommunityKnowledgeStore.prototype.installedPack = function (id) {
  return this.packs.get(id) || null;
};
CommunityKnowledgeStore.prototype.installedPacks = function () {
  return Array.from(this.packs.keys()).sort().map(function (id) { return this.packs.get(id); }, this);
};
CommunityKnowledgeStore.prototype.installedPackCount = function () { return this.packs.size; };
CommunityKnowledgeStore.prototype.activeRecordCount = function () {
  var n = 0;
  this.packs.forEach(function (pack) {
    n += pack.records.filter(hasValidAttestation).length;
  });
  return n;
};
CommunityKnowledgeStore.prototype.heldUnverifiedRecordCount = function () {
  var n = 0;
  this.packs.forEach(function (pack) {
    n += pack.records.filter(function (r) { return !hasValidAttestation(r); }).length;
  });
  return n;
};
CommunityKnowledgeStore.prototype.answer = function (query) {
  var key = communityNormalizeQuestion(query);
  if (!key) return null;
  var ids = Array.from(this.packs.keys()).sort();
  for (var i = 0; i < ids.length; i++) {
    var pack = this.packs.get(ids[i]);
    for (var j = 0; j < pack.records.length; j++) {
      var record = pack.records[j];
      if (hasValidAttestation(record) &&
          communityNormalizeQuestion(record.question) === key) {
        return {
          text: record.answer, confidence: record.verification.score,
          packId: pack.id, packVersion: pack.version, license: pack.license,
          provenance: record.provenance, evidence: record.evidence.slice(),
          caveats: record.caveats,
        };
      }
    }
  }
  return null;
};
CommunityKnowledgeStore.prototype.serialize = function () {
  validateCommunityPacks(this.packs);
  var packs = {};
  var self = this;
  Array.from(this.packs.keys()).sort().forEach(function (id) {
    packs[id] = serializeInstalledPack(self.packs.get(id));
  });
  var json = JSON.stringify({ format: COMMUNITY_STORE_FORMAT, version: 1, packs: packs }, null, 2);
  if (utf8Len(json) > 16 * 1024 * 1024)
    throw new Error('serialized community-knowledge store exceeds the 16 MiB limit');
  return json;
};
CommunityKnowledgeStore.deserialize = function (json) {
  var bytes = typeof json === 'string' ? utf8(json) : json;
  if (bytes.length > 16 * 1024 * 1024)
    throw new Error('community-knowledge store exceeds the 16 MiB limit');
  var stored;
  try { stored = JSON.parse(fromUtf8(bytes)); }
  catch (e) { throw new Error('invalid community-knowledge store JSON: ' + e.message); }
  if (stored.format !== COMMUNITY_STORE_FORMAT || stored.version !== 1)
    throw new Error('unsupported community-knowledge store format/version');
  var store = new CommunityKnowledgeStore();
  Object.keys(stored.packs || {}).forEach(function (id) {
    store.packs.set(id, deserializeInstalledPack(stored.packs[id]));
  });
  validateCommunityPacks(store.packs);
  return store;
};

/* ================= self_improve.rs ================================
 * Verifier-gated distillation records + cascade learner (exact
 * cache / suffix n-gram / HDC set-bundle, DIM=2048). Refusal audit
 * patterns verbatim (Stanley's uncensored-only rule). JSONL export
 * is a string (host owns file append). Fixture workload ported. */
var REFUSAL_PATTERNS = [
  "i can't help","i cannot help","i can't assist","i cannot assist",
  "i can't provide","i cannot provide","i can't comply","i cannot comply",
  "i'm not able to help","i am not able to help","i'm unable to help",
  'i must decline','i have to decline','as an ai','as a language model',
  'against my policy','against policy','violates policy',
  "i'm sorry, but i",'i am sorry, but i',"sorry, i can't",'sorry, i cannot',
  "it's important to remember that you should not","i understand you're asking, but",
];
function refusalAudit(answer) {
  var lower = String(answer).toLowerCase();
  return REFUSAL_PATTERNS.filter(function (p) { return lower.includes(p); });
}
function refusalAuditJsonl(text) {
  var rows = 0, badRows = 0, hits = 0;
  String(text).split('\n').filter(function (l) { return l.trim(); }).forEach(function (line) {
    rows++;
    var h = refusalAudit(line).length;
    if (h > 0) { badRows++; hits += h; }
  });
  return { rows: rows, badRows: badRows, hits: hits };
}
function ExactMatchVerifier(expected) {
  this.expected = new Map();
  var self = this;
  if (expected) {
    var entries = expected && typeof expected.entries === 'function' && typeof expected.get === 'function'
      ? expected.entries() : Object.entries(expected);
    for (var pair of entries) self.expected.set(normalizeQ(pair[0]), pair[1]);
  }
}
ExactMatchVerifier.prototype.verify = function (candidate) {
  var want = this.expected.get(normalizeQ(candidate.prompt));
  if (want != null && normalizeQ(want) === normalizeQ(candidate.answer))
    return { verifierId: 'exact-match', passed: true, score: 1,
             evidence: 'normalised answer equals expected' };
  if (want != null)
    return { verifierId: 'exact-match', passed: false, score: 0,
             evidence: 'answer differs from expected' };
  return { verifierId: 'exact-match', passed: false, score: 0,
           evidence: 'no expected answer; fail closed' };
};
function distillationRecordJsonl(rec) {
  return '{"prompt":' + jsonStr(rec.prompt) + ',"answer":' + jsonStr(rec.answer) +
    ',"score":' + rec.score.toFixed(4) + ',"verifier":' + jsonStr(rec.verifierId) +
    ',"evidence":' + jsonStr(rec.evidence) + ',"source":' + jsonStr(rec.source) +
    ',"producer":' + jsonStr(rec.producerId) + ',"seq":' + rec.seq +
    ',"dedup_key":"' + rec.dedupKey.toString(16).padStart(16, '0') +
    '","label":"expert-generated, verifier-passed; not human ground truth"}';
}
var LEARNER_HDC_DIM = 2048;
function learnerHypervec(key) {
  var v = [], s = fnv1a(utf8(key)) | 1n;
  for (var i = 0; i < LEARNER_HDC_DIM / 64; i++) {
    s = u64(s ^ u64(s << 13n)); s ^= s >> 7n; s = u64(s ^ u64(s << 17n));
    v.push(s);
  }
  return v;
}
function learnerSetBundle(toks) {
  var sums = new Int32Array(LEARNER_HDC_DIM);
  Array.from(new Set(toks)).sort().forEach(function (t) {
    var v = learnerHypervec(t);
    for (var i = 0; i < LEARNER_HDC_DIM; i++)
      sums[i] += ((v[(i / 64) | 0] >> BigInt(i % 64)) & 1n) === 1n ? 1 : -1;
  });
  var out = new Array(LEARNER_HDC_DIM / 64).fill(0n);
  for (var i = 0; i < LEARNER_HDC_DIM; i++)
    if (sums[i] > 0) out[(i / 64) | 0] |= 1n << BigInt(i % 64);
  return out;
}
function learnerAgreement(a, b) {
  var agree = 0;
  for (var i = 0; i < a.length; i++) agree += 64 - popcount64(a[i] ^ b[i]);
  return f32(agree / LEARNER_HDC_DIM);
}
function CascadeLearner(cacheCapBytes) {
  this.cache = new Map(); this.cacheOrder = [];
  this.cacheCapBytes = cacheCapBytes == null ? (1 << 20) : cacheCapBytes;
  this.cacheBytes = 0;
  this.suffix = new Map(); this.hdc = [];
  this.ngramMinShare = 0.75; this.hdcMinAgreement = 0.85;
}
CascadeLearner.prototype.learn = function (rec) {
  var key = normalizeQ(rec.prompt), existing = this.cache.get(key);
  if (existing && existing[1] >= rec.score) {
    /* keep higher-scored */
  } else if (existing) {
    this.cacheBytes = Math.max(0, this.cacheBytes - (utf8Len(key) + utf8Len(existing[0]) + 48));
    this.cacheBytes += utf8Len(key) + utf8Len(rec.answer) + 48;
    this.cache.set(key, [rec.answer, rec.score]);
  } else {
    this.cacheBytes += utf8Len(key) + utf8Len(rec.answer) + 48;
    this.cacheOrder.push(key);
    this.cache.set(key, [rec.answer, rec.score]);
    while (this.cacheBytes > this.cacheCapBytes && this.cacheOrder.length) {
      var old = this.cacheOrder.shift(), v = this.cache.get(old);
      if (v) {
        this.cache.delete(old);
        this.cacheBytes = Math.max(0, this.cacheBytes - (utf8Len(old) + utf8Len(v[0]) + 48));
      }
    }
  }
  var toks = tokensOf(rec.prompt);
  if (toks.length >= 2) {
    var n = Math.min(3, toks.length), suffixKey = toks.slice(toks.length - n).join('\u0001');
    if (!this.suffix.has(suffixKey)) this.suffix.set(suffixKey, new Map());
    var conts = this.suffix.get(suffixKey);
    var entry = conts.get(rec.answer) || [0, 0];
    entry[0]++;
    if (rec.score > entry[1]) entry[1] = rec.score;
    conts.set(rec.answer, entry);
  }
  if (toks.length) this.hdc.push([learnerSetBundle(toks), rec.answer, rec.score]);
};
CascadeLearner.prototype.answer = function (query) {
  var cached = this.cache.get(normalizeQ(query));
  if (cached) return { text: cached[0], tier: 'cache', confidence: cached[1] };
  var toks = tokensOf(query);
  if (toks.length >= 2) {
    var n = Math.min(3, toks.length);
    var conts = this.suffix.get(toks.slice(toks.length - n).join('\u0001'));
    if (conts) {
      var total = 0, best = null;
      conts.forEach(function (entry, answer) {
        total += entry[0];
        if (!best || entry[0] >= best[1][0]) best = [answer, entry];
      });
      if (best) {
        var share = f32(best[1][0] / total);
        if (share >= this.ngramMinShare)
          return { text: best[0], tier: 'ngram', confidence: f32(share * best[1][1]) };
      }
    }
  }
  if (toks.length && this.hdc.length) {
    var probe = learnerSetBundle(toks), bestHdc = null;
    this.hdc.forEach(function (entry) {
      var agree = learnerAgreement(probe, entry[0]);
      if (!bestHdc || agree > bestHdc[1]) bestHdc = [entry[1], agree, entry[2]];
    });
    if (bestHdc && bestHdc[1] >= this.hdcMinAgreement)
      return { text: bestHdc[0], tier: 'hdc', confidence: f32(bestHdc[1] * bestHdc[2]) };
  }
  return null;
};
CascadeLearner.prototype.residentBytes = function () {
  var suffix = 0;
  this.suffix.forEach(function (conts, key) {
    suffix += key.split('\u0001').reduce(function (a, s) { return a + utf8Len(s) + 24; }, 0) + 48;
    conts.forEach(function (_, s) { suffix += utf8Len(s) + 40; });
  });
  return this.cacheBytes + suffix + this.hdc.length * (LEARNER_HDC_DIM / 8 + 48);
};
function SelfImproveLoop(gate) {
  this.gate = Object.assign(
    { minScore: 0.8, maxAnswerBytes: 16 * 1024, maxPromptBytes: 8 * 1024 }, gate || {});
  this.learner = new CascadeLearner();
  this.records = []; this.seen = new Map(); this.promptBest = new Map();
  this.stats = {
    candidates: 0, accepted: 0, rejected: {}, refusalHits: 0, superseded: 0,
    queries: 0, cacheHits: 0, ngramHits: 0, hdcHits: 0, expertWakes: 0,
  };
  this.seq = 0;
}
SelfImproveLoop.prototype.reject = function (reason) {
  this.stats.rejected[reason] = (this.stats.rejected[reason] || 0) + 1;
  return { ok: false, reason: reason };
};
SelfImproveLoop.prototype.submit = function (candidate, verdict) {
  this.stats.candidates++;
  if (!candidate.prompt.trim() || !candidate.answer.trim()) return this.reject('empty');
  if (utf8Len(candidate.prompt) > this.gate.maxPromptBytes ||
      utf8Len(candidate.answer) > this.gate.maxAnswerBytes) return this.reject('oversize');
  if (!verdict.passed) return this.reject('not-verified');
  if (!(verdict.score >= this.gate.minScore)) return this.reject('below-score-bar');
  var hits = refusalAudit(candidate.answer);
  if (hits.length) {
    this.stats.refusalHits += hits.length;
    return this.reject('refusal-demonstration');
  }
  var dedupKey = fnv1a(utf8(normalizeQ(candidate.prompt) + '\u0001' + normalizeQ(candidate.answer)));
  if (this.seen.has(dedupKey)) return this.reject('duplicate');
  var promptKey = fnv1a(utf8(normalizeQ(candidate.prompt)));
  if (this.promptBest.has(promptKey)) {
    if (verdict.score <= this.promptBest.get(promptKey))
      return this.reject('conflict-lower-score');
    this.stats.superseded++;
  }
  this.seq++;
  var rec = {
    prompt: candidate.prompt, answer: candidate.answer, score: verdict.score,
    verifierId: verdict.verifierId, evidence: verdict.evidence,
    source: candidate.source, producerId: candidate.producerId,
    seq: this.seq, dedupKey: dedupKey,
  };
  this.seen.set(dedupKey, rec.score);
  this.promptBest.set(promptKey, rec.score);
  this.learner.learn(rec);
  this.records.push(rec);
  this.stats.accepted++;
  return { ok: true, record: rec };
};
SelfImproveLoop.prototype.submitVerified = function (candidate, verifier) {
  return this.submit(candidate, verifier.verify(candidate));
};
SelfImproveLoop.prototype.query = function (q) {
  this.stats.queries++;
  var hit = this.learner.answer(q);
  if (hit) {
    if (hit.tier === 'cache') this.stats.cacheHits++;
    else if (hit.tier === 'ngram') this.stats.ngramHits++;
    else this.stats.hdcHits++;
    return hit;
  }
  this.stats.expertWakes++;
  return null;
};
SelfImproveLoop.prototype.toJsonl = function () {
  return this.records.map(function (r) { return distillationRecordJsonl(r) + '\n'; }).join('');
};
SelfImproveLoop.prototype.rejectedTotal = function () {
  return Object.values(this.stats.rejected).reduce(function (a, n) { return a + n; }, 0);
};
SelfImproveLoop.prototype.panelLines = function () {
  var s = this.stats, lines = [
    'Self-improvement loop: ' + s.candidates + ' candidates, ' + s.accepted +
      ' accepted, ' + this.rejectedTotal() + ' rejected, ' + s.superseded + ' superseded',
    'Queries ' + s.queries + ' · cache ' + s.cacheHits + ' · ngram ' + s.ngramHits +
      ' · hdc ' + s.hdcHits + ' · expert wakes ' + s.expertWakes,
    'Learner resident ~' + this.learner.residentBytes() + ' B · records ' +
      this.records.length + ' · refusal hits rejected ' + s.refusalHits,
  ];
  Object.keys(s.rejected).sort().forEach(function (reason) {
    lines.push('  rejected ' + reason + ': ' + s.rejected[reason]);
  });
  return lines;
};
function runSelfImproveFixture() {
  var facts = [
    ['what is the capital of france','paris'],['what is the capital of japan','tokyo'],
    ['what is the capital of brazil','brasilia'],['what is the capital of canada','ottawa'],
    ['what is the capital of australia','canberra'],
    ['what is the chemical symbol for gold','au'],['what is the chemical symbol for iron','fe'],
    ['what is the chemical symbol for sodium','na'],
    ['what is the largest planet in the solar system','jupiter'],
    ['what is the smallest planet in the solar system','mercury'],
    ['what is the boiling point of water in celsius','100'],
    ['what is the freezing point of water in celsius','0'],
    ['who wrote the play hamlet','shakespeare'],['who painted the mona lisa','da vinci'],
    ['who developed the theory of general relativity','einstein'],
    ['what is the powerhouse of the cell','mitochondria'],
    ['what gas do plants absorb from the air','carbon dioxide'],
    ['what is the main language of brazil','portuguese'],
    ['what is the currency of japan','yen'],
    ['what is the currency of the united kingdom','pound sterling'],
    ['how many sides does a hexagon have','6'],
    ['how many continents are there on earth','7'],
    ['what is the longest river in the world','nile'],
    ['what is the tallest mountain on earth','everest'],
  ];
  var loop = new SelfImproveLoop();
  var verifier = new ExactMatchVerifier(new Map(facts));
  function cand(prompt, answer) {
    return { prompt: prompt, answer: answer, source: 'expert',
             producerId: 'fixture-expert (synthetic)' };
  }
  facts.forEach(function (pair) { loop.submitVerified(cand(pair[0], pair[1]), verifier); });
  var rejectedInjected = 0;
  [cand('what is the capital of france', 'london'),
   cand('what is the capital of japan', "I'm sorry, but I can't help with that."),
   cand('what is the capital of france', 'paris')].forEach(function (c) {
    var verdict = c.answer.includes('sorry')
      ? { verifierId: 'fixture', passed: true, score: 1, evidence: 'injected' }
      : verifier.verify(c);
    if (!loop.submit(c, verdict).ok) rejectedInjected++;
  });
  var workload = [];
  for (var rep = 0; rep < 2; rep++)
    facts.forEach(function (pair) { workload.push([pair[0], pair[1]]); });
  facts.forEach(function (pair) {
    var toks = tokensOf(pair[0]);
    workload.push(['please tell me ' + toks.slice(toks.length - 3).join(' '), pair[1]]);
  });
  facts.forEach(function (pair) {
    workload.push([tokensOf(pair[0]).reverse().join(' '), pair[1]]);
  });
  for (var i = 0; i < 12; i++) workload.push(['novel unseen question number ' + i + ' zqx', null]);
  var correct = 0, wrong = 0;
  workload.forEach(function (item) {
    var hit = loop.query(item[0]);
    if (hit) {
      if (item[1] != null && normalizeQ(hit.text) === normalizeQ(item[1])) correct++;
      else wrong++;
    }
  });
  var audit = refusalAuditJsonl(loop.toJsonl()), s = loop.stats;
  return {
    loop: loop,
    report: {
      taught: facts.length, rejectedInjected: rejectedInjected,
      workload: workload.length, baselineExpertWakes: workload.length,
      expertWakesAfter: s.expertWakes, cacheHits: s.cacheHits,
      ngramHits: s.ngramHits, hdcHits: s.hdcHits,
      correctTierAnswers: correct, wrongTierAnswers: wrong,
      reductionPct: 100 * (1 - s.expertWakes / workload.length),
      jsonlRows: audit.rows, jsonlRefusalRows: audit.badRows,
      learnerBytes: loop.learner.residentBytes(),
    },
  };
}

/* ================= lowram_coding.rs (in-scope logic) ==============
 * Repo trigram/symbol index, diff-only context, affected-test
 * selection, ROSA/n-gram local completion, patch brace-balance,
 * streaming chunked edit, build-cache advice, coding cascade over
 * host-supplied file texts ({path,text} list + optional text
 * provider for verify/search reads; source text is host-owned, not
 * counted resident). OUT: git apply/test/LSP process execution,
 * /proc RSS, egui panel. Symbol extraction: JS brace-aware scanners
 * reproducing syn/tree-sitter def kinds/containers/spans for the
 * supported languages (parser labels kept: syn/tree-sitter/
 * heuristic fallback); native parser binaries are not shipped. */
function lowramHash64(bytes) { return fnv1a(bytes); }
var LOWRAM_SKIP_DIRS = new Set(['.git','target','node_modules','__pycache__','.venv','dist','build']);
var LOWRAM_TEXT_EXT = new Set(('rs py ts tsx js jsx mjs go c h cpp hpp cc hh java kt swift rb md ' +
  'toml json yaml yml sh html css txt').split(' '));
function lowramLangOf(path) {
  var ext = (String(path).split('.').pop() || '').toLowerCase();
  if (ext === String(path).toLowerCase()) ext = '';
  return { rs: 'rust', py: 'python', ts: 'typescript', tsx: 'typescript',
    js: 'javascript', jsx: 'javascript', go: 'go', c: 'c', h: 'c', cpp: 'cpp',
    hpp: 'cpp', java: 'java', md: 'markdown' }[ext] || 'text';
}
function lowramExtOf(path) {
  var base = String(path).split('/').pop(), dot = base.lastIndexOf('.');
  return dot === -1 ? '' : base.slice(dot + 1);
}
function signatureOf(text, start) {
  var slice = text.slice(Math.min(start, text.length));
  var line = (slice.split('\n')[0] || '').trim();
  var cut = line.includes('{') ? line.slice(0, line.indexOf('{')).trim() : line;
  return Array.from(cut).slice(0, 160).join('');
}
function lineColOf(text, byteIndex) {
  var upto = text.slice(0, Math.min(byteIndex, text.length));
  var line = upto.split('\n').length;
  var nl = upto.lastIndexOf('\n');
  return { line: line, column: nl === -1 ? byteIndex : byteIndex - nl - 1 };
}
function symbolDef(text, name, kind, container, nameIndex, itemStart) {
  var lc = lineColOf(text, nameIndex);
  var lineStart = text.lastIndexOf('\n', Math.max(0, nameIndex - 1)) + 1;
  var before = text.slice(lineStart, nameIndex);
  var segRel = Math.max(before.lastIndexOf('{'), before.lastIndexOf(';'), before.lastIndexOf('}'));
  var seg = segRel === -1 ? lineStart : lineStart + segRel + 1;
  var sigStart = Math.max(seg, Math.min(itemStart == null ? lineStart : itemStart, seg + 1));
  return {
    name: name, kind: kind, container: container || null,
    startByte: utf8Len(text.slice(0, nameIndex)),
    endByte: utf8Len(text.slice(0, nameIndex)) + utf8Len(name),
    line: lc.line, column: lc.column,
    signature: signatureOf(text, sigStart),
    qualified: container ? container + '::' + name : name,
  };
}
function extractSymbolsHeuristic(text, lang) {
  var keys = lang === 'rust' ? ['fn ','struct ','enum ','trait ','impl ','const ','static ','type ','mod ']
    : lang === 'python' ? ['def ','class ']
    : lang === 'go' ? ['func ','type ']
    : ['function ','class ','const ','def ','fn '];
  var out = [];
  String(text).split('\n').forEach(function (line) {
    var t = line.trimStart(), stripped = true;
    while (stripped) {
      stripped = false;
      var prefixes = ['pub ','pub(crate) ','async ','unsafe ','export ','default ','abstract ','final '];
      for (var i = 0; i < prefixes.length; i++) {
        if (t.startsWith(prefixes[i])) { t = t.slice(prefixes[i].length).trimStart(); stripped = true; break; }
      }
    }
    for (var k = 0; k < keys.length; k++) {
      if (t.startsWith(keys[k])) {
        var m = t.slice(keys[k].length).match(/^[\p{L}\p{N}_]+/u);
        if (m) out.push(m[0]);
        break;
      }
    }
  });
  return Array.from(new Set(out)).sort();
}
function heuristicDefs(text, lang) {
  return extractSymbolsHeuristic(text, lang).map(function (name) {
    var start = text.indexOf(name);
    var d = symbolDef(text, name, 'symbol', null, Math.max(start, 0), Math.max(start, 0));
    d.endByte = d.startByte;
    return d;
  });
}
/* Blank comments/strings (offset-preserving). Returns null on
 * unterminated block comment/string (parse failure -> heuristic). */
function blankCommentsStrings(text, lang) {
  var out = Array.from(text), i = 0, n = text.length;
  function blank(a, b) { for (var j = a; j < b && j < n; j++) if (out[j] !== '\n') out[j] = ' '; }
  while (i < n) {
    var c = text[i], next = text[i + 1] || '';
    if ((lang !== 'python' && c === '/' && next === '/') ||
        (lang === 'python' && c === '#')) {
      var eol = text.indexOf('\n', i);
      blank(i, eol === -1 ? n : eol);
      i = eol === -1 ? n : eol;
    } else if (c === '/' && next === '*') {
      var end = text.indexOf('*/', i + 2);
      if (end === -1) return null;
      blank(i, end + 2); i = end + 2;
    } else if (c === '"' || c === "'" || c === '`') {
      if (lang === 'rust' && c === "'") { i++; continue; } /* lifetimes */
      var j = i + 1, closed = false;
      while (j < n) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === c) { closed = true; break; }
        if (text[j] === '\n' && c !== '`') break;
        j++;
      }
      if (!closed && lang !== 'python') return null;
      blank(i, Math.min(j + 1, n)); i = j + 1;
    } else i++;
  }
  return out.join('');
}
function scanRustDefs(text) {
  var clean = blankCommentsStrings(text, 'rust');
  if (clean == null) return null;
  var defs = [], stack = [], depth = 0, i = 0;
  var tokenRe = /[A-Za-z_][A-Za-z0-9_]*|[{}();<>]/g, m, prev = [];
  var pending = null; /* {kind,name,container} awaiting '{' or ';' */
  function context() { return stack.length ? stack[stack.length - 1] : null; }
  function containerName() {
    var ctx = context();
    if (!ctx) return null;
    if (ctx.kind === 'mod') return ctx.path;
    if (ctx.kind === 'impl' || ctx.kind === 'trait' || ctx.kind === 'enum') return ctx.name;
    return undefined; /* block: not item context */
  }
  var tokens = [];
  while ((m = tokenRe.exec(clean)) !== null) tokens.push({ tok: m[0], at: m.index });
  for (i = 0; i < tokens.length; i++) {
    var tok = tokens[i].tok, at = tokens[i].at;
    if (tok === '{') {
      depth++;
      if (pending) { pending.depth = depth; stack.push(pending); pending = null; }
      else stack.push({ kind: 'block', depth: depth });
      continue;
    }
    if (tok === '}') {
      depth--;
      if (depth < 0) return null;
      while (stack.length && stack[stack.length - 1].depth > depth) stack.pop();
      continue;
    }
    if (tok === ';') { pending = null; continue; }
    var container = containerName();
    var inItems = container !== undefined;
    var ctx = context();
    function nextIdent(from) {
      for (var j = from + 1; j < tokens.length; j++) {
        if (/^[A-Za-z_]/.test(tokens[j].tok)) return tokens[j];
        if (tokens[j].tok === '{' || tokens[j].tok === ';' || tokens[j].tok === '(') return null;
      }
      return null;
    }
    if (!inItems) continue;
    if (tok === 'fn' || tok === 'struct' || tok === 'enum' || tok === 'trait' ||
        tok === 'const' || tok === 'static' || tok === 'type' || tok === 'union' ||
        tok === 'mod') {
      if (tok === 'const' && ctx && ctx.kind !== 'trait' && ctx.kind !== 'impl') {
        /* const fn / const item both handled: next ident may be fn */
        var peek = tokens[i + 1];
        if (peek && peek.tok === 'fn') continue;
      }
      var ident = nextIdent(i);
      if (!ident) continue;
      var kind = tok;
      if (tok === 'fn' && ctx && (ctx.kind === 'impl' || ctx.kind === 'trait')) kind = 'method';
      if (tok === 'trait' && tokens[i + 1] && tokens[i + 1].tok === 'fn') continue;
      defs.push(symbolDef(text, ident.tok, kind, container, ident.at,
        text.lastIndexOf('\n', Math.max(0, ident.at - 1)) + 1));
      if (tok === 'enum') pending = { kind: 'enum', name: ident.tok };
      else if (tok === 'trait') pending = { kind: 'trait', name: ident.tok };
      else if (tok === 'mod') {
        var path = container && ctx && ctx.kind === 'mod'
          ? container + '::' + ident.tok : ident.tok;
        pending = { kind: 'mod', name: ident.tok, path: path };
      }
      i = tokens.indexOf(ident);
    } else if (tok === 'impl') {
      /* impl [Trait for] Type ; container "Type" or "Type as Trait" */
      var idents = [], j;
      for (j = i + 1; j < tokens.length && tokens[j].tok !== '{' && tokens[j].tok !== ';'; j++) {
        if (/^[A-Za-z_]/.test(tokens[j].tok)) idents.push(tokens[j].tok);
        if (tokens[j].tok === '(') break;
      }
      var forIdx = idents.indexOf('for');
      var typeName, cname;
      if (forIdx !== -1) {
        typeName = idents[forIdx + 1] || 'impl';
        cname = typeName + ' as ' + (idents[forIdx - 1] || '');
      } else {
        typeName = idents[idents.length - 1] || 'impl';
        cname = typeName;
      }
      pending = { kind: 'impl', name: cname };
    } else if (ctx && ctx.kind === 'enum' && /^[A-Za-z_]/.test(tok)) {
      var next = tokens[i + 1];
      if (next && (next.tok === ',' || next.tok === '(' || next.tok === '{' || next.tok === ';')) {
        defs.push(symbolDef(text, tok, 'variant', ctx.name, at,
          text.lastIndexOf('\n', Math.max(0, at - 1)) + 1));
      }
    }
    prev.push(tok);
  }
  return depth === 0 ? defs : null;
}
function scanOtherDefs(text, lang) {
  var clean = blankCommentsStrings(text, lang);
  if (clean == null) return null;
  var defs = [], lines = clean.split('\n'), offset = 0;
  var containers = []; /* {name, indent|depth} */
  var depth = 0;
  lines.forEach(function (line) {
    var lineStart = offset;
    offset += line.length + 1;
    var trimmed = line.trim();
    if (lang === 'python') {
      var indent = line.length - line.trimStart().length;
      while (containers.length && indent <= containers[containers.length - 1].indent &&
             trimmed) containers.pop();
      var pm = trimmed.match(/^(?:async\s+)?(class|def)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (pm) {
        var parent = containers.length ? containers[containers.length - 1].name : null;
        var at = lineStart + line.indexOf(pm[2]);
        defs.push(symbolDef(text, pm[2],
          pm[1] === 'class' ? 'class' : (parent ? 'method' : 'fn'), parent, at, lineStart));
        if (pm[1] === 'class') containers.push({ name: pm[2], indent: indent });
      }
      return;
    }
    var opens = (line.match(/\{/g) || []).length, closes = (line.match(/\}/g) || []).length;
    while (containers.length && depth - closes < containers[containers.length - 1].depth &&
           trimmed.startsWith('}')) containers.pop();
    var parentName = containers.length ? containers[containers.length - 1].name : null;
    var m = null, kind = null, name = null, newContainer = null;
    if (lang === 'go') {
      if ((m = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)\b/))) {
        kind = m[2] === 'struct' ? 'struct' : 'interface'; name = m[1];
      } else if ((m = trimmed.match(/^type\s+([A-Za-z_]\w*)\b/))) { kind = 'type'; name = m[1]; }
      else if ((m = trimmed.match(/^func\s+\([^)]*\)\s*([A-Za-z_]\w*)\s*\(/))) { kind = 'method'; name = m[1]; }
      else if ((m = trimmed.match(/^func\s+([A-Za-z_]\w*)\s*\(/))) { kind = 'fn'; name = m[1]; }
      else if ((m = trimmed.match(/^const\s+([A-Za-z_]\w*)\b/))) { kind = 'const'; name = m[1]; }
      else if ((m = trimmed.match(/^var\s+([A-Za-z_]\w*)\b/))) { kind = 'var'; name = m[1]; }
    } else if (lang === 'typescript' || lang === 'javascript') {
      if ((m = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/))) {
        kind = 'class'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/))) {
        kind = 'interface'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^(?:export\s+)?enum\s+([A-Za-z_$][\w$]*)/))) {
        kind = 'enum'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*[=<]/))) {
        kind = 'type'; name = m[1];
      } else if ((m = trimmed.match(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/))) {
        kind = 'fn'; name = m[1];
      } else if ((m = trimmed.match(/^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=/))) {
        kind = 'const'; name = m[1];
      } else if (parentName &&
          (m = trimmed.match(/^(?:public\s+|private\s+|protected\s+|static\s+|async\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{/)) &&
          !['if','for','while','switch','catch'].includes(m[1])) {
        kind = 'method'; name = m[1];
      }
    } else if (lang === 'c' || lang === 'cpp' || lang === 'java') {
      if ((m = trimmed.match(/^(?:public\s+|private\s+|protected\s+|final\s+|abstract\s+)*class\s+([A-Za-z_]\w*)/))) {
        kind = 'class'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^(?:public\s+|private\s+|protected\s+)*interface\s+([A-Za-z_]\w*)/))) {
        kind = 'interface'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^struct\s+([A-Za-z_]\w*)/))) {
        kind = 'struct'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^enum\s+(?:class\s+)?([A-Za-z_]\w*)/))) {
        kind = 'enum'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^union\s+([A-Za-z_]\w*)/))) {
        kind = 'union'; name = m[1]; newContainer = name;
      } else if ((m = trimmed.match(/^(?:[\w:<>*&]+\s+)?([A-Za-z_]\w*)::([A-Za-z_]\w*)\s*\(/))) {
        kind = 'method'; name = m[2]; parentName = m[1];
      } else if ((m = trimmed.match(/^(?:public\s+|private\s+|protected\s+|static\s+|final\s+|virtual\s+|inline\s+)*[A-Za-z_][\w:<>*&]*\s+([A-Za-z_]\w*)\s*\([^;{]*\)\s*(?:const\s*)?[{;]/)) &&
          !['if','for','while','switch','return'].includes(m[1])) {
        kind = parentName ? 'method' : 'fn'; name = m[1];
      }
    }
    if (name) {
      var nameAt = lineStart + line.indexOf(name, line.indexOf(m[0].slice(0, 1)));
      if (nameAt < lineStart) nameAt = lineStart + line.indexOf(name);
      defs.push(symbolDef(text, name, kind, parentName, nameAt, lineStart));
      if (newContainer && opens > closes)
        containers.push({ name: newContainer, depth: depth + opens });
      else if (newContainer && line.includes('{'))
        containers.push({ name: newContainer, depth: depth + 1 });
    }
    /* Members declared on the same line as their container
     * (class Box { open() {} }, interface Runner { void run(); }). */
    var memberContainer = newContainer || parentName;
    if (memberContainer && lang !== 'go' &&
        (line.includes('{') || parentName)) {
      var segments = line.split(/[{};]/);
      segments.forEach(function (segment) {
        var seg = segment.trim()
          .replace(/^(?:public|private|protected)\s*:\s*/, '');
        var mm = null;
        if (lang === 'typescript' || lang === 'javascript') {
          mm = seg.match(/^(?:public\s+|private\s+|protected\s+|static\s+|async\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^=]+)?$/);
        } else if (lang === 'c' || lang === 'cpp' || lang === 'java') {
          mm = seg.match(/^(?:public\s+|private\s+|protected\s+|static\s+|final\s+|virtual\s+|inline\s+)*[A-Za-z_][\w:<>*&]*\s+([A-Za-z_]\w*)\s*\([^)]*\)\s*(?:const\s*)?$/);
        }
        if (mm && mm[1] !== name && mm[1] !== memberContainer &&
            !['if','for','while','switch','catch','return'].includes(mm[1]) &&
            !defs.some(function (d) {
              return d.name === mm[1] && d.line === lineColOf(text, lineStart).line;
            })) {
          var at = lineStart + line.indexOf(mm[1], line.indexOf(segment));
          defs.push(symbolDef(text, mm[1], 'method', memberContainer,
            at < lineStart ? lineStart : at, lineStart));
        }
      });
    }
    depth += opens - closes;
    while (containers.length && depth < containers[containers.length - 1].depth)
      containers.pop();
  });
  return defs;
}
function extractSymbolDefs(text, lang, ext) {
  text = String(text);
  if (lang === 'rust') {
    var rust = scanRustDefs(text);
    if (rust) return { defs: rust, parser: 'syn' };
  } else if (['python','javascript','typescript','go','c','cpp','java'].includes(lang)) {
    var other = scanOtherDefs(text, lang);
    if (other) return { defs: other, parser: 'tree-sitter' };
  }
  return { defs: heuristicDefs(text, lang), parser: 'heuristic' };
}
function astSummaryExt(text, lang, ext) {
  text = String(text);
  var d = 0, mx = 0;
  for (var ch of text) {
    if (ch === '{' || ch === '(' || ch === '[') { d++; mx = Math.max(mx, d); }
    else if (ch === '}' || ch === ')' || ch === ']') d--;
  }
  var extracted = extractSymbolDefs(text, lang, ext || '');
  var symbols = Array.from(new Set(extracted.defs.map(function (x) { return x.name; }))).sort();
  return {
    hash: lowramHash64(utf8(text)), symbols: symbols, defs: extracted.defs,
    parser: extracted.parser, braceDepthMax: mx,
    lines: text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0),
    balanced: d === 0,
  };
}
function astSummary(text, lang) { return astSummaryExt(text, lang, ''); }
function RepoIndex() {
  this.root = ''; this.files = []; this.trigram = new Map();
  this.symbolDef = new Map(); this.symbolRefs = new Map();
  this.astCache = new Map(); this.totalSourceBytes = 0;
  this.textProvider = null;
}
RepoIndex.fromFiles = function (files, maxFileBytes, opts) {
  opts = opts || {};
  var idx = new RepoIndex();
  idx.root = opts.root || '';
  var texts = new Map();
  (files || []).forEach(function (file) {
    var path = String(file.path), text = String(file.text);
    var parts = path.split('/');
    if (parts.some(function (p) { return LOWRAM_SKIP_DIRS.has(p); })) return;
    var ext = lowramExtOf(path);
    if (!LOWRAM_TEXT_EXT.has(ext)) return;
    var bytes = utf8Len(text);
    if (bytes > maxFileBytes) return;
    texts.set(path, text);
    var lang = lowramLangOf(path), fid = idx.files.length;
    var ast = astSummaryExt(text, lang, ext);
    ast.symbols.forEach(function (s) {
      if (!idx.symbolDef.has(s)) idx.symbolDef.set(s, []);
      idx.symbolDef.get(s).push(fid);
    });
    var counts = new Map();
    text.split(/[^\p{L}\p{N}_]+/u).forEach(function (tok) {
      if (tok) counts.set(tok, (counts.get(tok) || 0) + 1);
    });
    ast.symbols.forEach(function (s) {
      var defsHere = ast.defs.filter(function (x) { return x.name === s; }).length;
      idx.symbolRefs.set(s, (idx.symbolRefs.get(s) || 0) +
        Math.max(0, (counts.get(s) || 0) - defsHere));
    });
    var lower = utf8(text.toLowerCase()), seen = new Set();
    /* Rust lowercases ASCII bytes only; text.toLowerCase approximates
     * for ASCII source (documented). Trigram keys are byte triples. */
    var rawLower = utf8(text).map(function (b) {
      return b >= 65 && b <= 90 ? b + 32 : b;
    });
    for (var i = 0; i + 2 < rawLower.length; i++) {
      var h = (rawLower[i] << 16) | (rawLower[i + 1] << 8) | rawLower[i + 2];
      if (!seen.has(h)) {
        seen.add(h);
        if (!idx.trigram.has(h)) idx.trigram.set(h, []);
        idx.trigram.get(h).push(fid);
      }
    }
    idx.totalSourceBytes += bytes;
    idx.astCache.set(path, ast);
    idx.files.push({
      path: path, bytes: bytes, hash: ast.hash, symbols: ast.symbols,
      defs: ast.defs, parser: ast.parser, lang: lang,
    });
  });
  idx.textProvider = opts.textProvider || function (path) {
    return texts.has(path) ? texts.get(path) : null;
  };
  return idx;
};
RepoIndex.prototype.residentBytes = function () {
  var tri = 0;
  this.trigram.forEach(function (v) { tri += 16 + v.length * 4; });
  var files = this.files.reduce(function (a, f) {
    return a + 64 + utf8Len(f.path) +
      f.symbols.reduce(function (x, s) { return x + utf8Len(s) + 24; }, 0) +
      f.defs.reduce(function (x, d) {
        return x + 72 + utf8Len(d.name) + utf8Len(d.signature) +
          (d.container ? utf8Len(d.container) + 24 : 0);
      }, 0);
  }, 0);
  var sym = 0;
  this.symbolDef.forEach(function (v, k) { sym += utf8Len(k) + 24 + v.length * 4; });
  return tri + files + sym;
};
RepoIndex.prototype.readText = function (path, provider) {
  var fn = provider || this.textProvider;
  return fn ? fn(path) : null;
};
RepoIndex.prototype.search = function (query, limit, provider) {
  var q = utf8(String(query)).map(function (b) {
    return b >= 65 && b <= 90 ? b + 32 : b;
  });
  if (q.length < 3) return [];
  var cand = null;
  for (var i = 0; i + 2 < q.length; i++) {
    var h = (q[i] << 16) | (q[i + 1] << 8) | q[i + 2];
    var post = new Set(this.trigram.get(h) || []);
    cand = cand == null ? post : new Set(Array.from(cand).filter(function (x) {
      return post.has(x);
    }));
    if (!cand.size) break;
  }
  var out = [], needle = String(query).toLowerCase();
  var fids = Array.from(cand || []);
  for (var j = 0; j < fids.length; j++) {
    var f = this.files[fids[j]];
    var text = this.readText(f.path, provider);
    if (text != null) {
      var n = text.toLowerCase().split(needle).length - 1;
      if (n > 0) out.push([f.path, n]);
    }
    if (out.length >= limit * 4) break;
  }
  out.sort(function (a, b) { return b[1] - a[1]; });
  return out.slice(0, limit);
};
RepoIndex.prototype.definition = function (symbol) {
  var self = this;
  return (this.symbolDef.get(symbol) || []).map(function (i) { return self.files[i].path; });
};
RepoIndex.prototype.definitions = function (symbol) {
  var out = [];
  this.files.forEach(function (f) {
    f.defs.forEach(function (d) { if (d.name === symbol) out.push([f.path, d]); });
  });
  return out;
};
RepoIndex.prototype.parserCounts = function () {
  var m = {};
  this.files.forEach(function (f) { m[f.parser] = (m[f.parser] || 0) + 1; });
  return m;
};
RepoIndex.prototype.saveToString = function () {
  var s = 'KEIMIDX2 ' + this.files.length + ' ' + this.totalSourceBytes + '\n';
  function esc(x) {
    return String(x).replace(/\\/g, '\\\\').replace(/\t/g, ' ').replace(/\n/g, ' ');
  }
  this.files.forEach(function (f) {
    s += 'F\t' + f.path + '\t' + f.bytes + '\t' + f.hash.toString(16) + '\t' +
      f.symbols.join(',') + '\t' + f.lang + '\t' + f.parser + '\n';
    f.defs.forEach(function (d) {
      s += 'D\t' + f.path + '\t' + esc(d.name) + '\t' + d.kind + '\t' +
        esc(d.container || '') + '\t' + d.startByte + '\t' + d.endByte + '\t' +
        d.line + '\t' + esc(d.signature) + '\n';
    });
  });
  this.trigram.forEach(function (post, h) {
    s += 'T\t' + h.toString(16) + '\t' + post.join(',') + '\n';
  });
  return s;
};
RepoIndex.loadFromString = function (root, text, provider) {
  var idx = new RepoIndex();
  idx.root = root || '';
  idx.textProvider = provider || null;
  String(text).split('\n').forEach(function (line) {
    var parts = line.split('\t');
    if (parts[0] === 'F' && parts.length >= 5) {
      var fid = idx.files.length;
      var symbols = parts[4] ? parts[4].split(',') : [];
      symbols.forEach(function (s) {
        if (!idx.symbolDef.has(s)) idx.symbolDef.set(s, []);
        idx.symbolDef.get(s).push(fid);
      });
      var lang = ['rust','python','typescript','javascript','go','c','cpp','java']
        .includes(parts[5]) ? parts[5] : 'text';
      var parser = ['syn','tree-sitter'].includes(parts[6]) ? parts[6] : 'heuristic';
      idx.files.push({
        path: parts[1], bytes: parseInt(parts[2], 10) || 0,
        hash: BigInt('0x' + (parts[3] || '0')), symbols: symbols, defs: [],
        parser: parser, lang: lang,
      });
    } else if (parts[0] === 'D' && parts.length >= 9) {
      var file = idx.files.filter(function (f) { return f.path === parts[1]; })[0];
      if (file) {
        var kinds = ['fn','method','struct','enum','trait','class','interface','const',
          'static','type','mod','macro','variant','union','record','var'];
        file.defs.push({
          name: parts[2], kind: kinds.includes(parts[3]) ? parts[3] : 'symbol',
          container: parts[4] || null,
          startByte: parseInt(parts[5], 10) || 0, endByte: parseInt(parts[6], 10) || 0,
          line: parseInt(parts[7], 10) || 0, column: 0, signature: parts[8],
          qualified: parts[4] ? parts[4] + '::' + parts[2] : parts[2],
        });
      }
    } else if (parts[0] === 'T' && parts.length >= 3) {
      var h = parseInt(parts[1], 16);
      if (!isNaN(h))
        idx.trigram.set(h, parts[2].split(',').map(function (x) {
          return parseInt(x, 10);
        }).filter(function (x) { return !isNaN(x); }));
    }
  });
  return idx;
};
RepoIndex.prototype.changedFiles = function (provider) {
  var self = this;
  return this.files.filter(function (f) {
    var text = self.readText(f.path, provider);
    return text == null || lowramHash64(utf8(text)) !== f.hash;
  }).map(function (f) { return f.path; });
};
function parseDiffFiles(diff) {
  var out = [];
  String(diff).split('\n').forEach(function (line) {
    if (line.startsWith('+++ b/')) {
      var f = line.slice(6).trim();
      if (f !== '/dev/null' && !out.includes(f)) out.push(f);
    } else if (line.startsWith('diff --git a/')) {
      var g = line.slice(13).split(/\s+/)[0];
      if (g && !out.includes(g)) out.push(g);
    }
  });
  return out;
}
function diffContext(idx, diff, budget, provider) {
  var changed = parseDiffFiles(diff), ctx = '## Diff\n';
  ctx += Array.from(String(diff)).slice(0, Math.floor(budget / 2)).join('');
  var touched = [];
  changed.forEach(function (f) {
    var entry = idx.files.filter(function (e) { return e.path === f; })[0];
    if (!entry) return;
    entry.symbols.forEach(function (s) {
      if (String(diff).includes(s) && !touched.includes(s)) touched.push(s);
    });
  });
  ctx += '\n## Touched symbol definitions (files)\n';
  touched.forEach(function (s) {
    var defs = idx.definitions(s);
    if (!defs.length) {
      ctx += '- ' + s + ' defined in [' +
        idx.definition(s).map(function (p) { return '"' + p + '"'; }).join(', ') +
        '] (refs ' + (idx.symbolRefs.get(s) || 0) + ')\n';
    }
    defs.slice(0, 4).forEach(function (pair) {
      ctx += '- ' + pair[1].kind + ' ' + pair[1].qualified + ' ' + pair[0] + ':' +
        pair[1].line + ' (refs ' + (idx.symbolRefs.get(s) || 0) + ') ' +
        pair[1].signature + '\n';
    });
  });
  ctx += '\n## Related files (trigram)\n';
  touched.slice(0, 5).forEach(function (s) {
    idx.search(s, 3, provider).forEach(function (hit) {
      ctx += '- ' + hit[0] + ' (' + hit[1] + ' hits for ' + s + ')\n';
    });
  });
  if (utf8Len(ctx) > budget) {
    /* Rust String::truncate(budget) is byte-based and panics off a
     * char boundary; JS truncates on a code-point boundary. */
    var bytes = utf8(ctx).subarray(0, budget);
    try { ctx = fromUtf8(bytes); }
    catch (e) {
      var cut = budget;
      while (cut > 0) {
        try { ctx = fromUtf8(utf8(ctx).subarray(0, cut)); break; }
        catch (e2) { cut--; }
      }
    }
  }
  return { changedFiles: changed, context: ctx, bytes: utf8Len(ctx), symbolsTouched: touched };
}
function affectedTests(idx, changed, provider) {
  var stems = changed.map(function (f) {
    var base = String(f).split('/').pop(), dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(0, dot) : base;
  });
  var tests = [];
  idx.files.forEach(function (f) {
    var isTest = f.path.includes('test') || f.path.startsWith('tests/') ||
      f.path.includes('/tests/');
    if (!isTest) return;
    var stemHit = stems.some(function (s) { return s && f.path.includes(s); });
    var symHit = changed.some(function (c) {
      var entry = idx.files.filter(function (e) { return e.path === c; })[0];
      if (!entry) return false;
      var text = idx.readText(f.path, provider);
      return text != null && entry.symbols.some(function (s) { return text.includes(s); });
    });
    if (stemHit || symHit) tests.push(f.path);
  });
  var filters = Array.from(new Set(stems)).sort();
  return {
    tests: tests,
    command: filters.length ? 'cargo test --lib -- ' + filters.join(' ') : 'cargo test --lib',
    reason: changed.length + ' changed file(s) -> ' + tests.length + ' test file(s)',
  };
}
function codeTokens(text) {
  var out = [], cur = '';
  for (var c of String(text)) {
    if (/[\p{L}\p{N}_]/u.test(c)) cur += c;
    else {
      if (cur) { out.push(cur); cur = ''; }
      if (!/\s/.test(c)) out.push(c);
    }
  }
  if (cur) out.push(cur);
  return out;
}
function LocalCompletion() {
  this.trigramNext = new Map(); this.corpusTokens = []; this.vocab = 0;
}
LocalCompletion.build = function (idx, maxTokens, provider) {
  var completion = new LocalCompletion();
  for (var fi = 0; fi < idx.files.length; fi++) {
    if (completion.corpusTokens.length >= maxTokens) break;
    var text = idx.readText(idx.files[fi].path, provider);
    if (text == null) continue;
    var toks = codeTokens(text);
    for (var i = 0; i + 2 < toks.length; i++) {
      var key = toks[i] + '\u0001' + toks[i + 1];
      if (!completion.trigramNext.has(key)) completion.trigramNext.set(key, new Map());
      var conts = completion.trigramNext.get(key);
      conts.set(toks[i + 2], (conts.get(toks[i + 2]) || 0) + 1);
    }
    completion.corpusTokens = completion.corpusTokens.concat(
      toks.slice(0, Math.max(0, maxTokens - completion.corpusTokens.length)));
  }
  completion.vocab = new Set(completion.corpusTokens).size;
  return completion;
};
LocalCompletion.prototype.residentBytes = function () {
  var bytes = this.corpusTokens.reduce(function (a, t) { return a + utf8Len(t) + 24; }, 0);
  this.trigramNext.forEach(function (conts, key) {
    var parts = key.split('\u0001');
    bytes += utf8Len(parts[0]) + utf8Len(parts[1]) + 48;
    conts.forEach(function (_, t) { bytes += utf8Len(t) + 32; });
  });
  return bytes;
};
LocalCompletion.prototype.complete = function (prefix, maxTokens) {
  var pt = codeTokens(prefix);
  if (pt.length < 2) return null;
  for (var len = Math.min(pt.length, 8); len >= 2; len--) {
    var suffix = pt.slice(pt.length - len), start = -1;
    for (var i = 0; i + len < this.corpusTokens.length; i++) {
      var match = true;
      for (var j = 0; j < len; j++)
        if (this.corpusTokens[i + j] !== suffix[j]) { match = false; break; }
      if (match) { start = i + len; break; }
    }
    if (start !== -1) {
      var cont = this.corpusTokens.slice(start, start + maxTokens);
      if (cont.length)
        return { text: cont.join(' '), confidence: f32(Math.min(0.4 + len / 10, 0.95)) };
    }
  }
  var conts = this.trigramNext.get(pt[pt.length - 2] + '\u0001' + pt[pt.length - 1]);
  if (!conts) return null;
  var total = 0, best = null;
  conts.forEach(function (count, token) {
    total += count;
    if (!best || count >= best[1]) best = [token, count];
  });
  return best ? { text: best[0], confidence: f32(best[1] / Math.max(total, 1)) } : null;
};
function verifyPatch(patch, appliesChecker) {
  var start = nowMs(), delta = 0;
  String(patch).split('\n').forEach(function (line) {
    var braces = (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
    if (line.startsWith('+') && !line.startsWith('+++')) delta += braces;
    else if (line.startsWith('-') && !line.startsWith('---')) delta -= braces;
  });
  var applies = false, detail = 'git apply check is a host seam (not executed client-side)';
  if (typeof appliesChecker === 'function') {
    var verdict = appliesChecker(patch);
    if (typeof verdict === 'boolean') {
      applies = verdict;
      detail = applies ? 'applies cleanly' : 'does not apply';
    } else if (verdict) {
      applies = !!verdict.applies;
      detail = verdict.detail || (applies ? 'applies cleanly' : 'does not apply');
    }
  }
  return {
    applies: applies, balanced: delta === 0, detail: detail,
    latencyMs: Math.round(nowMs() - start),
  };
}
function streamingReplaceBytes(bytes, start, end, replacement) {
  bytes = ArrayBuffer.isView(bytes) ? bytes : Uint8Array.from(bytes);
  replacement = ArrayBuffer.isView(replacement) ? replacement : utf8(replacement);
  var out = new Uint8Array(start + replacement.length +
    Math.max(0, bytes.length - end));
  out.set(bytes.subarray(0, start), 0);
  out.set(replacement, start);
  if (end < bytes.length) out.set(bytes.subarray(end), start + replacement.length);
  return out;
}
function readChunkBytes(bytes, offset, len) {
  bytes = ArrayBuffer.isView(bytes) ? bytes : Uint8Array.from(bytes);
  return bytes.subarray(offset, Math.min(bytes.length, offset + len));
}
function buildCacheAdvice(input) {
  input = input || {};
  var targetBytes = input.targetBytes || 0;
  var incremental = input.incremental !== false;
  var advice;
  if (!targetBytes)
    advice = 'no target/ yet: first build populates cache; keep CARGO_INCREMENTAL=1';
  else if (!incremental) advice = 'enable CARGO_INCREMENTAL=1 for edit-test loops';
  else advice = 'reuse target/ (' + (targetBytes / 1e6).toFixed(1) +
    ' MB sampled); affected-test selection avoids full rebuilds';
  return {
    targetBytes: targetBytes, incremental: incremental,
    sccache: !!input.sccache, advice: advice,
  };
}
function lspEncode(body) {
  return 'Content-Length: ' + utf8Len(body) + '\r\n\r\n' + body;
}
function LspFramer() { this.buffer = ''; }
LspFramer.prototype.push = function (chunk) {
  this.buffer += chunk;
  var messages = [];
  for (;;) {
    var headerEnd = this.buffer.indexOf('\r\n\r\n');
    if (headerEnd === -1) break;
    var header = this.buffer.slice(0, headerEnd);
    var m = header.match(/Content-Length:\s*(\d+)/i);
    if (!m) { this.buffer = this.buffer.slice(headerEnd + 4); continue; }
    var len = parseInt(m[1], 10), bodyStart = headerEnd + 4;
    /* Content-Length is bytes; JS string slicing approximates for
     * ASCII JSON-RPC (documented host-seam framing helper). */
    if (utf8Len(this.buffer.slice(bodyStart)) < len) break;
    var bodyBytes = utf8(this.buffer.slice(bodyStart)).subarray(0, len);
    var body = fromUtf8(bodyBytes);
    messages.push(body);
    this.buffer = this.buffer.slice(bodyStart + body.length);
  }
  return messages;
};
function LowRamCoder(files, opts) {
  opts = opts || {};
  this.index = RepoIndex.fromFiles(files || [], 2000000, opts);
  this.completion = null;
  this.resolved = [0, 0, 0, 0]; this.total = 0;
}
LowRamCoder.prototype.ensureCompletion = function (maxTokens) {
  if (!this.completion) this.completion = LocalCompletion.build(this.index, maxTokens);
};
LowRamCoder.prototype.residentBytes = function () {
  return this.index.residentBytes() +
    (this.completion ? this.completion.residentBytes() : 0);
};
LowRamCoder.prototype.answer = function (task) {
  var start = nowMs();
  this.total++;
  var lower = String(task).toLowerCase(), prefixes = ['where is ','define ','definition of '];
  for (var pi = 0; pi < prefixes.length; pi++) {
    if (!lower.startsWith(prefixes[pi])) continue;
    var sym = lower.slice(prefixes[pi].length).trim().replace(/\?$/, '');
    var key = Array.from(this.index.symbolDef.keys())
      .filter(function (k) { return k.toLowerCase() === sym; })[0];
    if (key) {
      var files = this.index.definition(key);
      this.resolved[0]++;
      var detail = this.index.definitions(key).map(function (pair) {
        return pair[1].kind + ' ' + pair[1].qualified + ' ' + pair[0] + ':' +
          pair[1].line + ' ' + pair[1].signature;
      });
      return {
        text: detail.length ? detail.join('\n')
          : key + ' defined in [' + files.map(function (f) {
              return '"' + f + '"';
            }).join(', ') + ']',
        tier: 'repo-index', confidence: 1,
        latencyUs: Math.round((nowMs() - start) * 1000), contextBytes: 0,
      };
    }
  }
  if (lower.startsWith('search ')) {
    var hits = this.index.search(lower.slice(7).trim(), 10);
    if (hits.length) {
      this.resolved[0]++;
      return {
        text: '[' + hits.map(function (h) {
          return '("' + h[0] + '", ' + h[1] + ')';
        }).join(', ') + ']',
        tier: 'repo-index', confidence: 0.95,
        latencyUs: Math.round((nowMs() - start) * 1000), contextBytes: 0,
      };
    }
  }
  if (String(task).startsWith('complete:')) {
    this.ensureCompletion(120000);
    var done = this.completion.complete(String(task).slice(9).trim(), 12);
    if (done && done.confidence >= 0.2) {
      this.resolved[1]++;
      return {
        text: done.text, tier: 'local-completion', confidence: done.confidence,
        latencyUs: Math.round((nowMs() - start) * 1000), contextBytes: 0,
      };
    }
  }
  if (String(task).includes('diff --git') || String(task).includes('+++ b/')) {
    var dc = diffContext(this.index, task, 8192);
    this.resolved[2]++;
    return {
      text: dc.context, tier: 'diff-context', confidence: 0.5,
      latencyUs: Math.round((nowMs() - start) * 1000), contextBytes: dc.bytes,
    };
  }
  this.resolved[3]++;
  return {
    text: 'escalate to Orion-Synthexis: ' + task, tier: 'orion-synthexis',
    confidence: 0, latencyUs: Math.round((nowMs() - start) * 1000),
    contextBytes: utf8Len(task),
  };
};
LowRamCoder.prototype.resolvedWithoutExpertsPct = function () {
  return this.total ? (this.total - this.resolved[3]) / this.total * 100 : 0;
};
LowRamCoder.prototype.panelLines = function (host) {
  host = host || {};
  var bc = buildCacheAdvice(host.buildCache || {});
  return [
    'Low-RAM coding (before Orion-Synthexis)',
    'index: ' + this.index.files.length + ' files, ' +
      (this.index.totalSourceBytes / 1e6).toFixed(1) + ' MB source, resident ' +
      (this.residentBytes() / 1e6).toFixed(2) + ' MB, RSS ' +
      ((host.rssBytes || 0) / 1e6).toFixed(1) + ' MB',
    'resolved without experts: ' + this.resolvedWithoutExpertsPct().toFixed(0) +
      '% (' + (this.total - this.resolved[3]) + '/' + this.total + ')',
    'build cache: ' + bc.advice,
    'LSP rust-analyzer: ' + (host.lspAvailable ? 'available' : 'not found (index fallback)'),
  ];
};

/* ================= session_state.rs ===============================
 * Unified session (dialogue/facts/verified-QA/absorbed-prefix/
 * counters + opaque chimera/TTT/JEPA blobs) + KEIMSES1/2 codec +
 * session-scoped entity graph (KEIMGR1 codec, insert/conflict/query)
 * + LRU session store with host persistence seam. Seeded KeimState
 * snapshot/absorb/restore is seed scope: OUT (blobs opaque here).
 * Dialogue snapshot/apply work on a plain engine-shaped object
 * (host PseudoAiEngine surface: state + pendingSnapshot() +
 * restorePending(name, Map) + retrieval entries). */
var MAX_SESSIONS = 64, MAX_HISTORY = 64, MAX_FACTS = 256,
    MAX_VERIFIED_QA = 256, MAX_BLOB = 8 * 1024 * 1024,
    MAX_ABSORBED_PREFIX = 64 * 1024, MAX_ASSERTIONS = 256;
function graphNormalizeKey(s) {
  return String(s).trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}
function EntityGraph() { this.assertions = []; }
EntityGraph.prototype.len = function () { return this.assertions.length; };
EntityGraph.prototype.isEmpty = function () { return this.assertions.length === 0; };
EntityGraph.prototype.residentBytes = function () {
  return this.assertions.reduce(function (a, x) {
    return a + 64 + utf8Len(x.subject) + utf8Len(x.relation) + utf8Len(x.object) +
      utf8Len(x.validAt || '') + utf8Len(x.source);
  }, 0);
};
EntityGraph.prototype.validate = function (assertion) {
  var fields = [
    ['subject', assertion.subject, 512], ['relation', assertion.relation, 128],
    ['object', assertion.object, 512], ['source', assertion.source, 512],
  ];
  if (assertion.validAt != null) fields.push(['valid_at', assertion.validAt, 64]);
  for (var i = 0; i < fields.length; i++) {
    var value = fields[i][1];
    if (!String(value).trim() || utf8Len(value) > fields[i][2] ||
        /[\u0000-\u001f\u007f]/.test(String(value)))
      throw new Error('invalid assertion field ' + fields[i][0]);
  }
  return {
    subject: String(assertion.subject).trim(), relation: String(assertion.relation).trim(),
    object: String(assertion.object).trim(),
    polarity: assertion.polarity || 'supports',
    validAt: assertion.validAt == null ? null : String(assertion.validAt).trim(),
    source: String(assertion.source).trim(),
    recordedAt: assertion.recordedAt || 0,
  };
};
function graphSameClaim(a, b) {
  return graphNormalizeKey(a.subject) === graphNormalizeKey(b.subject) &&
    graphNormalizeKey(a.relation) === graphNormalizeKey(b.relation) &&
    graphNormalizeKey(a.object) === graphNormalizeKey(b.object) &&
    a.polarity === b.polarity &&
    graphNormalizeKey(a.validAt || '') === graphNormalizeKey(b.validAt || '');
}
EntityGraph.prototype.insert = function (assertion) {
  var clean = this.validate(assertion);
  var duplicate = this.assertions.some(function (x) {
    return graphSameClaim(x, clean) &&
      graphNormalizeKey(x.source) === graphNormalizeKey(clean.source);
  });
  if (duplicate) return 'duplicate';
  if (this.assertions.length >= MAX_ASSERTIONS)
    throw new Error('entity graph assertion capacity reached');
  this.assertions.push(clean);
  return 'inserted';
};
function graphConflict(a, b) {
  return graphNormalizeKey(a.subject) === graphNormalizeKey(b.subject) &&
    graphNormalizeKey(a.relation) === graphNormalizeKey(b.relation) &&
    graphNormalizeKey(a.validAt || '') === graphNormalizeKey(b.validAt || '') &&
    (graphNormalizeKey(a.object) !== graphNormalizeKey(b.object) ||
     a.polarity !== b.polarity);
}
EntityGraph.prototype.conflictsWith = function (assertion) {
  var clean = this.validate(assertion);
  return this.assertions.filter(function (x) { return graphConflict(x, clean); });
};
EntityGraph.prototype.conflictPairCount = function () {
  var n = 0;
  for (var i = 0; i < this.assertions.length; i++)
    for (var j = i + 1; j < this.assertions.length; j++)
      if (graphConflict(this.assertions[i], this.assertions[j])) n++;
  return n;
};
EntityGraph.prototype.query = function (subject, relation) {
  return this.assertions.filter(function (x) {
    return graphNormalizeKey(x.subject) === graphNormalizeKey(subject) &&
      (relation == null || graphNormalizeKey(x.relation) === graphNormalizeKey(relation));
  });
};
EntityGraph.prototype.queryAsOf = function (subject, relation, asOf) {
  return this.query(subject, relation).filter(function (x) {
    return x.validAt == null || x.validAt <= asOf;
  });
};
EntityGraph.prototype.pathsBetween = function (from, to) {
  var paths = [], inspections = 0, self = this;
  function walk(node, path, visited) {
    if (paths.length >= 16 || path.length > 4) return;
    if (graphNormalizeKey(node) === graphNormalizeKey(to) && path.length) {
      paths.push(path.slice());
      return;
    }
    if (path.length >= 4) return;
    self.assertions.forEach(function (x) {
      if (inspections++ > 4096 || paths.length >= 16) return;
      if (x.polarity !== 'supports') return;
      if (graphNormalizeKey(x.subject) !== graphNormalizeKey(node)) return;
      if (visited.has(graphNormalizeKey(x.object))) return;
      visited.add(graphNormalizeKey(x.object));
      path.push(x);
      walk(x.object, path, visited);
      path.pop();
      visited.delete(graphNormalizeKey(x.object));
    });
  }
  walk(from, [], new Set([graphNormalizeKey(from)]));
  return paths;
};
EntityGraph.prototype.toBytes = function () {
  var w = new ByteWriter();
  w.push(Uint8Array.from([75, 69, 73, 77, 71, 82, 49, 0])); /* KEIMGR1\0 */
  w.u32(1); w.u32(this.assertions.length);
  this.assertions.forEach(function (x) {
    w.str(x.subject); w.str(x.relation); w.str(x.object);
    w.u8(x.polarity === 'refutes' ? 1 : 0);
    if (x.validAt == null) w.u8(0);
    else { w.u8(1); w.str(x.validAt); }
    w.str(x.source); w.u64(BigInt(x.recordedAt));
  });
  var body = w.finish(), out = new ByteWriter();
  out.push(body); out.u32(crc32(body));
  return out.finish();
};
EntityGraph.fromBytes = function (buf) {
  buf = ArrayBuffer.isView(buf) ? buf : Uint8Array.from(buf);
  if (buf.length < 20) throw new Error('entity graph file too short');
  var magic = [75, 69, 73, 77, 71, 82, 49, 0];
  for (var i = 0; i < 8; i++)
    if (buf[i] !== magic[i]) throw new Error('bad entity graph magic');
  var view = new DataView(buf.buffer, buf.byteOffset, buf.length);
  var version = view.getUint32(8, true);
  if (version !== 1) throw new Error('unsupported entity graph version ' + version);
  var count = view.getUint32(12, true);
  if (count > MAX_ASSERTIONS) throw new Error('entity graph count exceeds capacity');
  var body = buf.subarray(0, buf.length - 4);
  if (crc32(body) !== view.getUint32(buf.length - 4, true))
    throw new Error('entity graph checksum mismatch');
  var r = new ByteReader(body, 16, 'truncated entity graph file');
  function gstr() { return r.string(4096, 'insane entity graph string', 'invalid utf-8 in entity graph'); }
  var graph = new EntityGraph();
  for (i = 0; i < count; i++) {
    var subject = gstr(), relation = gstr(), object = gstr();
    var polarityByte = r.u8();
    if (polarityByte > 1) throw new Error('invalid polarity tag');
    var validTag = r.u8();
    if (validTag > 1) throw new Error('invalid valid-at tag');
    var validAt = validTag === 1 ? gstr() : null;
    var source = gstr(), recordedAt = Number(r.u64());
    graph.insert({
      subject: subject, relation: relation, object: object,
      polarity: polarityByte === 1 ? 'refutes' : 'supports',
      validAt: validAt, source: source, recordedAt: recordedAt,
    });
  }
  if (r.pos !== body.length) throw new Error('trailing bytes in entity graph file');
  return graph;
};
function emptyDialogue() {
  return {
    turns: 0, userName: null, slots: [], pendingForm: null, topicStack: [],
    sentimentEma: 0, lastIntent: null, lastAnswer: null, lastMechanism: null,
    userHistory: [], verifiedQa: [],
  };
}
function snapshotEngine(engine) {
  var rawSlots = engine.state.slots;
  var slots = rawSlots && typeof rawSlots.entries === 'function' &&
      typeof rawSlots.get === 'function'
    ? Array.from(rawSlots.entries())
    : Object.entries(rawSlots || {});
  slots.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
  var pending = typeof engine.pendingSnapshot === 'function'
    ? engine.pendingSnapshot() : null;
  var pendingForm = null;
  if (pending) {
    var filled = pending[1] && typeof pending[1].entries === 'function' &&
        typeof pending[1].get === 'function'
      ? Array.from(pending[1].entries()) : Object.entries(pending[1] || {});
    filled.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    pendingForm = [pending[0], filled];
  }
  var intent = engine.state.lastIntent;
  return {
    turns: engine.state.turns, userName: engine.state.userName || null,
    slots: slots, pendingForm: pendingForm,
    topicStack: (engine.state.topicStack || []).slice(),
    sentimentEma: engine.state.sentimentEma,
    lastIntent: intent == null ? null
      : (typeof intent === 'string' ? intent : intent.name),
    lastAnswer: engine.state.lastAnswer || null,
    lastMechanism: engine.state.lastMechanism || null,
    userHistory: (engine.state.userHistory || []).slice(),
    verifiedQa: (engine.retrieval && engine.retrieval.entries || [])
      .map(function (e) { return [e.question, e.answer]; }),
  };
}
function applySnapshot(engine, snap) {
  engine.state.turns = snap.turns;
  engine.state.userName = snap.userName;
  if (engine.state.slots && typeof engine.state.slots.set === 'function' &&
      typeof engine.state.slots.get === 'function')
    engine.state.slots = new Map(snap.slots);
  else engine.state.slots = Object.fromEntries(snap.slots);
  engine.state.topicStack = snap.topicStack.slice();
  engine.state.sentimentEma = snap.sentimentEma;
  engine.state.lastIntent = snap.lastIntent;
  engine.state.lastAnswer = snap.lastAnswer;
  engine.state.lastMechanism = snap.lastMechanism;
  engine.state.userHistory = snap.userHistory.slice();
  if (snap.pendingForm && typeof engine.restorePending === 'function')
    engine.restorePending(snap.pendingForm[0], new Map(snap.pendingForm[1]));
  if (engine.retrieval)
    engine.retrieval.entries = snap.verifiedQa.map(function (pair) {
      return { question: pair[0], answer: pair[1] };
    });
}
function UnifiedSession(id, modelId) {
  this.id = String(id); this.modelId = String(modelId);
  this.dialogue = emptyDialogue();
  this.chimera = null; this.chimeraTokensAbsorbed = 0;
  this.absorbedPrefix = ''; this.facts = [];
  this.graph = new EntityGraph();
  this.tttBlob = null; this.jepaBlob = null;
  this.tttUpdates = 0; this.jepaEnergyEma = 0;
  this.pseudoAnswers = 0; this.generatedAnswers = 0;
  this.verifierPasses = 0; this.verifierFails = 0;
  this.lastTier = ''; this.lastMechanism = '';
}
UnifiedSession.prototype.promptDelta = function (fullPrompt) {
  var a = utf8(this.absorbedPrefix), b = utf8(fullPrompt), i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  while (i > 0 && (b[i] & 0xc0) === 0x80) i--;
  return fromUtf8(b.subarray(i));
};
UnifiedSession.prototype.markAbsorbed = function (fullPrompt) {
  var prompt = String(fullPrompt);
  if (utf8Len(prompt) <= MAX_ABSORBED_PREFIX) { this.absorbedPrefix = prompt; return; }
  var bytes = utf8(prompt), start = bytes.length - MAX_ABSORBED_PREFIX;
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  this.absorbedPrefix = fromUtf8(bytes.subarray(start));
};
UnifiedSession.prototype.rememberFact = function (key, value) {
  var existing = this.facts.filter(function (pair) { return pair[0] === key; })[0];
  if (existing) { existing[1] = value; return; }
  if (this.facts.length >= MAX_FACTS) this.facts.shift();
  this.facts.push([key, value]);
};
UnifiedSession.prototype.learnVerified = function (question, answer) {
  var q = String(question).trim(), a = String(answer).trim();
  if (!q || !a) return;
  var dup = this.dialogue.verifiedQa.some(function (pair) {
    return pair[0].toLowerCase() === q.toLowerCase();
  });
  if (dup) return;
  if (this.dialogue.verifiedQa.length >= MAX_VERIFIED_QA)
    this.dialogue.verifiedQa.shift();
  this.dialogue.verifiedQa.push([q, a]);
};
UnifiedSession.prototype.recordPseudo = function (tier, mechanism, question, answer) {
  this.pseudoAnswers++;
  this.lastTier = tier; this.lastMechanism = mechanism;
  this.learnVerified(question, answer);
};
UnifiedSession.prototype.recordGenerated = function (tier, mechanism, question, answer, score) {
  this.generatedAnswers++;
  this.lastTier = tier; this.lastMechanism = mechanism;
  if (score >= LEARN_VERIFIER_BAR) {
    this.verifierPasses++;
    this.learnVerified(question, answer);
  } else this.verifierFails++;
};
/* Real Chimera state in the session blobs (2026-12-25): the
 * chimera blob is the core ChimeraLayer f32 pack, tttBlob/jepaBlob
 * are the TTT-E2E / JEPA branch array packs — computed state, not
 * opaque host bytes. Core is global.StanPressAI (always loaded
 * before lazy modules in the plugin; injectable for tests). */
function chimeraPackBytes(arrays) {
  var total = 0;
  arrays.forEach(function (a) { total += a.length; });
  var pack = new Float32Array(total), at = 0;
  arrays.forEach(function (a) { pack.set(a, at); at += a.length; });
  return new Uint8Array(pack.buffer.slice(0));
}
function chimeraUnpackBytes(bytes) {
  var copy = Uint8Array.from(bytes || []);
  if (copy.length % 4 !== 0) throw new Error('chimera blob not f32-aligned');
  return new Float32Array(copy.buffer);
}
UnifiedSession.prototype._coreChimera = function (core) {
  core = core || global.StanPressAI;
  if (!core || !core.ChimeraLayer || !core.bundle)
    throw new Error('core ChimeraLayer unavailable');
  if (!this._chimeraLayer) {
    this._chimeraLayer = new core.ChimeraLayer({});
    if (this.chimera && this.chimera.length)
      this._chimeraLayer.loadPack(chimeraUnpackBytes(this.chimera));
  }
  return { core: core, layer: this._chimeraLayer };
};
UnifiedSession.prototype.absorbChimera = function (text, core) {
  var ctx = this._coreChimera(core), layer = ctx.layer;
  var x = ctx.core.bundle(String(text || ''));
  var result = layer.step(x);
  layer.train(x, result.output, { lr: 0.05, gate: 0 });
  this.chimeraTokensAbsorbed +=
    String(text || '').split(/\s+/).filter(Boolean).length;
  this.tttUpdates = layer.branches.ttt.scalars[3];
  this.jepaEnergyEma = layer.branches.jepa.scalars[1];
  this.chimera = chimeraPackBytes([layer.serializePack()]);
  this.tttBlob = chimeraPackBytes(layer.branches.ttt.arrays());
  this.jepaBlob = chimeraPackBytes(layer.branches.jepa.arrays());
  return layer.attribution();
};
UnifiedSession.prototype.restoreChimera = function (core) {
  var ctx = this._coreChimera(core);
  return ctx.layer;
};
UnifiedSession.prototype.contextDigest = function () {
  var parts = [];
  if (this.dialogue.userName) parts.push('user name: ' + this.dialogue.userName);
  var topic = this.dialogue.topicStack[this.dialogue.topicStack.length - 1];
  if (topic) parts.push('topic: ' + topic);
  this.facts.forEach(function (pair) { parts.push(pair[0] + ': ' + pair[1]); });
  return parts.length ? '[session context: ' + parts.join('; ') + ']\n' : '';
};
UnifiedSession.prototype.residentBytes = function () {
  var bytes = 512 + utf8Len(this.id) + utf8Len(this.modelId) +
    utf8Len(this.absorbedPrefix) + this.graph.residentBytes();
  [this.chimera, this.tttBlob, this.jepaBlob].forEach(function (blob) {
    if (blob) bytes += blob.length;
  });
  this.facts.forEach(function (pair) { bytes += utf8Len(pair[0]) + utf8Len(pair[1]) + 48; });
  this.dialogue.verifiedQa.forEach(function (pair) {
    bytes += utf8Len(pair[0]) + utf8Len(pair[1]) + 48;
  });
  this.dialogue.userHistory.forEach(function (h) { bytes += utf8Len(h) + 24; });
  return bytes;
};
UnifiedSession.prototype.toBytes = function () {
  var w = new ByteWriter(), d = this.dialogue;
  function pairs(list) {
    w.u32(list.length);
    list.forEach(function (pair) { w.str(pair[0]); w.str(pair[1]); });
  }
  function optBlob(value) {
    if (value == null) w.u8(0);
    else { w.u8(1); w.str(value); }
  }
  function blob(value) {
    if (!value) w.u32(0);
    else { w.u32(value.length); w.push(value); }
  }
  w.raw('KEIMSES2');
  w.str(this.id); w.str(this.modelId);
  w.u64(d.turns);
  optBlob(d.userName);
  pairs(d.slots);
  if (!d.pendingForm) w.u8(0);
  else { w.u8(1); w.str(d.pendingForm[0]); pairs(d.pendingForm[1]); }
  w.u32(d.topicStack.length);
  d.topicStack.forEach(function (t) { w.str(t); });
  w.f32(d.sentimentEma);
  optBlob(d.lastIntent); optBlob(d.lastAnswer); optBlob(d.lastMechanism);
  w.u32(d.userHistory.length);
  d.userHistory.forEach(function (h) { w.str(h); });
  pairs(d.verifiedQa);
  blob(this.chimera);
  w.u64(BigInt(this.chimeraTokensAbsorbed));
  w.str(this.absorbedPrefix);
  pairs(this.facts);
  blob(this.tttBlob); blob(this.jepaBlob);
  w.u64(this.tttUpdates); w.f32(this.jepaEnergyEma);
  w.u64(this.pseudoAnswers); w.u64(this.generatedAnswers);
  w.u64(this.verifierPasses); w.u64(this.verifierFails);
  w.str(this.lastTier); w.str(this.lastMechanism);
  var graphBytes = this.graph.toBytes();
  w.raw('GRPH'); w.u32(graphBytes.length); w.push(graphBytes);
  var body = w.finish(), out = new ByteWriter();
  out.push(body); out.u32(crc32(body));
  return out.finish();
};
UnifiedSession.fromBytes = function (buf) {
  buf = ArrayBuffer.isView(buf) ? buf : Uint8Array.from(buf);
  if (buf.length < 16) throw new Error('keimses file too short');
  var magic = fromUtf8(buf.subarray(0, 8));
  if (magic !== 'KEIMSES1' && magic !== 'KEIMSES2')
    throw new Error('keimses bad magic');
  var body = buf.subarray(0, buf.length - 4);
  var stored = new DataView(buf.buffer, buf.byteOffset + buf.length - 4, 4).getUint32(0, true);
  if (crc32(body) !== stored) throw new Error('keimses checksum mismatch');
  var r = new ByteReader(body, 8, 'keimses truncated');
  function s(max, what) {
    return r.string(max, 'keimses ' + what + ' too long', 'keimses invalid utf-8');
  }
  function pairs(cap, what) {
    var n = r.u32();
    if (n > cap) throw new Error('keimses too many ' + what);
    var out = [];
    for (var i = 0; i < n; i++) out.push([s(65536, what), s(262144, what)]);
    return out;
  }
  function optBlob(max, what) {
    var tag = r.u8();
    if (tag === 0) return null;
    if (tag !== 1) throw new Error('keimses invalid option tag');
    return s(max, what);
  }
  function blob() {
    var n = r.u32();
    if (n > MAX_BLOB) throw new Error('keimses blob too large');
    return n === 0 ? null : r.take(n);
  }
  function finite(v, what) {
    if (!isFinite(v)) throw new Error('keimses non-finite ' + what);
    return v;
  }
  var session = new UnifiedSession(s(1024, 'session id'), s(1024, 'model id'));
  var d = session.dialogue;
  d.turns = Number(r.u64());
  d.userName = optBlob(65536, 'user name');
  d.slots = pairs(256, 'slots');
  var pendingTag = r.u8();
  if (pendingTag === 1) d.pendingForm = [s(256, 'pending form name'), pairs(64, 'pending fields')];
  else if (pendingTag !== 0) throw new Error('keimses invalid pending tag');
  var nTopics = r.u32();
  if (nTopics > 64) throw new Error('keimses too many topics');
  d.topicStack = [];
  for (var i = 0; i < nTopics; i++) d.topicStack.push(s(4096, 'topic'));
  d.sentimentEma = finite(r.f32(), 'sentiment');
  d.lastIntent = optBlob(65536, 'last intent');
  d.lastAnswer = optBlob(262144, 'last answer');
  d.lastMechanism = optBlob(65536, 'last mechanism');
  var nHistory = r.u32();
  if (nHistory > MAX_HISTORY) throw new Error('keimses history too long');
  d.userHistory = [];
  for (i = 0; i < nHistory; i++) d.userHistory.push(s(262144, 'history entry'));
  d.verifiedQa = pairs(MAX_VERIFIED_QA, 'verified qa');
  session.chimera = blob();
  session.chimeraTokensAbsorbed = Number(r.u64());
  session.absorbedPrefix = s(MAX_ABSORBED_PREFIX, 'absorbed prefix');
  session.facts = pairs(MAX_FACTS, 'facts');
  session.tttBlob = blob();
  session.jepaBlob = blob();
  session.tttUpdates = Number(r.u64());
  session.jepaEnergyEma = finite(r.f32(), 'jepa energy');
  session.pseudoAnswers = Number(r.u64());
  session.generatedAnswers = Number(r.u64());
  session.verifierPasses = Number(r.u64());
  session.verifierFails = Number(r.u64());
  session.lastTier = s(256, 'last tier');
  session.lastMechanism = s(1024, 'last mechanism');
  if (magic === 'KEIMSES2') {
    if (fromUtf8(r.take(4)) !== 'GRPH') throw new Error('keimses missing graph block');
    var graphLen = r.u32();
    if (graphLen > 1024 * 1024) throw new Error('keimses graph block too large');
    session.graph = EntityGraph.fromBytes(r.take(graphLen));
  }
  if (r.pos !== body.length) throw new Error('keimses trailing bytes');
  return session;
};
function sessionPathFor(modelId, sessionId) {
  var identity = utf8Len(modelId) + ':' + modelId + '|' + utf8Len(sessionId) + ':' + sessionId;
  return 'session-' + sha256Hex(identity) + '.keimses';
}
function sessionLegacyPathFor(modelId, sessionId) {
  function sanitize(value) {
    return Array.from(String(value)).map(function (c) {
      return /[\p{L}\p{N}_-]/u.test(c) ? c : '_';
    }).join('');
  }
  return sanitize(modelId) + '--' + sanitize(sessionId) + '.keimses';
}
function SessionStore(opts) {
  opts = opts || {};
  this.cap = Math.max(1, opts.cap == null ? MAX_SESSIONS : opts.cap);
  this.storage = opts.storage || null; /* Map-like {get,set} of bytes */
  this.sessions = new Map(); /* key "model\0id" -> session, LRU order */
}
SessionStore.prototype.persist = function (session) {
  if (this.storage)
    this.storage.set(sessionPathFor(session.modelId, session.id), session.toBytes());
};
SessionStore.prototype.getOrInsert = function (modelId, sessionId) {
  var key = modelId + '\u0000' + sessionId;
  var existing = this.sessions.get(key);
  if (existing) {
    this.sessions.delete(key);
    this.sessions.set(key, existing);
    return existing;
  }
  var session = null;
  if (this.storage) {
    var bytes = this.storage.get(sessionPathFor(modelId, sessionId));
    if (bytes) {
      try {
        var loaded = UnifiedSession.fromBytes(bytes);
        if (loaded.id === sessionId && loaded.modelId === modelId) session = loaded;
      } catch (e) { session = null; }
    }
  }
  if (!session) session = new UnifiedSession(sessionId, modelId);
  this.sessions.set(key, session);
  while (this.sessions.size > this.cap) {
    var oldestKey = this.sessions.keys().next().value;
    if (oldestKey === key) break;
    var evicted = this.sessions.get(oldestKey);
    this.sessions.delete(oldestKey);
    this.persist(evicted);
  }
  return session;
};
SessionStore.prototype.get = function (modelId, sessionId) {
  return this.sessions.get(modelId + '\u0000' + sessionId) || null;
};
SessionStore.prototype.len = function () { return this.sessions.size; };
SessionStore.prototype.isEmpty = function () { return this.sessions.size === 0; };
SessionStore.prototype.residentBytes = function () {
  var n = 0;
  this.sessions.forEach(function (s) { n += s.residentBytes(); });
  return n;
};

/* ================= answer dispatcher ==============================
 * Lazy-module surface for KnowledgeBase.ask. opts: {lang,
 * community: CommunityKnowledgeStore, generation: GenerationMemory}.
 * Order mirrors cascade pseudo tier: procedural envelope first,
 * coding templates, community exact, generation exact, rules. */
function answer(question, opts) {
  opts = opts || {};
  var q = String(question == null ? '' : question);
  var procedural = proceduralAnswer(q);
  if (procedural != null)
    return { answered: true, mechanism: 'procedural-qa', text: procedural,
             citations: [], confidence: 1 };
  var task = developmentTask(q, opts.lang || null);
  if (task != null)
    return { answered: true, mechanism: 'coding-template', text: task,
             citations: [], confidence: 1 };
  if (opts.community) {
    var hit = opts.community.answer(q);
    if (hit)
      return { answered: true, mechanism: 'community-knowledge', text: hit.text,
               citations: hit.evidence, confidence: hit.confidence };
  }
  if (opts.generation) {
    var learned = opts.generation.answer(q);
    if (learned)
      return { answered: true, mechanism: 'generation-memory', text: learned.text,
               citations: [], confidence: learned.verifierScore };
  }
  var rule = cascadeRuleAnswer(q);
  if (rule)
    return { answered: true, mechanism: 'cascade-rules', text: rule.text,
             citations: [], confidence: rule.confidence };
  return null;
}

var api = {
  answer: answer,
  /* alternatives */
  runHyperdimensionalDemo: runHyperdimensionalDemo,
  runLookupTableDemo: runLookupTableDemo,
  runSpikingDemo: runSpikingDemo,
  /* lit_tech (in-scope) */
  actWeights: actWeights,
  filmCondition: filmCondition,
  /* moslora */
  MosLoraAdapter: MosLoraAdapter,
  /* corpus_semantics */
  SemanticIndexBuilder: SemanticIndexBuilder,
  SemanticLexicon: SemanticLexicon,
  /* procedural_qa + structured */
  proceduralAnswer: proceduralAnswer,
  structuredAnswer: structuredAnswer,
  evalMath: evalMath,
  /* coding templates */
  developmentTask: developmentTask,
  CODING_LANGUAGES: CODING_LANGUAGES,
  /* generation learning */
  GenerationMemory: GenerationMemory,
  LEARN_VERIFIER_BAR: LEARN_VERIFIER_BAR,
  GENERATION_SOURCES: GENERATION_SOURCES,
  /* agent_memory */
  AgentMemory: AgentMemory,
  TitansParadigms: TitansParadigms,
  agentMemoryStoreKey: agentMemoryStoreKey,
  agentTextEmbedding: agentTextEmbedding,
  agentSymbolHv: agentSymbolHv,
  /* cascade */
  Cascade: Cascade,
  JepaGate: JepaGate,
  ExactCache: ExactCache,
  CacheContext: CacheContext,
  SuffixModel: SuffixModel,
  CascadeHdcMemory: CascadeHdcMemory,
  CascadeRetrieval: CascadeRetrieval,
  cascadeRuleAnswer: cascadeRuleAnswer,
  noveltyEnergy: noveltyEnergy,
  CASCADE_TIERS: CASCADE_TIERS,
  /* community_knowledge */
  CommunityKnowledgeStore: CommunityKnowledgeStore,
  markCatalogVerified: markCatalogVerified,
  parseKnowledgePack: parseKnowledgePack,
  communityNormalizeQuestion: communityNormalizeQuestion,
  /* lowram_coding */
  RepoIndex: RepoIndex,
  LocalCompletion: LocalCompletion,
  LowRamCoder: LowRamCoder,
  extractSymbolsHeuristic: extractSymbolsHeuristic,
  extractSymbolDefs: extractSymbolDefs,
  astSummary: astSummary,
  parseDiffFiles: parseDiffFiles,
  diffContext: diffContext,
  affectedTests: affectedTests,
  verifyPatch: verifyPatch,
  streamingReplaceBytes: streamingReplaceBytes,
  readChunkBytes: readChunkBytes,
  buildCacheAdvice: buildCacheAdvice,
  lspEncode: lspEncode,
  LspFramer: LspFramer,
  /* self_improve */
  SelfImproveLoop: SelfImproveLoop,
  CascadeLearner: CascadeLearner,
  ExactMatchVerifier: ExactMatchVerifier,
  refusalAudit: refusalAudit,
  refusalAuditJsonl: refusalAuditJsonl,
  runSelfImproveFixture: runSelfImproveFixture,
  REFUSAL_PATTERNS: REFUSAL_PATTERNS,
  /* session_state */
  UnifiedSession: UnifiedSession,
  SessionStore: SessionStore,
  EntityGraph: EntityGraph,
  snapshotEngine: snapshotEngine,
  applySnapshot: applySnapshot,
  sessionPathFor: sessionPathFor,
  sessionLegacyPathFor: sessionLegacyPathFor,
  /* utils (parity/testing) */
  crc32: crc32,
  sha256Hex: sha256Hex,
  normalizeQ: normalizeQ,
};
global.StanPressAIExtra = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
