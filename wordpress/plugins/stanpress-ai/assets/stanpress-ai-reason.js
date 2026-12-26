/**
 * Orion-Synthexis reasoning module (lazy-loaded) by STANBEYOND.
 *
 * Faithful JS ports of Synthexis KeimKern Studio (MIT) mechanisms:
 * math (pseudo_math2.rs, all 23 handlers), sketches (pseudo_sweep_ml.rs),
 * Dung/d-separation/Nash/Shapley (pseudo_sweep_reason.rs), exact
 * Bayes (pseudo_bayes.rs), CSP AC-3+MRV (pseudo_csp.rs), graph
 * Dijkstra/PageRank/SCC (pseudo_sweep_reason.rs, pseudo_more_ml.rs),
 * Gated DeltaNet state step (gated_delta.rs), ROSA suffix-automaton
 * indices (rosa.rs), State Matrix + SuLoRA forwards
 * (state_matrix.rs, sulora.rs), Rule-110 reservoir (reservoir.rs).
 * The Chimera mixer forwards here are Rust-parity reference
 * implementations (library-only, FD-checked with ml.js backward
 * passes); the production composed Chimera layer that runs on
 * every answer is in stanpress-ai.js core (ChimeraLayer).
 * See docs/stanpress-ai-port.md for the full inventory/status.
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 */
(function (global) {
	'use strict';

	/* ---------------------------------------------------------- math */
	/* pseudo_math2.rs: all 23 handlers, conservative decline. */

	function fmtNum(v) {
		if (!isFinite(v)) return null;
		if (Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) < 1e15) return String(Math.round(v));
		return String(parseFloat(v.toFixed(6)));
	}
	var WORD_NUM = { zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7,
		eight:8, nine:9, ten:10, eleven:11, twelve:12, half:0.5, quarter:0.25,
		third:1/3, thirds:1/3, fourth:0.25, fourths:0.25, fifth:0.2, fifths:0.2,
		sixth:1/6, eighth:0.125, tenth:0.1 };
	function numVal(tok) {
		if (tok == null) return null;
		tok = String(tok).replace(/,/g, '').replace(/\$$/, '');
		if (/^-?\d+(\.\d+)?$/.test(tok)) return parseFloat(tok);
		if (/^-?\d+\/\d+$/.test(tok)) {
			var p = tok.split('/');
			return parseInt(p[0], 10) / parseInt(p[1], 10);
		}
		return WORD_NUM[tok.toLowerCase()] != null ? WORD_NUM[tok.toLowerCase()] : null;
	}
	function factorial(n) { var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
	function choose(n, k) {
		if (k < 0 || k > n) return 0;
		k = Math.min(k, n - k);
		var r = 1;
		for (var i = 0; i < k; i++) r = r * (n - i) / (i + 1);
		return Math.round(r);
	}
	function evalExpr(expr) {
		// Safe recursive-descent arithmetic (+ - * / % ^ parens), no eval().
		var s = String(expr).replace(/\s+/g, '');
		if (!/^[-+*/%^().\d]+$/.test(s) || !/\d/.test(s)) return null;
		var pos = 0;
		function peek() { return s[pos]; }
		function parseAdd() {
			var v = parseMul();
			while (peek() === '+' || peek() === '-') {
				var op = s[pos++];
				var r = parseMul();
				v = op === '+' ? v + r : v - r;
			}
			return v;
		}
		function parseMul() {
			var v = parsePow();
			while (peek() === '*' || peek() === '/' || peek() === '%') {
				var op = s[pos++];
				var r = parsePow();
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
			if (peek() === '(') { pos++; var v = parseAdd(); if (peek() === ')') pos++; return v; }
			if (peek() === '-') { pos++; return -parseAtom(); }
			if (peek() === '+') { pos++; return parseAtom(); }
			var m = s.slice(pos).match(/^\d+(\.\d+)?/);
			if (!m) { pos = s.length; return NaN; }
			pos += m[0].length;
			return parseFloat(m[0]);
		}
		var value = parseAdd();
		return pos === s.length && isFinite(value) ? value : null;
	}

	var UNITS = { // to base: m, kg, s, L
		km: ['m', 1000], m: ['m', 1], cm: ['m', 0.01], mm: ['m', 0.001],
		mi: ['m', 1609.344], ft: ['m', 0.3048], in: ['m', 0.0254],
		kg: ['kg', 1], g: ['kg', 0.001], lb: ['kg', 0.45359237],
		h: ['s', 3600], hour: ['s', 3600], hours: ['s', 3600],
		min: ['s', 60], minute: ['s', 60], minutes: ['s', 60], s: ['s', 1],
		l: ['L', 1], ml: ['L', 0.001], dozen: ['count', 12],
	};

/* pseudo_math2.rs numeric_target2: all 23 handlers, Rust order
   (pseudo_math2.rs:32-55): linear_system, polynomial_equation,
   exponents_logs, probability_combinatorics, sequences, geometry,
   unit_conversion, remainder_divisibility, mixture, interest, age,
   consecutive_integers, sum_difference, ratio, percent, fraction,
   work_rates, distance_rate_time, change_remainder, statistics,
   verbal_algebra, each_per_totals, arithmetic_expression.
   Conservative: decline (null) rather than guess. */
function m2Normalize(q){
 let s=String(q||'').toLowerCase();
 const reps=[['×','*'],['·','*'],['÷','/'],['−','-'],['–','-'],['—','-'],
  ['²','^2'],['³','^3'],['π',' pi '],['√',' sqrt '],['≤','<='],['≥','>='],
  ['’',"'"],['£',' $ '],['€',' $ ']];
 for(const [a,b] of reps)s=s.split(a).join(b);
 s=s.replace(/([a-z])-([a-z])/g,'$1 $2');
 const ones={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,
  eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,
  fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
 const tens={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,
  eighty:80,ninety:90};
 const ord={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,
  eighth:8,ninth:9,tenth:10,eleventh:11,twelfth:12};
 s=s.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(one|two|three|four|five|six|seven|eight|nine)\b/g,
  (m,a,b)=>String(tens[a]+ones[b]));
 s=s.replace(/\b(one|two|three|four|five|six|seven|eight|nine)\s+hundred(?:\s+(?:and\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety))?\b/g,
  (m,a,b)=>String(ones[a]*100+(b?(isNaN(+b)?(ones[b]||tens[b]||0):+b):0)));
 s=s.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b(?!\s+(?:halves|half|thirds|quarters|fourths|fifths|sixths|sevenths|eighths|ninths|tenths)\b)/g,
  m=>String(ones[m]!=null?ones[m]:tens[m]));
 s=s.replace(/\b(third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\s+(term)\b/g,
  (m,a)=>ord[a]+'th term');
 return s.trim();}
const M2N='(-?\\d[\\d,]*(?:\\.\\d+)?(?:/\\d+)?)';
function m2n(t){if(t==null)return null;t=String(t).replace(/,/g,'');
 if(t.includes('/')){const p=t.split('/');return +p[0]/+p[1];}return +t;}
function m2nums(s){return (String(s).match(/-?\d[\d,]*(?:\.\d+)?/g)||[])
 .map(x=>+x.replace(/,/g,''));}
function m2fact(n){if(n<0||n>170||Math.floor(n)!==n)return null;
 let r=1;for(let i=2;i<=n;i++)r*=i;return r;}
function m2choose(n,k){if(k<0||k>n||Math.floor(n)!==n||Math.floor(k)!==k)
  return null;k=Math.min(k,n-k);let r=1;
 for(let i=0;i<k;i++)r=r*(n-i)/(i+1);return Math.round(r);}
function m2Eval(expr){const s=String(expr).replace(/\s+/g,'');
 if(!/^[-+*/%^().\d]+$/.test(s)||!/\d/.test(s))return null;let pos=0;
 function add(){let v=mul();while(s[pos]==='+'||s[pos]==='-'){
  const op=s[pos++],r=mul();v=op==='+'?v+r:v-r;}return v;}
 function mul(){let v=pow();while(s[pos]==='*'||s[pos]==='/'||s[pos]==='%'){
  const op=s[pos++],r=pow();v=op==='*'?v*r:op==='/'?v/r:v%r;}return v;}
 function pow(){let v=atom();if(s[pos]==='^'){pos++;v=Math.pow(v,pow());}
  return v;}
 function atom(){if(s[pos]==='('){pos++;const v=add();
   if(s[pos]===')')pos++;else return NaN;return v;}
  if(s[pos]==='-'){pos++;return -atom();}
  if(s[pos]==='+'){pos++;return atom();}
  const m=s.slice(pos).match(/^\d+(?:\.\d+)?/);if(!m)return NaN;
  pos+=m[0].length;return +m[0];}
 const v=add();return pos===s.length&&isFinite(v)?v:null;}
/* Linear polynomial in x (degree<=1) for equation solving. */
function m2Poly(src){const s=String(src).replace(/\s+/g,'');let pos=0;
 function add(){let v=mul();while(s[pos]==='+'||s[pos]==='-'){
  const op=s[pos++],r=mul();if(!v||!r)return null;
  v={a:v.a+(op==='+'?r.a:-r.a),b:v.b+(op==='+'?r.b:-r.b)};}return v;}
 function mul(){let v=atom();
  while(s[pos]==='*'||s[pos]==='/'||s[pos]==='('||s[pos]==='x'){
   let op='*';if(s[pos]==='*'||s[pos]==='/')op=s[pos++];
   const r=atom();if(!v||!r)return null;
   if(op==='/'){if(r.a!==0||r.b===0)return null;
    v={a:v.a/r.b,b:v.b/r.b};}
   else{if(v.a!==0&&r.a!==0)return null;
    v={a:v.a*r.b+r.a*v.b,b:v.b*r.b};}}return v;}
 function atom(){if(s[pos]==='('){pos++;const v=add();
   if(s[pos]!==')')return null;pos++;return v;}
  if(s[pos]==='-'){pos++;const v=atom();
   return v?{a:-v.a,b:-v.b}:null;}
  if(s[pos]==='+'){pos++;return atom();}
  if(s[pos]==='x'){pos++;return{a:1,b:0};}
  const m=s.slice(pos).match(/^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?/);
  if(!m)return null;pos+=m[0].length;return{a:0,b:m2n(m[0])};}
 const v=add();return v&&pos===s.length?v:null;}

function numericTarget2Full(question){
 const s=m2Normalize(question).replace(/[?.]+$/,'');if(!s)return null;
 let m;const N=M2N;
 const handlers=[
 /* 1 linear_system */
 ()=>{const eqs=[...s.matchAll(/([+-]?\d*(?:\.\d+)?)\s*x\s*([+-])\s*(\d*(?:\.\d+)?)\s*y\s*=\s*(-?\d+(?:\.\d+)?)/g)];
  if(eqs.length>=2){const rows=eqs.slice(0,2).map(e=>[
    e[1]===''||e[1]==='+'?1:e[1]==='-'?-1:+e[1],
    (e[2]==='-'?-1:1)*(e[3]===''?1:+e[3]),+e[4]]);
   const det=rows[0][0]*rows[1][1]-rows[1][0]*rows[0][1];
   if(!det)return null;
   const x=(rows[0][2]*rows[1][1]-rows[1][2]*rows[0][1])/det;
   const y=(rows[0][0]*rows[1][2]-rows[1][0]*rows[0][2])/det;
   if(/\blarger\b|\bgreater\b/.test(s))return Math.max(x,y);
   if(/\bsmaller\b|\blesser\b/.test(s))return Math.min(x,y);
   if(/\bfind y\b|\bwhat is y\b|\bsolve for y\b/.test(s))return y;
   return x;}
  return null;},
 /* 2 polynomial_equation */
 ()=>{if((m=s.match(new RegExp('([+-]?\\d*(?:\\.\\d+)?)\\s*x\\^2\\s*([+-]\\s*\\d*(?:\\.\\d+)?)?\\s*x?\\s*([+-]\\s*\\d+(?:\\.\\d+)?)?\\s*(?:=\\s*0)?')))&&s.includes('x^2')){
   const a=m[1]===''||m[1]==='+'?1:m[1]==='-'?-1:+m[1];
   const b=m[2]?+(m[2].replace(/\s/g,'')===''||m[2].replace(/\s/g,'')==='+'?1:
     m[2].replace(/\s/g,'')==='-'?-1:m[2].replace(/\s/g,'')):0;
   const c=m[3]?+m[3].replace(/\s/g,''):0;
   if(/discriminant/.test(s))return b*b-4*a*c;
   if(/sum of (?:the )?roots/.test(s))return -b/a;
   if(/product of (?:the )?roots/.test(s))return c/a;
   if(!s.includes('='))return null;
   const disc=b*b-4*a*c;if(disc<0)return null;
   const r1=(-b-Math.sqrt(disc))/(2*a),r2=(-b+Math.sqrt(disc))/(2*a);
   if(/larger|greater|bigger/.test(s))return Math.max(r1,r2);
   if(/smaller|lesser|least/.test(s))return Math.min(r1,r2);
   if(Math.abs(r1-r2)<1e-12)return r1;
   return null;} /* ambiguous two roots: decline (Rust) */
  if(s.includes('x')&&s.includes('=')&&!s.includes('^')&&/^(solve|find)\b|for x/.test(s)){
   const parts=s.replace(/^(solve|find)\s+/,'').replace(/\s+for x\.?$/,'')
    .split('=');
   if(parts.length===2){const l=m2Poly(parts[0].replace(/[^0-9x+\-*/(). ]/g,'')),
     r=m2Poly(parts[1].replace(/[^0-9x+\-*/(). ]/g,''));
    if(l&&r&&(l.a-r.a)!==0)return (r.b-l.b)/(l.a-r.a);}}
  return null;},
 /* 3 exponents_logs */
 ()=>{if((m=s.match(new RegExp('log\\s+base\\s+'+N+'\\s+of\\s+'+N)))||
      (m=s.match(new RegExp('log_\\{?'+N+'\\}?\\s*\\(?\\s*'+N))))
   return Math.log(m2n(m[2]))/Math.log(m2n(m[1]));
  if((m=s.match(new RegExp('\\bln\\s*\\(?\\s*'+N))))return Math.log(m2n(m[1]));
  if((m=s.match(new RegExp('\\blog\\s*\\(\\s*'+N+'\\s*\\)'))))
   return Math.log10(m2n(m[1]));
  if((m=s.match(new RegExp('square root of\\s+'+N)))||
     (m=s.match(new RegExp('sqrt\\s*\\(?\\s*'+N))))return Math.sqrt(m2n(m[1]));
  if((m=s.match(new RegExp('cube root of\\s+'+N))))return Math.cbrt(m2n(m[1]));
  if((m=s.match(new RegExp(N+'\\s*\\^\\s*x\\s*=\\s*'+N))))
   return Math.log(m2n(m[2]))/Math.log(m2n(m[1]));
  if((m=s.match(new RegExp(N+'\\s+to the power of\\s+'+N))))
   return Math.pow(m2n(m[1]),m2n(m[2]));
  if((m=s.match(new RegExp(N+'\\s+squared\\b'))))return m2n(m[1])**2;
  if((m=s.match(new RegExp(N+'\\s+cubed\\b'))))return m2n(m[1])**3;
  if((m=s.match(new RegExp(N+'\\s*\\^\\s*(-?\\d+(?:\\.\\d+)?)')))&&
     /what|calculate|evaluate|value|solve|find|=/.test(s))
   return Math.pow(m2n(m[1]),+m[2]);
  return null;},
 /* 4 probability_combinatorics */
 ()=>{if((m=s.match(new RegExp(N+'\\s+choose\\s+'+N)))||
      (m=(m=s.match(new RegExp('choose\\s+'+N+'\\s+(?:from|out of)\\s+'+N)))?[null,m[2],m[1]]:null)||
      (m=(m=s.match(new RegExp('committee of\\s+'+N+'[^.]*chosen from\\s+'+N)))?[null,m[2],m[1]]:null)||
      (m=s.match(/c\((\d+),\s*(\d+)\)/)))
   return m2choose(m2n(m[1]),m2n(m[2]));
  if((m=s.match(new RegExp('permutations?[^0-9]*of\\s+'+N+'[^.]*taken\\s+'+N)))||
     (m=s.match(/p\((\d+),\s*(\d+)\)/))){
   const n=m2n(m[1]),k=m2n(m[2]);
   return m2fact(n)!=null&&m2fact(n-k)?m2fact(n)/m2fact(n-k):null;}
  if((m=s.match(new RegExp('factorial of\\s+'+N)))||
     (m=s.match(/(\d+)!/)))return m2fact(m2n(m[1]));
  if((m=s.match(new RegExp('ways can\\s+'+N+'\\s+\\w+ be arranged'))) ||
     (m=s.match(new RegExp('arrange\\s+'+N+'\\s+\\w+'))))
   return m2fact(m2n(m[1]));
  if(/probability/.test(s)){
   const colors=[...s.matchAll(/(\d+(?:\.\d+)?)\s+(red|blue|green|yellow|black|white|orange|purple|pink|brown)\b/g)];
   if(colors.length>=2){const asked=s.match(/drawing an?\s+(red|blue|green|yellow|black|white|orange|purple|pink|brown)/);
    if(asked){const total=colors.reduce((a,c)=>a+ +c[1],0);
     const hit=colors.find(c=>c[2]===asked[1]);
     if(hit&&total)return +hit[1]/total;}}
   if((m=s.match(/(?:two|2) dice[^.]*sum (?:of )?(\d+)|sum (?:of )?(\d+)[^.]*two dice|rolling[^.]*sum (?:of )?(\d+)/))){
    const target=+(m[1]||m[2]||m[3]);let fav=0;
    for(let i=1;i<=6;i++)for(let j=1;j<=6;j++)if(i+j===target)fav++;
    return fav/36;}
   if(/ace/.test(s)&&/deck|card/.test(s))return 4/52;
   if(/die|dice/.test(s)){
    if(/even/.test(s))return 0.5;if(/odd/.test(s))return 0.5;
    if((m=s.match(/rolling an?\s+(\d)/)))return 1/6;}
   if(/coin|heads|tails/.test(s)){
    if(/twice|two flips|both/.test(s))return 0.25;
    return 0.5;}}
  return null;},
 /* 5 sequences */
 ()=>{if((m=s.match(new RegExp('arithmetic sequence[^.]*first term\\s+'+N+'[^.]*common difference\\s+'+N+'[\\s\\S]*?(\\d+)(?:st|nd|rd|th) term'))))
   return m2n(m[1])+(+m[3]-1)*m2n(m[2]);
  if((m=s.match(new RegExp('geometric sequence[^.]*first term\\s+'+N+'[^.]*common ratio\\s+'+N+'[\\s\\S]*?(\\d+)(?:st|nd|rd|th) term'))))
   return m2n(m[1])*Math.pow(m2n(m[2]),+m[3]-1);
  if((m=s.match(new RegExp('a1\\s*=\\s*'+N+'[,\\s]+d\\s*=\\s*'+N+'[,\\s]+n\\s*=\\s*(\\d+)'))))
   return m2n(m[1])+(+m[3]-1)*m2n(m[2]);
  if((m=s.match(new RegExp('a1\\s*=\\s*'+N+'[,\\s]+r\\s*=\\s*'+N+'[,\\s]+n\\s*=\\s*(\\d+)'))))
   return m2n(m[1])*Math.pow(m2n(m[2]),+m[3]-1);
  if((m=s.match(/sum of (?:the )?(?:integers|numbers) from\s+(-?\d+)\s+to\s+(-?\d+)/))||
     (m=s.match(/sum\s+(?:of\s+)?(?:numbers\s+)?(-?\d+)\s*(?:to|\.\.)\s*(-?\d+)/))){
   const a=+m[1],b=+m[2],n=b-a+1;return n*(a+b)/2;}
  if((m=s.match(/sum of the first\s+(\d+)\s+(positive integers|integers|numbers|even numbers|odd numbers)/))){
   const n=+m[1];
   if(/even/.test(m[2]))return n*(n+1);
   if(/odd/.test(m[2]))return n*n;
   return n*(n+1)/2;}
  if((m=s.match(/next (?:term|number)[^.]*?(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){2,})/))){
   const xs=m[1].split(',').map(x=>+x),d=xs[1]-xs[0];
   if(xs.every((v,i)=>i===0||Math.abs(v-xs[i-1]-d)<1e-9))
    return xs[xs.length-1]+d;
   if(xs[0]!==0){const r=xs[1]/xs[0];
    if(xs.every((v,i)=>i===0||Math.abs(v/xs[i-1]-r)<1e-9))
     return xs[xs.length-1]*r;}}
  return null;},
 /* 6 geometry */
 ()=>{const piCoeff=/in terms of pi/.test(s)?1:Math.PI;
  if((m=s.match(new RegExp('supplement of an?\\s+'+N))))return 180-m2n(m[1]);
  if((m=s.match(new RegExp('complement of an?\\s+'+N))))return 90-m2n(m[1]);
  const sides={triangle:3,quadrilateral:4,pentagon:5,hexagon:6,heptagon:7,
   octagon:8,nonagon:9,decagon:10};
  if((m=s.match(/(triangle|quadrilateral|pentagon|hexagon|heptagon|octagon|nonagon|decagon)/))&&
     /interior angle/.test(s)){
   const n=sides[m[1]],sum=(n-2)*180;
   return /each|one interior|an interior/.test(s)?sum/n:sum;}
  if((m=s.match(/regular polygon with\s+(\d+)\s+sides/))&&/interior angle/.test(s)){
   const n=+m[1];return /sum/.test(s)?(n-2)*180:(n-2)*180/n;}
  if((m=s.match(new RegExp('circle[^.]*radius\\s+'+N)))||
     (m=s.match(new RegExp('radius\\s+'+N+'[^.]*circle')))){
   const r=m2n(m[1]);
   if(/circumference/.test(s))return 2*piCoeff*r;
   if(/area/.test(s))return piCoeff*r*r;}
  if((m=s.match(new RegExp('circle[^.]*diameter\\s+'+N)))){
   const r=m2n(m[1])/2;
   if(/circumference/.test(s))return 2*piCoeff*r;
   if(/area/.test(s))return piCoeff*r*r;}
  if((m=s.match(new RegExp('cylinder[^.]*radius\\s+'+N+'[^.]*height\\s+'+N)))){
   if(/volume/.test(s))return piCoeff*m2n(m[1])**2*m2n(m[2]);}
  if((m=s.match(new RegExp('sphere[^.]*radius\\s+'+N)))){
   if(/volume/.test(s))return 4/3*piCoeff*m2n(m[1])**3;
   if(/surface/.test(s))return 4*piCoeff*m2n(m[1])**2;}
  if((m=s.match(new RegExp('rectangle[^.]*length\\s+'+N+'[^.]*width\\s+'+N)))||
     (m=s.match(new RegExp('rectangle[^.]*'+N+'[^.]*?'+N)))){
   const a=m2n(m[1]),b=m2n(m[2]);
   if(/perimeter/.test(s))return 2*(a+b);
   if(/area/.test(s))return a*b;}
  if((m=s.match(new RegExp('square[^.]*side\\s+'+N)))){
   const a=m2n(m[1]);
   if(/perimeter/.test(s))return 4*a;
   if(/area/.test(s))return a*a;}
  if((m=s.match(new RegExp('triangle[^.]*base\\s+'+N+'[^.]*height\\s+'+N)))){
   if(/area/.test(s))return 0.5*m2n(m[1])*m2n(m[2]);}
  if((m=s.match(new RegExp('legs? of\\s+'+N+'\\s+and\\s+'+N)))&&/hypotenuse/.test(s))
   return Math.hypot(m2n(m[1]),m2n(m[2]));
  if((m=s.match(new RegExp('cube[^.]*side\\s+'+N)))){
   const a=m2n(m[1]);
   if(/surface/.test(s))return 6*a*a;
   if(/volume/.test(s))return a**3;}
  if((m=s.match(new RegExp('box[^.]*length\\s+'+N+'[^.]*width\\s+'+N+'[^.]*height\\s+'+N)))){
   if(/volume/.test(s))return m2n(m[1])*m2n(m[2])*m2n(m[3]);}
  return null;},
 /* 7 unit_conversion */
 ()=>{if((m=s.match(new RegExp(N+'\\s*(?:degrees?\\s*)?c(?:elsius)?\\b[^.]*?(?:to|in)\\s*(?:degrees?\\s*)?f'))))
   return m2n(m[1])*9/5+32;
  if((m=s.match(new RegExp(N+'\\s*(?:degrees?\\s*)?f(?:ahrenheit)?\\b[^.]*?(?:to|in)\\s*(?:degrees?\\s*)?c'))))
   return (m2n(m[1])-32)*5/9;
  const U={km:['m',1000],kilometer:['m',1000],kilometers:['m',1000],
   m:['m',1],meter:['m',1],meters:['m',1],metre:['m',1],metres:['m',1],
   cm:['m',0.01],centimeter:['m',0.01],centimeters:['m',0.01],
   mm:['m',0.001],millimeter:['m',0.001],millimeters:['m',0.001],
   mi:['m',1609.344],mile:['m',1609.344],miles:['m',1609.344],
   ft:['m',0.3048],foot:['m',0.3048],feet:['m',0.3048],
   in:['m',0.0254],inch:['m',0.0254],inches:['m',0.0254],
   yard:['m',0.9144],yards:['m',0.9144],yd:['m',0.9144],
   kg:['kg',1],kilogram:['kg',1],kilograms:['kg',1],
   g:['kg',0.001],gram:['kg',0.001],grams:['kg',0.001],
   lb:['kg',0.45359237],lbs:['kg',0.45359237],pound:['kg',0.45359237],
   pounds:['kg',0.45359237],ounce:['kg',0.028349523125],
   ounces:['kg',0.028349523125],oz:['kg',0.028349523125],
   h:['s',3600],hour:['s',3600],hours:['s',3600],hr:['s',3600],
   min:['s',60],minute:['s',60],minutes:['s',60],
   s:['s',1],second:['s',1],seconds:['s',1],sec:['s',1],
   day:['s',86400],days:['s',86400],week:['s',604800],weeks:['s',604800],
   l:['L',1],liter:['L',1],liters:['L',1],litre:['L',1],litres:['L',1],
   ml:['L',0.001],milliliter:['L',0.001],milliliters:['L',0.001],
   gallon:['L',3.785411784],gallons:['L',3.785411784],
   cent:['$',0.01],cents:['$',0.01],dollar:['$',1],dollars:['$',1],
   dozen:['count',12],egg:['count',1],eggs:['count',1],
   item:['count',1],items:['count',1]};
  const conv=(v,from,to)=>U[from]&&U[to]&&U[from][0]===U[to][0]
   ?v*U[from][1]/U[to][1]:null;
  if((m=s.match(new RegExp('how many\\s+([a-z]+)\\s+(?:are\\s+)?in\\s+'+N+'\\s*([a-z]+)'))))
   return conv(m2n(m[2]),m[3],m[1]);
  if((m=s.match(new RegExp('(?:convert\\s+)?'+N+'\\s*([a-z]+)\\s+(?:in|to)\\s+([a-z]+)'))))
   return conv(m2n(m[1]),m[2],m[3]);
  return null;},
 /* 8 remainder_divisibility */
 ()=>{if((m=s.match(new RegExp('remainder when\\s+'+N+'\\s+is divided by\\s+'+N)))||
     (m=s.match(new RegExp(N+'\\s*(?:mod|%)\\s*'+N))))
   return m2n(m[1])%m2n(m[2]);
  if((m=s.match(new RegExp('(?:gcd|greatest common (?:divisor|factor))[^0-9]*'+N+'\\s+and\\s+'+N)))){
   let a=Math.abs(m2n(m[1])),b=Math.abs(m2n(m[2]));
   while(b)[a,b]=[b,a%b];return a;}
  if((m=s.match(new RegExp('(?:lcm|least common multiple)[^0-9]*'+N+'\\s+and\\s+'+N)))){
   let a=m2n(m[1]),b=m2n(m[2]),x=a,y=b;while(y)[x,y]=[y,x%y];
   return a*b/x;}
  if((m=s.match(new RegExp(N+'\\s+\\w+ are packed in boxes of\\s+'+N)))){
   if(/left over|remaining|remainder/.test(s))return m2n(m[1])%m2n(m[2]);
   if(/full boxes|how many boxes/.test(s))
    return Math.floor(m2n(m[1])/m2n(m[2]));}
  if((m=s.match(new RegExp('how many numbers between\\s+'+N+'\\s+and\\s+'+N+'\\s+are divisible by\\s+'+N)))){
   const a=m2n(m[1]),b=m2n(m[2]),d=m2n(m[3]);
   return Math.floor(b/d)-Math.floor((a-1)/d);}
  if((m=s.match(new RegExp('how many factors does\\s+'+N+'\\s+have')))){
   const n=m2n(m[1]);let c=0;
   for(let i=1;i<=n;i++)if(n%i===0)c++;return c;}
  if((m=s.match(/sum of the digits of\s+(\d+)/)))
   return m[1].split('').reduce((a,c)=>a+ +c,0);
  return null;},
 /* 9 mixture */
 ()=>{if(!/solution|mixture|concentration/.test(s))return null;
  if((m=s.match(new RegExp('how many liters of an?\\s+'+N+'%\\s*solution must be added to\\s+'+N+'\\s*liters of an?\\s+'+N+'%[^.]*to get an?\\s+'+N+'%')))){
   const p1=m2n(m[1]),v2=m2n(m[2]),p2=m2n(m[3]),pt=m2n(m[4]);
   return v2*(p2-pt)/(pt-p1);}
  if((m=s.match(new RegExp('water is added to\\s+'+N+'\\s*liters of an?\\s+'+N+'%[^.]*to get an?\\s+'+N+'%')))){
   const v=m2n(m[1]),p=m2n(m[2]),pt=m2n(m[3]);
   return v*p/pt-v;}
  if((m=s.match(new RegExp(N+'\\s*(?:liters?|l|kg|ml)\\s+of an?\\s+'+N+'%[^.]*?'+N+'\\s*(?:liters?|l|kg|ml)\\s+of an?\\s+'+N+'%')))){
   const v1=m2n(m[1]),p1=m2n(m[2]),v2=m2n(m[3]),p2=m2n(m[4]);
   return (v1*p1+v2*p2)/(v1+v2);}
  return null;},
 /* 10 interest */
 ()=>{if(!/interest|invested|compounded/.test(s))return null;
  const pct=s.match(new RegExp(N+'\\s*%'));
  const years=s.match(new RegExp(N+'\\s*years'));
  const nums=m2nums(s).filter(v=>!(pct&&v===m2n(pct[1]))&&
   !(years&&v===m2n(years[1])));
  if(!pct||!years||!nums.length)return null;
  const principal=nums[0],rate=m2n(pct[1])/100,t=m2n(years[1]);
  if(/compound/.test(s)){
   const total=principal*Math.pow(1+rate,t);
   return /interest (?:is )?earned|how much interest/.test(s)
    ?total-principal:total;}
  const interest=principal*rate*t;
  return /total|amount/.test(s)&&!/how much interest|interest earned/.test(s)
   ?principal+interest:interest;},
 /* 11 age */
 ()=>{if(!/\bold\b|\bage\b|\bages\b|twice[\s\S]*sum|sum[\s\S]*twice/.test(s))return null;
  const mult=/twice as old|double[^.]*old|\btwice\b/.test(s)?2:
   /three times as old|thrice as old/.test(s)?3:
   (m=s.match(new RegExp(N+'\\s+times as old')))?m2n(m[1]):
   (m=s.match(new RegExp(N+'\\s+times older')))?m2n(m[1]):null;
  const olderWords=['father','mother','parent','grandfather','grandmother',
   'grandpa','grandma','older','elder','man','woman'];
  const youngerWords=['son','daughter','child','younger','boy','girl','kid',
   'baby','brother','sister'];
  const question=s.split('.').pop();
  const askedSide=()=>{const rel=s.indexOf('as old as');
   if(rel>=0){const before=s.slice(0,rel).split(/\s+/).filter(Boolean);
    const subj=[...before].reverse().find(w=>/^[a-z]+$/.test(w)&&
     !['is','was','will','be','twice','times','as','old'].includes(w)&&
     isNaN(+w));
    const obj=s.slice(rel+9).split(/\s+/).find(w=>/^[a-z]+$/.test(w));
    if(subj&&obj&&subj!==obj){
     if(new RegExp('\\b'+subj+'\\b').test(question))return true;
     if(new RegExp('\\b'+obj+'\\b').test(question))return false;}}
   const rel2=s.indexOf('older than');
   if(rel2>=0){const before=s.slice(0,rel2).split(/\s+/).filter(Boolean);
    const subj=[...before].reverse().find(w=>/^[a-z]+$/.test(w)&&
     !['is','was','years','year','older','than'].includes(w)&&isNaN(+w));
    const obj=s.slice(rel2+10).split(/\s+/).find(w=>/^[a-z]+$/.test(w)&&
     !['his','her','their','the','a','an'].includes(w));
    if(subj&&obj&&subj!==obj){
     if(new RegExp('\\b'+subj+'\\b').test(question))return true;
     if(new RegExp('\\b'+obj+'\\b').test(question))return false;}}
   const rel3=s.match(/\b(\w+) is (?:twice|\d+ times) (?:as old as )?(\w+)\b/);
   if(rel3&&rel3[1]!==rel3[2]){
    if(new RegExp('\\b'+rel3[1]+'\\b').test(question))return true;
    if(new RegExp('\\b'+rel3[2]+'\\b').test(question))return false;}
   if(olderWords.some(w=>new RegExp('\\b'+w+'\\b').test(question)))
    return true;
   if(youngerWords.some(w=>new RegExp('\\b'+w+'\\b').test(question)))
    return false;
   return null;};
  const ns=m2nums(s);
  if(mult!=null){
   const shiftM=s.match(new RegExp('(?:in|after)\\s+'+N+'\\s+years'))||
    s.match(new RegExp(N+'\\s+years ago'));
   if(shiftM){const t=m2n(shiftM[1]);
    const others=ns.filter(v=>Math.abs(v-t)>1e-12&&Math.abs(v-mult)>1e-12);
    if(others.length===1&&mult>1){const olderNow=others[0];
     const youngerNow=/years ago/.test(s)?(olderNow-t)/mult+t
      :(olderNow+t)/mult-t;
     if(youngerNow>=0)return askedSide()===true?olderNow:youngerNow;
     return null;}}
   if(/sum|together|combined|total/.test(s)){
    const sums=ns.filter(v=>Math.abs(v-mult)>1e-12);
    if(sums.length===1){const younger=sums[0]/(mult+1),older=mult*younger;
     const side=askedSide();
     return side===true?older:side===false?younger:null;}}
   if(/difference/.test(s)&&mult>1){
    const diffs=ns.filter(v=>Math.abs(v-mult)>1e-12);
    if(diffs.length===1){const younger=diffs[0]/(mult-1),older=mult*younger;
     const side=askedSide();
     return side===true?older:side===false?younger:null;}}
   const others=ns.filter(v=>Math.abs(v-mult)>1e-12);
   if(others.length===1&&!/sum|together|difference/.test(s))
    return mult*others[0];}
  const gapM=s.match(new RegExp(N+'\\s+years? older than'))||
   s.match(new RegExp(N+'\\s+years? younger than'));
  if(gapM){const d=m2n(gapM[1]);
   if(/sum|together|combined|total/.test(s)){
    const sums=ns.filter(v=>Math.abs(v-d)>1e-12);
    if(sums.length===1){const older=(sums[0]+d)/2,younger=(sums[0]-d)/2;
     if(younger<0)return null;
     const side=askedSide();
     return side===true?older:side===false?younger:null;}}
   const others=ns.filter(v=>Math.abs(v-d)>1e-12);
   if(others.length===1){
    if(/older than/.test(s))return others[0]+d;
    if(/younger than/.test(s))return others[0]-d;}}
  if(/ages sum|sum of their ages|together/.test(s)&&ns.length===2)
   return Math.abs(ns[0]-ns[1]);
  if(ns.length===2){const age=ns[0],shift=ns[1];
   if(/will/.test(s)&&new RegExp('in\\s+'+shift+'\\s+years').test(s))
    return age+shift;
   if(new RegExp(shift+'\\s+years ago').test(s))return age-shift;}
  return null;},
 /* 12 consecutive_integers */
 ()=>{if(!/consecutive/.test(s))return null;
  const step=/\beven\b|\bodd\b/.test(s)?2:1;
  const countM=s.match(new RegExp(N+'\\s+consecutive'));
  if(!countM)return null;const count=m2n(countM[1]);
  if(Math.floor(count)!==count||count<2||count>1000)return null;
  const others=m2nums(s).filter(v=>Math.abs(v-count)>1e-12);
  const question=s.split('.').pop();
  if(/product/.test(s)&&count===2&&others.length===1){
   const disc=step*step+4*others[0];if(disc<0)return null;
   const n=(-step+Math.sqrt(disc))/2;
   if(Math.abs(n-Math.round(n))>1e-9)return null;
   if(/larger|greater|bigger/.test(question))return n+step;
   if(/smaller|lesser|smallest/.test(question))return n;
   return null;}
  if(/smallest|first/.test(s)&&/sum|total/.test(question)&&others.length===1)
   return count*others[0]+step*count*(count-1)/2;
  if(/sum|add up to|total/.test(s)&&others.length===1){
   const first=(others[0]-step*count*(count-1)/2)/count;
   if(Math.abs(first-Math.round(first))>1e-9)return null;
   if(step===2){const wantEven=/\beven\b/.test(s);
    if(wantEven!==(((Math.round(first)%2)+2)%2===0))return null;}
   if(/largest|larger|greater|biggest|bigger|last/.test(question))
    return first+step*(count-1);
   if(/middle/.test(question))
    return count%2===1?first+step*(count-1)/2:null;
   if(/smallest|smaller|lesser|first|least/.test(question))return first;
   return null;}
  return null;},
 /* 13 sum_difference */
 ()=>{const question=s.split('.').pop();
  if((m=s.match(new RegExp('sum (?:to|is)\\s+'+N+'[^.]*difference is\\s+'+N)))||
     (m=s.match(new RegExp('sum[^0-9]*'+N+'[^.]*difference[^0-9]*'+N)))){
   const sum=m2n(m[1]),diff=m2n(m[2]);
   if(/larger|greater|bigger|more/.test(question))return (sum+diff)/2;
   if(/smaller|lesser|fewer|less|smallest/.test(question))
    return (sum-diff)/2;
   return null;}
  if((m=s.match(new RegExp('together\\s+(\\w+)\\s+and\\s+(\\w+)\\s+have\\s+'+N+'[\\s\\S]*?\\b(\\w+)\\s+has\\s+'+N+'\\s+more than\\s+(\\w+)')))){
   const total=m2n(m[3]),diff=m2n(m[5]),moreName=m[4];
   const larger=(total+diff)/2,smaller=(total-diff)/2;
   if(new RegExp('\\b'+moreName+'\\b').test(question))return larger;
   const other=m[6];
   if(new RegExp('\\b'+other+'\\b').test(question))return smaller;
   return null;}
  if((m=s.match(new RegExp(N+'\\s+more than[^.]*together[^0-9]*'+N)))&&
     /larger|more/.test(question))
   return (m2n(m[2])+m2n(m[1]))/2;
  return null;},
 /* 14 ratio */
 ()=>{if((m=s.match(new RegExp('ratio[^0-9]*'+N+'\\s*:\\s*'+N+'[\\s\\S]*?total[^0-9]*'+N)))||
     (m=s.match(new RegExp('ratio[^0-9]*'+N+'\\s*:\\s*'+N+'[\\s\\S]*?'+N+'\\s+\\w+ in total')))){
   const a=m2n(m[1]),b=m2n(m[2]),t=m2n(m[3]),question=s.split('.').pop();
   if(/larger|greater|bigger/.test(question))return t*Math.max(a,b)/(a+b);
   if(/smaller|lesser/.test(question))return t*Math.min(a,b)/(a+b);
   if(/second/.test(question))return t*b/(a+b);
   return t*a/(a+b);}
  return null;},
 /* 15 percent */
 ()=>{if((m=s.match(new RegExp('what percent of\\s+'+N+'\\s+is\\s+'+N))))
   return m2n(m[2])/m2n(m[1])*100;
  if((m=s.match(new RegExp(N+'\\s+is what percent of\\s+'+N))))
   return m2n(m[1])/m2n(m[2])*100;
  if((m=s.match(new RegExp('after an?\\s+'+N+'%\\s+(increase|decrease)[^.]*?(?:price is|is)\\s+\\$?'+N)))){
   const pct=m2n(m[1])/100;
   return m2n(m[3])/(m[2]==='increase'?1+pct:1-pct);}
  if((m=s.match(new RegExp(N+'%\\s+of a number is\\s+'+N))))
   return m2n(m[2])/(m2n(m[1])/100);
  if((m=s.match(new RegExp('(?:increase|increased)\\s+\\$?'+N+'\\s+by\\s+'+N+'\\s*(?:%|percent)'))))
   return m2n(m[1])*(1+m2n(m[2])/100);
  if((m=s.match(new RegExp('(?:decrease|decreased|reduce|reduced)\\s+\\$?'+N+'\\s+by\\s+'+N+'\\s*(?:%|percent)'))))
   return m2n(m[1])*(1-m2n(m[2])/100);
  if((m=s.match(new RegExp('from\\s+'+N+'\\s+to\\s+'+N)))){
   const a=m2n(m[1]),b=m2n(m[2]);
   if(/percent (?:increase|decrease|change)/.test(s))
    return /decrease/.test(s)?(a-b)/a*100:(b-a)/a*100;}
  if((m=s.match(new RegExp('\\$?'+N+'[^.]*?'+N+'\\s*%\\s*(?:off|discount)'))) ||
     (m=(m=s.match(new RegExp(N+'\\s*%\\s*(?:off|discount)[^.]*?\\$?'+N)))?[null,m[2],m[1]]:null)){
   const price=m2n(m[1]),pct=m2n(m[2])/100;
   return /discount amount|how much is the discount|save/.test(s)
    ?price*pct:price*(1-pct);}
  if((m=s.match(new RegExp('\\$?'+N+'[^.]*?(?:plus|with)\\s+'+N+'\\s*%\\s*tax'))))
   return m2n(m[1])*(1+m2n(m[2])/100);
  if((m=s.match(new RegExp(N+'\\s*%\\s+of\\s+\\$?'+N))))
   return m2n(m[1])/100*m2n(m[2]);
  return null;},
 /* 16 fraction */
 ()=>{const fracWords={half:1/2,halves:1/2,third:1/3,thirds:1/3,
   quarter:1/4,quarters:1/4,fourth:1/4,fourths:1/4,fifth:1/5,fifths:1/5,
   sixth:1/6,sixths:1/6,seventh:1/7,sevenths:1/7,eighth:1/8,eighths:1/8,
   ninth:1/9,ninths:1/9,tenth:1/10,tenths:1/10};
  const left=/left|remain/.test(s);
  if((m=s.match(new RegExp('(\\d+)\\s+(\\d+)\\/(\\d+)\\s+of\\s+'+N)))){
   const f=+m[1]+ +m[2]/+m[3];return left?(1-f)*m2n(m[4]):f*m2n(m[4]);}
  if((m=s.match(new RegExp('(\\d+)\\/(\\d+)\\s+of a number is\\s+'+N))))
   return m2n(m[3])/(+m[1]/+m[2]);
  if((m=s.match(new RegExp('(\\d+)\\/(\\d+)\\s+of\\s+'+N)))){
   const f=+m[1]/+m[2];return left?(1-f)*m2n(m[3]):f*m2n(m[3]);}
  if((m=s.match(new RegExp('(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)\\s+(halves|thirds|quarters|fourths|fifths|sixths|sevenths|eighths|ninths|tenths)\\s+of\\s+'+N)))){
   const wordNum={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,
    eight:8,nine:9,ten:10};
   const f=(wordNum[m[1]]||+m[1])*fracWords[m[2]];
   return left?(1-f)*m2n(m[3]):f*m2n(m[3]);}
  if((m=s.match(new RegExp('(?:a|an|1)\\s+(half|third|quarter|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\\s+of\\s+'+N)))||
     (m=s.match(new RegExp('\\b(half|third|quarter)\\s+of\\s+'+N)))){
   const f=fracWords[m[1]];
   return left?(1-f)*m2n(m[2]):f*m2n(m[2]);}
  return null;},
 /* 17 work_rates */
 ()=>{if((m=s.match(new RegExp('fill[^.]*?in\\s+'+N+'\\s*hours?[^.]*empty[^.]*?in\\s+'+N+'\\s*hours?')))){
   const x=m2n(m[1]),y=m2n(m[2]);return 1/(1/x-1/y);}
  if((m=s.match(new RegExp('in\\s+'+N+'\\s*hours?[\\s\\S]*?in\\s+'+N+'\\s*hours?[\\s\\S]*?together'))) ||
     (m=s.match(new RegExp(N+'\\s*hours?[\\s\\S]*?'+N+'\\s*hours?[\\s\\S]*?together')))){
   const x=m2n(m[1]),y=m2n(m[2]);
   return /empty|drain/.test(s)?1/(1/x-1/y):1/(1/x+1/y);}
  if((m=s.match(new RegExp(N+'\\s+\\w+ per hour[^.]*in\\s+'+N+'\\s*hours?'))))
   return m2n(m[1])*m2n(m[2]);
  return null;},
 /* 18 distance_rate_time */
 ()=>{const speedM=s.match(new RegExp(N+'\\s*(?:mph|km/h|kilometers per hour|miles per hour|km per hour)'));
  const timeM=s.match(new RegExp('for\\s+'+N+'\\s*(hours?|minutes?)'))||
   s.match(new RegExp(N+'\\s*(hours?|minutes?)'));
  const distM=s.match(new RegExp(N+'\\s*(?:miles|kilometers|km)\\b'));
  if((m=s.match(new RegExp(N+'\\s*(?:miles|kilometers|km) apart[^.]*toward each other at\\s+'+N+'\\s*mph and\\s+'+N+'\\s*mph'))))
   return m2n(m[1])/(m2n(m[2])+m2n(m[3]));
  if(speedM&&timeM&&/far|distance|travel|go|cover|drive|moving|train|car/.test(s)&&
     !/how long|how many hours|time/.test(s.split('.').pop())){
   const t=m2n(timeM[1])*(/minute/.test(timeM[2])?1/60:1);
   return m2n(speedM[1])*t;}
  if(distM&&speedM&&/how long|time|take|hours/.test(s))
   return m2n(distM[1])/m2n(speedM[1]);
  if((m=s.match(new RegExp('average speed[^.]*'+N+'\\s*(?:km|miles|kilometers)[^.]*'+N+'\\s*hours?'))) ||
     (m=s.match(new RegExp('travels?\\s+'+N+'\\s*(?:miles|kilometers|km) in\\s+'+N+'\\s*hours?[^.]*speed'))))
   return m2n(m[1])/m2n(m[2]);
  if(distM&&timeM&&/speed/.test(s))
   return m2n(distM[1])/(m2n(timeM[1])*(/minute/.test(timeM[2])?1/60:1));
  return null;},
 /* 19 change_remainder */
 ()=>{if((m=s.match(new RegExp('buys?\\s+'+N+'\\s+\\w+ at\\s+\\$?'+N+'\\s+each and an?\\s+\\w+ for\\s+\\$?'+N+'[\\s\\S]*?pays? with\\s+\\$?'+N)))&&/change/.test(s))
   return m2n(m[4])-m2n(m[1])*m2n(m[2])-m2n(m[3]);
  if((m=s.match(new RegExp('buys?\\s+'+N+'\\s+.*?at\\s+\\$?'+N+'\\s+each[^.]*pays?\\s+(?:with\\s+)?\\$?'+N)))&&/change/.test(s))
   return m2n(m[3])-m2n(m[1])*m2n(m[2]);
  if((m=s.match(new RegExp('costs?\\s+\\$?'+N+'[\\s\\S]*?pay with\\s+\\$?'+N)))&&/change/.test(s))
   return m2n(m[2])-m2n(m[1]);
  if((m=s.match(new RegExp('has\\s+\\$?'+N+'[^.]*buys?\\s+'+N+'\\s+\\w+ at\\s+\\$?'+N+'\\s+(?:dollars\\s+)?each')))&&/left/.test(s))
   return m2n(m[1])-m2n(m[2])*m2n(m[3]);
  if((m=s.match(new RegExp('starts with\\s+'+N+'\\s+\\w+,\\s*uses\\s+'+N+'[^,]*and\\s+'+N+'[^.]*sells the remainder for\\s+\\$?'+N+'\\s+each'))))
   return (m2n(m[1])-m2n(m[2])-m2n(m[3]))*m2n(m[4]);
  if((m=s.match(new RegExp('has\\s+'+N+'\\s+\\w+,\\s*gives away\\s+'+N+'[^.]*buys\\s+'+N+'\\s+more'))))
   return m2n(m[1])-m2n(m[2])+m2n(m[3]);
  if((m=s.match(new RegExp('needs\\s+'+N+'\\s+\\w+ and has\\s+'+N))))
   return m2n(m[1])-m2n(m[2]);
  return null;},
 /* 20 statistics */
 ()=>{if((m=s.match(/(mean|average|median|range|mode) of\s+([^?.]+)/))){
   const xs=m2nums(m[2]);if(xs.length<2)return null;
   if(m[1]==='mean'||m[1]==='average')
    return xs.reduce((a,b)=>a+b,0)/xs.length;
   if(m[1]==='median'){const sorted=xs.slice().sort((a,b)=>a-b);
    return sorted.length%2?sorted[(sorted.length-1)/2]
     :(sorted[sorted.length/2-1]+sorted[sorted.length/2])/2;}
   if(m[1]==='range')return Math.max(...xs)-Math.min(...xs);
   if(m[1]==='mode'){const counts={};let best=xs[0],bestC=0;
    xs.forEach(x=>{counts[x]=(counts[x]||0)+1;
     if(counts[x]>bestC){bestC=counts[x];best=x;}});return best;}}
  return null;},
 /* 21 verbal_algebra */
 ()=>{if((m=s.match(new RegExp('(?:twice|2 times) a number\\s+(plus|minus)\\s+'+N+'\\s+(?:is|equals)\\s+'+N)))){
   return m[1]==='plus'?(m2n(m[3])-m2n(m[2]))/2:(m2n(m[3])+m2n(m[2]))/2;}
  if((m=s.match(new RegExp(N+'\\s+times a number\\s+(plus|minus)\\s+'+N+'\\s+(?:is|equals)\\s+'+N)))){
   const k=m2n(m[1]);
   return m[2]==='plus'?(m2n(m[4])-m2n(m[3]))/k:(m2n(m[4])+m2n(m[3]))/k;}
  if((m=s.match(new RegExp('a number\\s+(plus|minus)\\s+'+N+'\\s+(?:is|equals)\\s+'+N))))
   return m[1]==='plus'?m2n(m[3])-m2n(m[2]):m2n(m[3])+m2n(m[2]);
  if((m=s.match(new RegExp('sum of\\s+'+N+'\\s+and\\s+'+N))))return m2n(m[1])+m2n(m[2]);
  if((m=s.match(new RegExp('difference (?:between|of)\\s+'+N+'\\s+and\\s+'+N))))
   return Math.abs(m2n(m[1])-m2n(m[2]));
  if((m=s.match(new RegExp('product of\\s+'+N+'\\s+and\\s+'+N))))return m2n(m[1])*m2n(m[2]);
  if((m=s.match(new RegExp('quotient of\\s+'+N+'\\s+and\\s+'+N))))return m2n(m[1])/m2n(m[2]);
  return null;},
 /* 22 each_per_totals */
 ()=>{if((m=s.match(new RegExp(N+'\\s+\\w+ are shared equally among\\s+'+N))))
   return m2n(m[1])/m2n(m[2]);
  if((m=s.match(new RegExp(N+'\\s+items? cost\\s+\\$?'+N)))&&/per item|each/.test(s))
   return m2n(m[2])/m2n(m[1]);
  if((m=s.match(new RegExp(N+'\\s+\\w+ cost\\s+\\$?'+N)))&&/each|per|one/.test(s))
   return m2n(m[2])/m2n(m[1]);
  if((m=s.match(new RegExp('each\\s+\\w+ costs?\\s+\\$?'+N+'\\s*(?:dollars)?[\\s\\S]*?\\b'+N+'\\s+\\w+'))))
   return m2n(m[1])*m2n(m[2]);
  if((m=s.match(new RegExp(N+'\\s+[a-z ]*?per\\s+\\w+[\\s\\S]*?'+N+'\\s+\\w+')))&&/total|needed|how many/.test(s))
   return m2n(m[1])*m2n(m[2]);
  if((m=s.match(new RegExp(N+'\\s+(?:boxes|bags|groups|classes|\\w+) with\\s+'+N+'\\s+\\w+ in each'))) ||
     (m=s.match(new RegExp(N+'\\s+(?:boxes|bags|groups|classes)[^.]*'+N+'\\s+(?:in each|per|each)'))))
   return m2n(m[1])*m2n(m[2]);
  if((m=s.match(new RegExp('buys?\\s+'+N+'\\s+.*?at\\s+\\$?'+N+'\\s+each')))&&/total|cost|pay/.test(s))
   return m2n(m[1])*m2n(m[2]);
  return null;},
 /* 23 arithmetic_expression */
 ()=>{const expr=s.replace(/^(what is|calculate|compute|evaluate|solve|find)\s+/,'')
   .replace(/\?+$/,'').replace(/\.$/,'').trim();
  if(/^[-+*/%^().\d\s]+$/.test(expr)&&/\d\s*[-+*/%^]\s*\d|\(/.test(expr))
   return m2Eval(expr);
  return null;},
 ];
 for(const h of handlers){const v=h();
  if(v!=null&&isFinite(v)&&Math.abs(v)<1e15){
   const r=Math.round(v);return Math.abs(v-r)<1e-9?r:v;}}
 return null;
}

	function numericTarget(question) { return numericTarget2Full(question); }

	/* -------------------------------------------------------- sketches */
	/* pseudo_sweep_ml.rs: Bloom / Count-Min / HyperLogLog / MinHash.
	 * Hash: FNV-1a 64 + splitmix finalizer via BigInt (u64 wrapping). */

	var MASK64 = (1n << 64n) - 1n;
	function hash64(str, seed) {
		var h = 0xcbf29ce484222325n ^ BigInt(seed || 0);
		var bytes = new TextEncoder().encode(String(str));
		for (var i = 0; i < bytes.length; i++) {
			h ^= BigInt(bytes[i]);
			h = (h * 0x100000001b3n) & MASK64;
		}
		h = ((h ^ (h >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
		h = ((h ^ (h >> 27n)) * 0x94d049bb133111ebn) & MASK64;
		return (h ^ (h >> 31n)) & MASK64;
	}

	function BloomFilter(m, k) {
		this.m = Math.max(64, m | 0);
		this.k = Math.max(1, k | 0);
		this.bits = new Uint8Array(Math.ceil(this.m / 8));
		this.inserted = 0;
	}
	BloomFilter.withCapacity = function (n, fpr) {
		var m = Math.ceil(-n * Math.log(fpr) / (Math.LN2 * Math.LN2));
		var k = Math.max(1, Math.round((m / n) * Math.LN2));
		return new BloomFilter(m, k);
	};
	BloomFilter.prototype.positions = function (item) {
		var h1 = hash64(item, 0);
		var h2 = hash64(item, 1) | 1n; // odd
		var out = [];
		for (var i = 0; i < this.k; i++) {
			out.push(Number((h1 + BigInt(i) * h2) % BigInt(this.m)));
		}
		return out;
	};
	BloomFilter.prototype.add = function (item) {
		var self = this;
		this.positions(item).forEach(function (p) { self.bits[p >> 3] |= 1 << (p & 7); });
		this.inserted++;
	};
	BloomFilter.prototype.mightContain = function (item) {
		var self = this;
		return this.positions(item).every(function (p) {
			return (self.bits[p >> 3] >> (p & 7)) & 1;
		});
	};
	BloomFilter.prototype.estimatedFpr = function () {
		return Math.pow(1 - Math.exp(-this.k * this.inserted / this.m), this.k);
	};

	function CountMinSketch(width, depth) {
		this.width = Math.max(16, width | 0);
		this.depth = Math.max(1, depth | 0);
		this.counters = new Uint32Array(this.width * this.depth);
		this.total = 0;
	}
	CountMinSketch.withError = function (eps, delta) {
		return new CountMinSketch(Math.ceil(Math.E / eps), Math.ceil(Math.log(1 / delta)));
	};
	CountMinSketch.prototype.cells = function (item) {
		var out = [];
		for (var row = 0; row < this.depth; row++) {
			out.push(row * this.width + Number(hash64(item, row + 7) % BigInt(this.width)));
		}
		return out;
	};
	CountMinSketch.prototype.add = function (item, count) {
		var self = this;
		this.cells(item).forEach(function (c) { self.counters[c] += count || 1; });
		this.total += count || 1;
	};
	CountMinSketch.prototype.estimate = function (item) {
		var self = this;
		return Math.min.apply(null, this.cells(item).map(function (c) { return self.counters[c]; }));
	};

	function HyperLogLog(p) {
		this.p = Math.min(18, Math.max(4, p | 0));
		this.m = 1 << this.p;
		this.registers = new Uint8Array(this.m);
	}
	HyperLogLog.prototype.add = function (item) {
		var h = hash64(item, 0);
		var idx = Number(h >> BigInt(64 - this.p));
		var rest = (h << BigInt(this.p)) & MASK64;
		var rank = 1;
		while (rank <= 64 - this.p && ((rest >> BigInt(64 - rank)) & 1n) === 0n) rank++;
		if (rank > this.registers[idx]) this.registers[idx] = rank;
	};
	HyperLogLog.prototype.estimate = function () {
		var m = this.m;
		var alpha = m === 16 ? 0.673 : m === 32 ? 0.697 : m === 64 ? 0.709
			: 0.7213 / (1 + 1.079 / m);
		var sum = 0, zeros = 0;
		for (var i = 0; i < m; i++) {
			sum += Math.pow(2, -this.registers[i]);
			if (!this.registers[i]) zeros++;
		}
		var e = alpha * m * m / sum;
		if (e <= 2.5 * m && zeros > 0) e = m * Math.log(m / zeros); // linear counting
		else if (e > Math.pow(2, 64) / 30) {
			e = -Math.pow(2, 64) * Math.log(1 - e / Math.pow(2, 64));
		}
		return e;
	};
	HyperLogLog.prototype.merge = function (other) {
		if (other.p !== this.p) throw new Error('HLL merge needs same p');
		for (var i = 0; i < this.m; i++) {
			this.registers[i] = Math.max(this.registers[i], other.registers[i]);
		}
	};

	function MinHash(numPerms) {
		this.numPerms = numPerms || 64;
		this.signature = new Array(this.numPerms).fill(null);
	}
	MinHash.prototype.add = function (item) {
		var h = hash64(item, 0);
		for (var i = 0; i < this.numPerms; i++) {
			var a = hash64('a' + i, 0) | 1n;
			var b = hash64('b' + i, 0);
			var v = (a * h + b) & MASK64;
			if (this.signature[i] === null || v < this.signature[i]) this.signature[i] = v;
		}
	};
	MinHash.prototype.jaccard = function (other) {
		var agree = 0;
		for (var i = 0; i < this.numPerms; i++) {
			if (this.signature[i] === other.signature[i]) agree++;
		}
		return agree / this.numPerms;
	};

	/* ------------------------------------------- argumentation/causal */
	/* pseudo_sweep_reason.rs: Dung grounded, d-separation, Nash, Shapley. */

	/** Dung grounded extension: args[], attacks [[from,to]]. */
	function dungGrounded(args, attacks) {
		var attackers = {};
		args.forEach(function (a) { attackers[a] = []; });
		attacks.forEach(function (pair) {
			if (attackers[pair[1]]) attackers[pair[1]].push(pair[0]);
		});
		var accepted = new Set();
		var changed = true;
		while (changed) {
			changed = false;
			args.forEach(function (a) {
				if (accepted.has(a)) return;
				var defended = attackers[a].every(function (attacker) {
					return attacks.some(function (pair) {
						return pair[1] === attacker && accepted.has(pair[0]);
					});
				});
				if (defended) { accepted.add(a); changed = true; }
			});
		}
		return args.filter(function (a) { return accepted.has(a); });
	}

	/** d-separation via ancestral moralization (pseudo_sweep_reason.rs). */
	function dSeparated(edges, x, y, given) {
		given = given || [];
		var parents = {}, children = {};
		edges.forEach(function (e) {
			(parents[e[1]] = parents[e[1]] || []).push(e[0]);
			(children[e[0]] = children[e[0]] || []).push(e[1]);
		});
		// Ancestors of {x,y} ∪ given.
		var relevant = new Set([x, y].concat(given));
		var queue = [...relevant];
		while (queue.length) {
			var node = queue.pop();
			(parents[node] || []).forEach(function (p) {
				if (!relevant.has(p)) { relevant.add(p); queue.push(p); }
			});
		}
		// Moral graph: connect co-parents, undirect edges, drop given.
		var adj = {};
		function link(a, b) {
			if (given.indexOf(a) !== -1 || given.indexOf(b) !== -1) return;
			(adj[a] = adj[a] || new Set()).add(b);
			(adj[b] = adj[b] || new Set()).add(a);
		}
		edges.forEach(function (e) {
			if (relevant.has(e[0]) && relevant.has(e[1])) link(e[0], e[1]);
		});
		Object.keys(parents).forEach(function (child) {
			if (!relevant.has(child)) return;
			var ps = parents[child].filter(function (p) { return relevant.has(p); });
			for (var i = 0; i < ps.length; i++) {
				for (var j = i + 1; j < ps.length; j++) link(ps[i], ps[j]);
			}
		});
		var seen = new Set([x]);
		var stack = [x];
		while (stack.length) {
			var cur = stack.pop();
			if (cur === y) return false;
			(adj[cur] || []).forEach(function (next) {
				if (!seen.has(next)) { seen.add(next); stack.push(next); }
			});
		}
		return true;
	}

	/** 2×2 Nash: pure equilibria + mixed (pseudo_sweep_reason.rs). */
	function nash2x2(a, b) {
		// a,b: [[r0c0,r0c1],[r1c0,r1c1]] payoffs for row/col players.
		var pure = [];
		for (var r = 0; r < 2; r++) {
			for (var c = 0; c < 2; c++) {
				if (a[r][c] >= a[1 - r][c] && b[r][c] >= b[r][1 - c]) pure.push([r, c]);
			}
		}
		// Mixed: col mixes q (prob col0) making row indifferent, etc.
		var denomQ = (a[0][0] - a[0][1] - a[1][0] + a[1][1]);
		var denomP = (b[0][0] - b[1][0] - b[0][1] + b[1][1]);
		var mixed = null;
		if (denomQ !== 0 && denomP !== 0) {
			var q = (a[1][1] - a[0][1]) / denomQ;
			var p = (b[1][1] - b[1][0]) / denomP;
			if (q > 0 && q < 1 && p > 0 && p < 1) mixed = { rowProb0: p, colProb0: q };
		}
		return { pure: pure, mixed: mixed };
	}

	/** Exact Shapley values; valueFn(subsetArray)->number. */
	function shapley(players, valueFn) {
		var n = players.length;
		var result = {};
		players.forEach(function (player) {
			var total = 0;
			var others = players.filter(function (p) { return p !== player; });
			for (var mask = 0; mask < (1 << others.length); mask++) {
				var subset = others.filter(function (_, i) { return mask & (1 << i); });
				var weight = factorial(subset.length) *
					factorial(n - subset.length - 1) / factorial(n);
				total += weight * (valueFn(subset.concat([player])) - valueFn(subset));
			}
			result[player] = total;
		});
		return result;
	}

	/* ----------------------------------------------------- Bayes/CSP */

	/**
	 * Exact Bayesian network inference by enumeration (pseudo_bayes.rs).
	 * nodes: [{name, states:[..], parents:[..], cpt:{'p1,p2':[probs]}}]
	 * (root cpt key ''). Returns posterior {state:prob} for query.
	 */
	function bayesPosterior(nodes, evidence, query) {
		var byName = {};
		nodes.forEach(function (n) { byName[n.name] = n; });
		var totals = {};
		byName[query].states.forEach(function (s) { totals[s] = 0; });
		var assignment = {};
		var names = nodes.map(function (n) { return n.name; });
		function prob(node) {
			var key = node.parents.map(function (p) { return assignment[p]; }).join(',');
			var row = node.cpt[key];
			if (!row) return 0;
			return row[node.states.indexOf(assignment[node.name])] || 0;
		}
		function walk(i, weight) {
			if (weight === 0) return;
			if (i === names.length) { totals[assignment[query]] += weight; return; }
			var node = byName[names[i]];
			var states = evidence[node.name] ? [evidence[node.name]] : node.states;
			states.forEach(function (state) {
				assignment[node.name] = state;
				walk(i + 1, weight * prob(node));
			});
			delete assignment[node.name];
		}
		walk(0, 1);
		var sum = Object.values(totals).reduce(function (s, v) { return s + v; }, 0);
		if (sum > 0) for (var k in totals) totals[k] /= sum;
		return totals;
	}

	/** CSP AC-3 + MRV backtracking (pseudo_csp.rs). vars {name:[domain]},
	 * constraints [{a,b,rel:'='|'!='}] or {allDifferent:[names]}. */
	function solveCsp(vars, constraints) {
		var names = Object.keys(vars);
		var binary = [];
		constraints.forEach(function (c) {
			if (c.allDifferent) {
				for (var i = 0; i < c.allDifferent.length; i++) {
					for (var j = i + 1; j < c.allDifferent.length; j++) {
						binary.push({ a: c.allDifferent[i], b: c.allDifferent[j], rel: '!=' });
					}
				}
			} else binary.push(c);
		});
		function consistent(a, va, b, vb) {
			return binary.every(function (c) {
				if (c.a === a && c.b === b) return c.rel === '=' ? va === vb : va !== vb;
				if (c.a === b && c.b === a) return c.rel === '=' ? vb === va : vb !== va;
				return true;
			});
		}
		function ac3(domains) {
			var queue = binary.slice();
			while (queue.length) {
				var c = queue.shift();
				var revised = false;
				domains[c.a] = domains[c.a].filter(function (va) {
					var supported = domains[c.b].some(function (vb) {
						return consistent(c.a, va, c.b, vb);
					});
					if (!supported) revised = true;
					return supported;
				});
				if (!domains[c.a].length) return false;
				if (revised) {
					binary.forEach(function (other) {
						if (other.b === c.a && other.a !== c.b) queue.push(other);
					});
				}
			}
			return true;
		}
		function search(domains, assignment) {
			if (Object.keys(assignment).length === names.length) return assignment;
			var unassigned = names.filter(function (n) { return !(n in assignment); });
			unassigned.sort(function (a, b) { return domains[a].length - domains[b].length; });
			var name = unassigned[0]; // MRV
			for (var i = 0; i < domains[name].length; i++) {
				var value = domains[name][i];
				var ok = Object.keys(assignment).every(function (other) {
					return consistent(name, value, other, assignment[other]);
				});
				if (!ok) continue;
				var nextDomains = {};
				names.forEach(function (n) { nextDomains[n] = domains[n].slice(); });
				nextDomains[name] = [value];
				if (ac3(nextDomains)) {
					var next = Object.assign({}, assignment);
					next[name] = value;
					var solved = search(nextDomains, next);
					if (solved) return solved;
				}
			}
			return null;
		}
		var domains = {};
		names.forEach(function (n) { domains[n] = vars[n].slice(); });
		if (!ac3(domains)) return null;
		return search(domains, {});
	}

	/* ---------------------------------------------------------- graph */

	/** Dijkstra weighted shortest path (pseudo_more_reasoning.rs). */
	function dijkstra(edges, start, goal) {
		var adj = {};
		edges.forEach(function (e) {
			(adj[e[0]] = adj[e[0]] || []).push([e[1], e[2]]);
			(adj[e[1]] = adj[e[1]] || []).push([e[0], e[2]]);
		});
		var dist = {}, prev = {}, visited = new Set();
		dist[start] = 0;
		while (true) {
			var node = null, best = Infinity;
			for (var n in dist) {
				if (!visited.has(n) && dist[n] < best) { best = dist[n]; node = n; }
			}
			if (node === null || node === goal) break;
			visited.add(node);
			(adj[node] || []).forEach(function (pair) {
				var d = dist[node] + pair[1];
				if (dist[pair[0]] === undefined || d < dist[pair[0]]) {
					dist[pair[0]] = d;
					prev[pair[0]] = node;
				}
			});
		}
		if (dist[goal] === undefined) return null;
		var path = [goal];
		while (path[0] !== start) path.unshift(prev[path[0]]);
		return { path: path, distance: dist[goal] };
	}

	/** PageRank (pseudo_more_ml.rs), damping 0.85. */
	function pagerank(edges, damping) {
		damping = damping == null ? 0.85 : damping;
		var nodes = new Set();
		var out = {};
		edges.forEach(function (e) {
			nodes.add(e[0]); nodes.add(e[1]);
			(out[e[0]] = out[e[0]] || []).push(e[1]);
		});
		var list = [...nodes];
		var rank = {};
		list.forEach(function (n) { rank[n] = 1 / list.length; });
		for (var iter = 0; iter < 100; iter++) {
			var next = {};
			var dangling = 0;
			list.forEach(function (n) {
				next[n] = (1 - damping) / list.length;
				if (!out[n]) dangling += rank[n];
			});
			list.forEach(function (n) { next[n] += damping * dangling / list.length; });
			edges.forEach(function (e) {
				next[e[1]] += damping * rank[e[0]] / out[e[0]].length;
			});
			var delta = list.reduce(function (s, n) { return s + Math.abs(next[n] - rank[n]); }, 0);
			rank = next;
			if (delta < 1e-9) break;
		}
		return rank;
	}

	/** Tarjan SCC (pseudo_sweep_reason.rs scc). */
	function stronglyConnected(edges) {
		var adj = {}, nodes = new Set();
		edges.forEach(function (e) {
			nodes.add(e[0]); nodes.add(e[1]);
			(adj[e[0]] = adj[e[0]] || []).push(e[1]);
		});
		var index = 0, indices = {}, low = {}, onStack = new Set(), stack = [], out = [];
		function visit(v) {
			indices[v] = low[v] = index++;
			stack.push(v); onStack.add(v);
			(adj[v] || []).forEach(function (w) {
				if (indices[w] === undefined) { visit(w); low[v] = Math.min(low[v], low[w]); }
				else if (onStack.has(w)) low[v] = Math.min(low[v], indices[w]);
			});
			if (low[v] === indices[v]) {
				var comp = [];
				var w;
				do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
				out.push(comp.reverse());
			}
		}
		nodes.forEach(function (v) { if (indices[v] === undefined) visit(v); });
		return out;
	}

	/* ------------------------------------------- Chimera layer forwards */

	/** Gated DeltaNet state step (gated_delta.rs):
	 * S' = α·S·(I − β·k·kᵀ) + β·v·kᵀ; output S'·q (read after update). */
	function GatedDeltaState(keyDim, valueDim) {
		this.keyDim = keyDim; this.valueDim = valueDim;
		this.matrix = new Float32Array(valueDim * keyDim);
	}
	GatedDeltaState.prototype.step = function (query, key, value, alpha, beta) {
		if (!(alpha >= 0 && alpha <= 1) || !(beta >= 0 && beta <= 1)) {
			throw new Error('alpha/beta must be in [0,1]');
		}
		var next = new Float32Array(this.matrix.length);
		for (var r = 0; r < this.valueDim; r++) {
			var proj = 0;
			for (var c = 0; c < this.keyDim; c++) proj += this.matrix[r * this.keyDim + c] * key[c];
			for (var d = 0; d < this.keyDim; d++) {
				next[r * this.keyDim + d] =
					alpha * (this.matrix[r * this.keyDim + d] - beta * proj * key[d]) +
					beta * value[r] * key[d];
			}
		}
		this.matrix = next;
		var out = new Float32Array(this.valueDim);
		for (var i = 0; i < this.valueDim; i++) {
			var s = 0;
			for (var j = 0; j < this.keyDim; j++) s += this.matrix[i * this.keyDim + j] * query[j];
			out[i] = s;
		}
		return out;
	};

	/** ROSA suffix-automaton indices (rosa.rs): per position, the bit
	 * that followed the longest previous occurrence, else -1. */
	function rosaIndices(bits) {
		// Faithful SAM port with last_end tracking (rosa.rs).
		var states = [{ next: [-1, -1], link: -1, length: 0, lastEnd: -1 }];
		var last = 0;
		var outputs = [];
		bits.forEach(function (bit, t) {
			var cur = states.length;
			states.push({ next: [-1, -1], link: 0, length: states[last].length + 1, lastEnd: -1 });
			var p = last;
			while (p !== -1 && states[p].next[bit] === -1) {
				states[p].next[bit] = cur;
				p = states[p].link;
			}
			if (p === -1) {
				states[cur].link = 0;
			} else {
				var q = states[p].next[bit];
				if (states[p].length + 1 === states[q].length) {
					states[cur].link = q;
				} else {
					var clone = states.length;
					states.push({
						next: states[q].next.slice(), link: states[q].link,
						length: states[p].length + 1, lastEnd: states[q].lastEnd,
					});
					while (p !== -1 && states[p].next[bit] === q) {
						states[p].next[bit] = clone;
						p = states[p].link;
					}
					states[q].link = clone;
					states[cur].link = clone;
				}
			}
			last = cur;
			var found = -1;
			var walk = last;
			while (walk !== -1) {
				var st = states[walk];
				if (st.length > 0 && st.lastEnd >= 0 && st.lastEnd + 1 < bits.length &&
					st.lastEnd < t) {
					found = bits[st.lastEnd + 1];
					break;
				}
				walk = st.link;
			}
			outputs.push(found);
			walk = last;
			while (walk !== -1 && states[walk].lastEnd < t) {
				states[walk].lastEnd = t;
				walk = states[walk].link;
			}
		});
		return outputs;
	}

	function mix64(x) {
		x = x & MASK64;
		x = ((x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
		x = ((x ^ (x >> 27n)) * 0x94d049bb133111ebn) & MASK64;
		return (x ^ (x >> 31n)) & MASK64;
	}
	function unitInit(seed, index, salt) {
		// state_matrix.rs unit(): (mix64(seed^salt^index)>>40)/(2^24-1)
		return Number(mix64(BigInt(seed) ^ BigInt(salt) ^ BigInt(index)) >> 40n) / (16777216 - 1);
	}

	/** State Matrix mixer forward (state_matrix.rs), seed-initialized. */
	function StateMatrixMixer(inputDim, hiddenDim, seed) {
		if (hiddenDim > 16) throw new Error('state matrix width max 16');
		this.inputDim = inputDim; this.hiddenDim = hiddenDim; this.stateDim = hiddenDim;
		var self = this;
		function proj(salt, scale, rows, cols) {
			var w = new Float32Array(rows * cols);
			for (var i = 0; i < w.length; i++) w[i] = (unitInit(seed, i, salt) * 2 - 1) * scale;
			return w;
		}
		var s1 = 0.5 / Math.sqrt(inputDim), s2 = 0.25 / Math.sqrt(inputDim);
		this.keyW = proj(0x534d4b45595f5052n, s1, hiddenDim, inputDim);
		this.valueW = proj(0x534d56414c5f5052n, s1, hiddenDim, inputDim);
		this.queryW = proj(0x534d5155455f5052n, s1, hiddenDim, inputDim);
		this.rowW = proj(0x534d524f575f5052n, s2, hiddenDim, inputDim);
		this.colW = proj(0x534d434f4c5f5052n, s2, hiddenDim, inputDim);
		this.writeW = proj(0x534d57524954455fn, s2, 1, inputDim);
		this.initialState = proj(0x534d494e49545354n, 0.02, hiddenDim, hiddenDim);
		this.readoutW = proj(0x534d524541444f55n, 0.5 / Math.sqrt(hiddenDim), hiddenDim, hiddenDim);
		this.skipW = proj(0x534d534b49505052n, s2, hiddenDim, inputDim);
		this.rowBias = new Float32Array(hiddenDim).fill(1.5);
		this.colBias = new Float32Array(hiddenDim).fill(1.5);
		this.writeBias = -1.0;
		this.state = Float32Array.from(this.initialState);
		void self;
	}
	StateMatrixMixer.prototype.forward = function (inputs) {
		var dim = this.stateDim, inDim = this.inputDim;
		var state = Float32Array.from(this.initialState);
		var sigmoid = function (x) { return 1 / (1 + Math.exp(-x)); };
		var self = this;
		function affine(w, bias, x, act) {
			var out = new Float32Array(dim);
			for (var r = 0; r < dim; r++) {
				var s = bias ? bias[r] : 0;
				for (var c = 0; c < inDim; c++) s += w[r * inDim + c] * x[c];
				out[r] = act(s);
			}
			return out;
		}
		return inputs.map(function (x) {
			var k = affine(self.keyW, null, x, Math.tanh);
			var v = affine(self.valueW, null, x, Math.tanh);
			var q = affine(self.queryW, null, x, Math.tanh);
			var rowRet = affine(self.rowW, self.rowBias, x, sigmoid);
			var colRet = affine(self.colW, self.colBias, x, sigmoid);
			var writeGate = sigmoid(self.writeBias +
				self.writeW.reduce(function (s, w, i) { return s + w * x[i]; }, 0));
			var next = new Float32Array(dim * dim);
			for (var r = 0; r < dim; r++) {
				for (var c = 0; c < dim; c++) {
					next[r * dim + c] = rowRet[r] * colRet[c] * state[r * dim + c] +
						writeGate * v[r] * k[c];
				}
			}
			state = next;
			var read = new Float32Array(dim);
			for (var i = 0; i < dim; i++) {
				var s = 0;
				for (var j = 0; j < dim; j++) s += state[i * dim + j] * q[j];
				read[i] = s;
			}
			var out = new Float32Array(self.hiddenDim);
			for (var o = 0; o < self.hiddenDim; o++) {
				var sum = 0;
				for (var a = 0; a < dim; a++) sum += self.readoutW[o * dim + a] * read[a];
				for (var b = 0; b < inDim; b++) sum += self.skipW[o * inDim + b] * x[b];
				out[o] = Math.tanh(sum);
			}
			return out;
		});
	};

	/** SuLoRA adapter forward (sulora.rs): routed low-rank deltas. */
	function SuLoraAdapter(inputWidth, outputWidth, rank, expertCount, alpha, seed) {
		if (rank < 1 || rank > 8 || expertCount <= rank || expertCount > 32 ||
			alpha < 1 || alpha > 16) throw new Error('invalid SuLoRA config');
		this.rank = rank; this.expertCount = expertCount; this.alpha = alpha;
		this.inputWidth = inputWidth; this.outputWidth = outputWidth;
		var initSeed = mix64(BigInt(seed) ^ 0x53554c4f52410001n);
		function signedUnit(salt, index) {
			return 2 * Number(mix64(initSeed ^ BigInt(salt) ^ BigInt(index)) >> 40n) /
				(16777216 - 1) - 1;
		}
		this.basis = new Float32Array(rank * inputWidth);
		for (var i = 0; i < this.basis.length; i++) {
			this.basis[i] = signedUnit(0x53554c4f52410002n, i) * 0.08;
		}
		this.router = new Float32Array(expertCount * inputWidth);
		for (var j = 0; j < this.router.length; j++) {
			this.router[j] = signedUnit(0x53554c4f52410003n, j) * 0.01;
		}
		this.subspaces = new Float32Array(expertCount * outputWidth);
	}
	SuLoraAdapter.prototype.forward = function (inputs) {
		var mean = new Float32Array(this.inputWidth);
		inputs.forEach(function (x) {
			x.forEach(function (v, i) { mean[i] += v / inputs.length; });
		});
		var logits = [];
		for (var e = 0; e < this.expertCount; e++) {
			var s = 0;
			for (var i = 0; i < this.inputWidth; i++) s += this.router[e * this.inputWidth + i] * mean[i];
			logits.push(s);
		}
		var max = Math.max.apply(null, logits);
		var exps = logits.map(function (l) { return Math.exp(l - max); });
		var denom = Math.max(exps.reduce(function (a, b) { return a + b; }, 0), 1.17549435e-38);
		var probs = exps.map(function (v) { return v / denom; });
		var selected = probs.map(function (p, idx) { return [p, idx]; })
			.sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; })
			.slice(0, this.rank).map(function (pair) { return pair[1]; });
		this.lastProbabilities = probs;
		this.lastSelected = selected;
		var self = this;
		return inputs.map(function (x) {
			var delta = new Float32Array(self.outputWidth);
			for (var r = 0; r < self.rank; r++) {
				var proj = 0;
				for (var i = 0; i < self.inputWidth; i++) proj += self.basis[r * self.inputWidth + i] * x[i];
				var expert = selected[r];
				for (var o = 0; o < self.outputWidth; o++) {
					delta[o] += self.alpha * probs[expert] * proj *
						self.subspaces[expert * self.outputWidth + o];
				}
			}
			return delta;
		});
	};

	/** Rule-110 CA reservoir state (reservoir.rs). */
	function reservoirState(sequence) {
		var state = 0x8f312a6dc40579b2n;
		for (var time = 0; time < 4; time++) {
			if ((sequence >> time) & 1) state ^= 1n << BigInt((time * 13 + 7) % 64);
			for (var step = 0; step < 4; step++) {
				var next = 0n;
				for (var cell = 0; cell < 64; cell++) {
					var left = Number((state >> BigInt((cell + 63) % 64)) & 1n);
					var center = Number((state >> BigInt(cell)) & 1n);
					var right = Number((state >> BigInt((cell + 1) % 64)) & 1n);
					var hood = (left << 2) | (center << 1) | right;
					if ((110 >> hood) & 1) next |= 1n << BigInt(cell);
				}
				state = next;
			}
		}
		return state;
	}

	/* ---------------------------------------------------- chat routing */

	/** Answer math/symbolic payloads; null = decline to retrieval. */
	function answer(question) {
		var q = String(question || '').trim();
		var value = numericTarget(q);
		if (value !== null && fmtNum(value) !== null) {
			return {
				answered: true, mechanism: 'pseudo-math2',
				text: 'Answer: ' + fmtNum(value),
				citations: [], confidence: 0.99,
			};
		}
		var m;
		if ((m = q.match(/^dung:\s*args=([\w,]+);\s*attacks=([\w>,]+)/i))) {
			var args = m[1].split(',');
			var attacks = m[2].split(',').map(function (s) { return s.split('>'); });
			return { answered: true, mechanism: 'dung-grounded',
				text: 'Grounded extension: ' + (dungGrounded(args, attacks).join(', ') || '(empty)'),
				citations: [], confidence: 0.99 };
		}
		if ((m = q.match(/^dsep:\s*dag=([\w>,]+);\s*x=(\w+);\s*y=(\w+)(?:;\s*given=([\w,]*))?/i))) {
			var edges = m[1].split(',').map(function (s) { return s.split('>'); });
			var given = m[4] ? m[4].split(',').filter(Boolean) : [];
			return { answered: true, mechanism: 'd-separation',
				text: m[2] + ' and ' + m[3] + ' are ' +
					(dSeparated(edges, m[2], m[3], given) ? 'd-separated' : 'd-connected') +
					(given.length ? ' given ' + given.join(', ') : ''),
				citations: [], confidence: 0.99 };
		}
		return null;
	}

	var api = {
		version: '0.2.0',
		numericTarget: numericTarget, numericTarget2: numericTarget2Full, evalExpr: evalExpr, choose: choose,
		BloomFilter: BloomFilter, CountMinSketch: CountMinSketch,
		HyperLogLog: HyperLogLog, MinHash: MinHash, hash64: hash64,
		dungGrounded: dungGrounded, dSeparated: dSeparated,
		nash2x2: nash2x2, shapley: shapley,
		bayesPosterior: bayesPosterior, solveCsp: solveCsp,
		dijkstra: dijkstra, pagerank: pagerank, stronglyConnected: stronglyConnected,
		GatedDeltaState: GatedDeltaState, rosaIndices: rosaIndices,
		StateMatrixMixer: StateMatrixMixer, SuLoraAdapter: SuLoraAdapter,
		reservoirState: reservoirState, answer: answer,
	};
	global.StanPressAIReason = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
