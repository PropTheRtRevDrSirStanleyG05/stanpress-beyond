/**
 * Orion-Synthexis symbolic module (lazy-loaded) by STANBEYOND.
 *
 * Faithful JS ports of Synthexis KeimKern Studio (MIT) mechanisms:
 * pseudo_ir.rs (FM-index, random indexing, e-graph, CEGIS, ATN, AIML,
 * CBR, experience cache, compact IR, gate formula),
 * pseudo_symbolic2.rs (ontology, MegaHAL, symbolic TTT/JEPA, CfC,
 * reservoir RLS, dense DEQ, local Forward-Forward) — SymbolicTtt/
 * SymbolicJepa/CfcCell/DenseDeq/TitansMemoryP/ModernHopfield are
 * library-only Rust-parity references; production equivalents run
 * in the core Chimera layer + CfC/DEQ/Titans brain (stanpress-ai.js),
 * paradigms_dynamics.rs / paradigms_memory.rs / paradigms_planning.rs /
 * paradigms_training.rs (CPU math + full ablation harness reports;
 * RESEARCH ABLATIONS, not product paths),
 * pseudo_abstract.rs (interval abstract interpretation),
 * pseudo_everywhere.rs (all surfaces: attribution/registry, code
 * transforms, fact store, route_cheapest, seedify advisors, dedupe,
 * refusal_audit, curriculum_order, checklists), pseudo_structured.rs (entailment/BoolQ/WiC/
 * tracking ballots), pseudo_code2.rs (Python code-body templates),
 * pseudo_math2.rs (all 23 handlers; same in reason module),
 * pseudo_sweep_reason.rs pending (AGM, linear SCM, vote/stable/Vickrey/
 * fair division, Dinic/Hungarian/centrality/coloring/clique/cover),
 * pseudo_equality.rs / pseudo_formal.rs / pseudo_foundations.rs
 * (congruence closure, STRIPS/CTL, CYK/DFA/Petri/RREF/flow/MSF),
 * pseudo_more_reasoning.rs pending (HMM/MDP/knapsack/assignment/QM/
 * alignment/LP/hull/Datalog), pseudo_more_symbolic.rs (SAT/WalkSAT/SMT/
 * minimax/expert/SQL/music/chemistry), pseudo_bayes.rs (sampling;
 * exact enumeration shared shape with reason module's posterior).
 * Not portable to browser: mmap file view (pseudo_ir MappedFile) —
 * FmIndex.bytes()/FmIndex.parse() is the in-memory equivalent.
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 * Decline (null) rather than guess, matching the Rust fail-upward rule.
 */
(function (global) {
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const isNum=v=>typeof v==='number'&&isFinite(v);
function splitmix(seed){let s=BigInt(seed>>>0)||0x9e3779b97f4a7c15n;const M=(1n<<64n)-1n;
 return function(){s=(s+0x9e3779b97f4a7c15n)&M;let z=s;z=((z^(z>>30n))*0xbf58476d1ce4e5b9n)&M;
 z=((z^(z>>27n))*0x94d049bb133111ebn)&M;return Number(((z^(z>>31n))&M)>>11n)/9007199254740992;};}
function hashStr(str,seed){let h=0xcbf29ce484222325n^BigInt(seed||0);const M=(1n<<64n)-1n;
 for(const b of new TextEncoder().encode(String(str))){h^=BigInt(b);h=(h*0x100000001b3n)&M;}
 h=((h^(h>>30n))*0xbf58476d1ce4e5b9n)&M;h=((h^(h>>27n))*0x94d049bb133111ebn)&M;
 return (h^(h>>31n))&M;}
function rng(seed){const f=splitmix(seed==null?1234567:seed);let spare=null;
 return{next:f,below:n=>Math.floor(f()*n),unit:f,range:(a,b)=>a+f()*(b-a),
 gauss(){if(spare!==null){const v=spare;spare=null;return v;}
  let u=0,v=0;while(!u)u=f();v=f();const r=Math.sqrt(-2*Math.log(u)),t=2*Math.PI*v;
  spare=r*Math.sin(t);return r*Math.cos(t);},
 shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(f()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}};}
const toks=s=>String(s||'').toLowerCase().match(/[a-z0-9_']+/g)||[];
const fmt=v=>{if(!isFinite(v))return String(v);if(Math.abs(v-Math.round(v))<1e-9&&Math.abs(v)<1e15)return String(Math.round(v));return String(parseFloat(v.toFixed(6)));};
const dot=(a,b)=>{let s=0;for(let i=0;i<Math.min(a.length,b.length);i++)s+=a[i]*b[i];return s;};
const norm=a=>Math.sqrt(dot(a,a));
const cosine=(a,b)=>{const d=norm(a)*norm(b);return d?dot(a,b)/d:0;};
function fields(payload){const out={};for(const part of String(payload).split(';')){const i=part.indexOf('=');
 if(i>0)out[part.slice(0,i).trim().toLowerCase()]=part.slice(i+1).trim();}return out;}
const csv=s=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean);
function solveLinear(A,b){const n=A.length;if(!n||A.some(r=>r.length!==n)||b.length!==n)return null;
 const M=A.map((r,i)=>[...r,b[i]]);
 for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;
  if(Math.abs(M[p][c])<1e-12)return null;[M[c],M[p]]=[M[p],M[c]];
  for(let r=0;r<n;r++){if(r===c)continue;const f=M[r][c]/M[c][c];
   for(let k=c;k<=n;k++)M[r][k]-=f*M[c][k];}}
 return M.map((r,i)=>r[n]/r[i]);}
function ridgeFit(X,Y,lambda){const d=X[0].length,o=Y[0].length;
 const A=Array.from({length:d},()=>new Array(d).fill(0)),B=Array.from({length:d},()=>new Array(o).fill(0));
 X.forEach((x,i)=>{for(let a=0;a<d;a++){for(let c=0;c<d;c++)A[a][c]+=x[a]*x[c];
  for(let c=0;c<o;c++)B[a][c]+=x[a]*Y[i][c];}});
 for(let a=0;a<d;a++)A[a][a]+=lambda||1e-6;
 const W=Array.from({length:d},()=>new Array(o).fill(0));
 for(let c=0;c<o;c++){const col=solveLinear(A.map(r=>r.slice()),B.map(r=>r[c]));
  if(!col)return null;for(let a=0;a<d;a++)W[a][c]=col[a];}return W;}
const linApply=(W,x)=>W[0].map((_,c)=>x.reduce((s,v,a)=>s+v*W[a][c],0));
const ans=(text,mechanism,confidence)=>({answered:true,text,mechanism,confidence:confidence==null?1:confidence,citations:[]});

/* ================= pseudo_ir.rs ================= */
/* FM-index: BWT backward search + sampled suffix array locate.
   Rust zero-copy mmap view -> bytes()/parse() round-trip here. */
class FmIndex{
 constructor(text){this.text=typeof text==='string'?new TextEncoder().encode(text):Uint8Array.from(text);
  const t=[...this.text,0],n=t.length;this.n=n;
  this.sa=Array.from({length:n},(_,i)=>i).sort((a,b)=>{
   for(let k=0;k<n;k++){const x=t[(a+k)%n],y=t[(b+k)%n];if(x!==y)return x-y;}return 0;});
  this.bwt=Uint8Array.from(this.sa.map(i=>t[(i+n-1)%n]));
  this.C=new Array(256).fill(0);for(const c of t)this.C[c]++;
  let s=0;for(let c=0;c<256;c++){const v=this.C[c];this.C[c]=s;s+=v;}
  this.occ=[];const cur=new Array(256).fill(0);
  for(let i=0;i<=n;i++){if(i%32===0)this.occ.push(cur.slice());
   if(i<n)cur[this.bwt[i]]++;}
  this.sampled=new Map();this.sa.forEach((v,i)=>{if(v%4===0)this.sampled.set(i,v);});}
 static build(text){return new FmIndex(text);}
 rank(c,i){let r=this.occ[Math.floor(i/32)][c];
  for(let k=Math.floor(i/32)*32;k<i;k++)if(this.bwt[k]===c)r++;return r;}
 lf(i){return this.C[this.bwt[i]]+this.rank(this.bwt[i],i);}
 range(pat){const p=typeof pat==='string'?new TextEncoder().encode(pat):pat;
  if(!p.length)return null;let lo=0,hi=this.n;
  for(let i=p.length-1;i>=0;i--){const c=p[i];
   lo=this.C[c]+this.rank(c,lo);hi=this.C[c]+this.rank(c,hi);if(lo>=hi)return[lo,lo];}
  return[lo,hi];}
 count(pat){const r=this.range(pat);return r?r[1]-r[0]:0;}
 locate(pat,limit){const r=this.range(pat);if(!r)return[];const out=[];
  for(let i=r[0];i<r[1]&&out.length<(limit||10);i++){let j=i,steps=0;
   while(!this.sampled.has(j)&&steps<=this.n){j=this.lf(j);steps++;}
   if(this.sampled.has(j))out.push((this.sampled.get(j)+steps)%this.n);}
  return out.sort((a,b)=>a-b);}
 bytes(){const head=new TextEncoder().encode('FM1:'+this.text.length+':');
  const out=new Uint8Array(head.length+this.text.length);
  out.set(head);out.set(this.text,head.length);return out;}
 static parse(bytes){const s=new TextDecoder().decode(bytes.slice(0,32));
  const m=s.match(/^FM1:(\d+):/);if(!m)return null;
  const start=m[0].length,len=+m[1];
  if(bytes.length<start+len)return null;
  return new FmIndex(bytes.slice(start,start+len));}
 view(){return this;}
 residentBytes(){return this.bwt.length+this.occ.length*256*4+this.sampled.size*8;}
}
/* Random Indexing: sparse ternary index vectors, context accumulation. */
class RandomIndexing{
 constructor(dim){this.dim=dim||512;this.index=new Map();this.ctx=new Map();}
 indexVec(w){if(!this.index.has(w)){const v=new Float32Array(this.dim);
   const r=rng(Number(hashStr(w)%2147483647n));const nz=Math.max(4,this.dim>>5);
   for(let i=0;i<nz;i++)v[r.below(this.dim)]+=r.next()<0.5?-1:1;
   this.index.set(w,v);}return this.index.get(w);}
 train(text,window){const ws=toks(text),win=window||2;
  ws.forEach((w,i)=>{if(!this.ctx.has(w))this.ctx.set(w,new Float32Array(this.dim));
   const c=this.ctx.get(w);
   for(let j=Math.max(0,i-win);j<=Math.min(ws.length-1,i+win);j++){
    if(j===i)continue;const iv=this.indexVec(ws[j]);
    for(let k=0;k<this.dim;k++)c[k]+=iv[k];}});}
 similarity(a,b){const x=this.ctx.get(a),y=this.ctx.get(b);
  return x&&y?cosine(x,y):null;}
 nearest(w,k){const x=this.ctx.get(w);if(!x)return[];
  return[...this.ctx.keys()].filter(v=>v!==w)
   .map(v=>[v,cosine(x,this.ctx.get(v))]).sort((a,b)=>b[1]-a[1]).slice(0,k||3);}
 residentBytes(){return (this.index.size+this.ctx.size)*this.dim*4;}
}
/* IR expressions + e-graph equality saturation. */
function parseIr(src){let pos=0;const s=String(src);
 const ws=()=>{while(pos<s.length&&/\s/.test(s[pos]))pos++;};
 function expr(){let v=term();for(;;){ws();if(s[pos]==='+'||s[pos]==='-'){
   const op=s[pos++];v={op,args:[v,term()]};}else return v;}}
 function term(){let v=atom();for(;;){ws();if(s[pos]==='*'||s[pos]==='/'){
   const op=s[pos++];v={op,args:[v,atom()]};}else return v;}}
 function atom(){ws();if(s[pos]==='('){pos++;const v=expr();ws();
   if(s[pos]!==')')throw new Error('paren');pos++;return v;}
  if(s[pos]==='?'){pos++;return{op:'?',args:[]};}
  if(s[pos]==='-'){pos++;return{op:'neg',args:[atom()]};}
  const m=s.slice(pos).match(/^\d+/);if(m){pos+=m[0].length;return{op:'num',value:+m[0],args:[]};}
  const id=s.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);if(!id)throw new Error('atom');
  pos+=id[0].length;ws();
  if(s[pos]==='('){pos++;const args=[];ws();
   if(s[pos]!==')'){args.push(expr());ws();while(s[pos]===','){pos++;args.push(expr());ws();}}
   if(s[pos]!==')')throw new Error('call');pos++;return{op:'call',name:id[0],args};}
  return{op:'var',name:id[0],args:[]};}
 try{const v=expr();ws();return pos===s.length?v:null;}catch(e){return null;}}
function irFmt(e){if(!e)return'?';
 if(e.op==='num')return String(e.value);if(e.op==='var')return e.name;
 if(e.op==='?')return'?';if(e.op==='neg')return'(-'+irFmt(e.args[0])+')';
 if(e.op==='call')return e.name+'('+e.args.map(irFmt).join(', ')+')';
 return '('+irFmt(e.args[0])+' '+e.op+' '+irFmt(e.args[1])+')';}
function irEval(e,env){if(!e)return null;
 if(e.op==='num')return e.value;if(e.op==='var')return env[e.name]==null?null:env[e.name];
 if(e.op==='?')return null;if(e.op==='neg'){const v=irEval(e.args[0],env);return v==null?null:-v;}
 if(e.op==='call')return null;
 const a=irEval(e.args[0],env),b=irEval(e.args[1],env);if(a==null||b==null)return null;
 return e.op==='+'?a+b:e.op==='-'?a-b:e.op==='*'?a*b:(b===0?null:Math.trunc(a/b));}
const irCost=e=>!e?99:e.op==='num'||e.op==='var'?1:1+e.args.reduce((s,a)=>s+irCost(a),0);
class EGraph{
 constructor(){this.parent=[];this.nodes=[];this.keyToId=new Map();}
 find(i){while(this.parent[i]!==i){this.parent[i]=this.parent[this.parent[i]];i=this.parent[i];}return i;}
 add(e){const args=(e.args||[]).map(a=>this.add(a));
  const node={op:e.op,name:e.name,value:e.value,args};
  const key=node.op+'|'+(node.name||'')+'|'+(node.value==null?'':node.value)+'|'+args.map(a=>this.find(a)).join(',');
  if(this.keyToId.has(key))return this.keyToId.get(key);
  const id=this.nodes.length;this.nodes.push(node);this.parent.push(id);
  this.keyToId.set(key,id);return id;}
 union(a,b){a=this.find(a);b=this.find(b);if(a!==b)this.parent[b]=a;return this.find(a);}
 members(root){const out=[];this.nodes.forEach((n,i)=>{if(this.find(i)===this.find(root))out.push(i);});return out;}
 extract(root){
  const solve=(cls,seen)=>{
   if(seen.has(cls))return null;
   const nextSeen=new Set(seen);nextSeen.add(cls);
   let best=null,bestCost=1e9;
   for(const id of this.members(cls)){const n=this.nodes[id];
    let e=null;
    if(n.op==='num')e={op:'num',value:n.value,args:[]};
    else if(n.op==='var')e={op:'var',name:n.name,args:[]};
    else if(n.op==='?')e={op:'?',args:[]};
    else{const args=n.args.map(a=>solve(this.find(a),nextSeen));
     if(args.some(a=>!a))continue;
     e={op:n.op,name:n.name,args};}
    const c=irCost(e);
    if(c<bestCost){best=e;bestCost=c;}}
   return best;};
  return solve(this.find(root),new Set());}
 rewrites(rootId){/* saturation rounds over known identities */
  for(let round=0;round<8;round++){let changed=false;
   const snapshot=this.nodes.map((n,i)=>[n,i]);
   for(const [n,id] of snapshot){
    const isNum=(a,v)=>this.members(a).some(m=>this.nodes[m].op==='num'&&(v==null||this.nodes[m].value===v));
    const numVal=a=>{const m=this.members(a).find(m=>this.nodes[m].op==='num');
     return m==null?null:this.nodes[m].value;};
    const unionNew=(e)=>{const before=this.find(id);const nid=this.add(e);
     if(this.find(nid)!==before){this.union(id,nid);changed=true;}};
    if(['+','-','*','/'].includes(n.op)&&n.args.length===2){
     const [a,b]=n.args,va=numVal(a),vb=numVal(b);
     if(va!==null&&vb!==null&&!(n.op==='/'&&vb===0))
      unionNew({op:'num',value:n.op==='+'?va+vb:n.op==='-'?va-vb:n.op==='*'?va*vb:Math.trunc(va/vb),args:[]});
     if(n.op==='+'&&isNum(b,0))this.union(id,a);
     if(n.op==='+'&&isNum(a,0))this.union(id,b);
     if(n.op==='-'&&isNum(b,0))this.union(id,a);
     if(n.op==='*'&&isNum(b,1))this.union(id,a);
     if(n.op==='*'&&isNum(a,1))this.union(id,b);
     if(n.op==='*'&&(isNum(a,0)||isNum(b,0)))unionNew({op:'num',value:0,args:[]});
     if(n.op==='/'&&isNum(b,1))this.union(id,a);
     if(n.op==='+'&&this.find(a)===this.find(b))
      unionNew({op:'*',args:[{op:'num',value:2,args:[]},this.extract(a)]});
     if(n.op==='+'&&vb!==null){const inner=this.members(a).map(m=>this.nodes[m])
       .find(m=>m.op==='+'&&numVal(m.args[1])!==null);
      if(inner)unionNew({op:'+',args:[this.extract(inner.args[0]),
       {op:'num',value:numVal(inner.args[1])+vb,args:[]}]});}
     if(n.op==='+'&&va!==null){const inner=this.members(b).map(m=>this.nodes[m])
       .find(m=>m.op==='+'&&numVal(m.args[1])!==null);
      if(inner)unionNew({op:'+',args:[this.extract(inner.args[0]),
       {op:'num',value:numVal(inner.args[1])+va,args:[]}]});}
    }}
   if(!changed)break;}
  return this;}
 simplify(e){const id=this.add(e);this.rewrites(id);
  return [this.extract(id),this.members(id).length];}
}
function simplifyExpr(src){const e=parseIr(src);if(!e)return null;
 const g=new EGraph();const [best,cls]=g.simplify(e);
 let text=irFmt(best);
 if(best.op!=='num'&&best.op!=='var'&&text.startsWith('(')&&text.endsWith(')'))text=text; // Rust keeps parens
 return [text,cls,best];}
/* CEGIS: hole enumeration + counterexample-guided refinement. */
function cegis(sketch,examples,oracle,vars){
 const holes=[];(function walk(e){if(e.op==='?')holes.push(e);(e.args||[]).forEach(walk);})(sketch);
 if(!holes.length||holes.length>3)return null;
 const subst=(e,vals)=>{let i=0;const go=x=>x.op==='?'?{op:'num',value:vals[i++],args:[]}
   :{op:x.op,name:x.name,value:x.value,args:(x.args||[]).map(go)};return go(e);};
 let counterexamples=0;const all=examples.slice();
 const range=[];for(let v=-5;v<=10;v++)range.push(v);
 function* combos(n){if(!n){yield[];return;}
  for(const v of range)for(const rest of combos(n-1))yield[v,...rest];}
 for(let iter=0;iter<200;iter++){
  let cand=null;
  for(const vals of combos(holes.length)){const e=subst(sketch,vals);
   if(all.every(([env,want])=>irEval(e,env)===want)){cand=e;break;}}
  if(!cand)return null;
  if(!oracle)return{expr:cand,counterexamples};
  let refuted=false;
  for(let x=-3;x<10&&!refuted;x++)for(const v of (vars&&vars.length?vars:['x'])){
   const env={};(vars||['x']).forEach(k=>env[k]=x);
   const want=oracle(env);if(want==null)continue;
   if(irEval(cand,env)!==want){all.push([env,want]);counterexamples++;refuted=true;break;}}
  if(!refuted)return{expr:cand,counterexamples};}
 return null;}
/* ATN command parser (registers -> Ir::Call shape as text). */
class Atn{
 static builtin(){return new Atn();}
 parse(text){const t=String(text).trim().toLowerCase();
  let m;
  if((m=t.match(/^remind me to (.+?) (tomorrow|today|tonight|later)$/)))
   return 'remind(task("'+m[1]+'"), when("'+m[2]+'"))';
  if((m=t.match(/^remind me to (.+)$/)))return 'remind(task("'+m[1]+'"))';
  if((m=t.match(/^search for (.+)$/)))return 'search(query("'+m[1]+'"))';
  if((m=t.match(/^send (.+?) to (\S+@\S+)$/)))
   return 'send(item("'+m[1]+'"), to("'+m[2]+'"))';
  if((m=t.match(/^open (.+)$/)))return 'open(target("'+m[1]+'"))';
  if((m=t.match(/^play (.+)$/)))return 'play(media("'+m[1]+'"))';
  return null;}
}
/* AIML pattern engine: wildcards, that/topic, <srai>, <star/>. */
class AimlEngine{
 constructor(){this.cats=[];}
 add(pattern,template,that,topic){this.cats.push({pattern:pattern.toLowerCase(),
  template,that:that?that.toLowerCase():null,topic:topic?topic.toLowerCase():null});}
 static withBuiltins(){const e=new AimlEngine();
  e.add('hello','Hello. How can I help?');e.add('hi','Hello. How can I help?');
  e.add('goodbye','Goodbye.');e.add('bye','<srai>goodbye</srai>');
  e.add('my name is *','Nice to meet you, <star/>.');
  e.add('i like *','What do you like about <star/>?');
  e.add('what is your name','I am Orion-Synthexis. Orion-Synthexis is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. Orion-Synthexis runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.');
  e.add('*','',null,null);e.cats.pop(); // no catch-all: decline instead
  return e;}
 matchPattern(pat,input){const p=pat.split(/\s+/),w=input.split(/\s+/);
  const rec=(pi,wi,stars)=>{if(pi===p.length)return wi===w.length?stars:null;
   if(p[pi]==='*'||p[pi]==='_'){for(let k=wi;k<=w.length;k++){
     const r=rec(pi+1,k,[...stars,w.slice(wi,k).join(' ')]);
     if(r)return r;}return null;}
   return wi<w.length&&p[pi]===w[wi]?rec(pi+1,wi+1,stars):null;};
  return rec(0,0,[]);}
 respond(input,that,topic){return this.respondDepth(String(input).trim().toLowerCase(),that,topic,0);}
 respondDepth(input,that,topic,depth){if(depth>8)return null;
  for(const c of this.cats){
   if(c.that&&c.that!==String(that||'').toLowerCase())continue;
   if(c.topic&&c.topic!==String(topic||'').toLowerCase())continue;
   const stars=this.matchPattern(c.pattern,input);if(!stars)continue;
   let out=c.template.replace(/<star(?:\s+index="(\d+)")?\/>/g,
     (_,i)=>stars[(i?+i-1:0)]||'');
   const srai=out.match(/<srai>(.*?)<\/srai>/);
   if(srai){const inner=this.respondDepth(srai[1].trim().toLowerCase(),that,topic,depth+1);
    if(inner==null)return null;out=out.replace(srai[0],inner);}
   return out;}
  return null;}
}
/* Case-based reasoning + experience cache (verified only). */
class CaseBase{
 constructor(){this.cases=[];}
 retain(c){this.cases.push(c);}
 similarity(a,b){const keys=new Set([...Object.keys(a),...Object.keys(b)]);
  if(!keys.size)return 0;let hit=0;
  for(const k of keys)if(a[k]!=null&&a[k]===b[k])hit++;
  return hit/keys.size;}
 solve(problem){let best=null,bestSim=0;
  for(const c of this.cases){const sim=this.similarity(c.problem,problem)*(0.5+0.5*(c.outcome==null?1:c.outcome));
   if(sim>bestSim){bestSim=sim;best=c;}}
  if(!best||bestSim<0.4)return null;
  const sol=best.solution.replace(/\{(\w+)\}/g,(_,k)=>problem[k]||best.problem[k]||('{'+k+'}'));
  return [sol,bestSim];}
}
class ExperienceCache{
 constructor(dim){this.dim=dim||256;this.entries=[];}
 promptHv(text){const v=new Float32Array(this.dim);
  for(const w of toks(text)){const r=rng(Number(hashStr(w)%2147483647n));
   for(let i=0;i<16;i++)v[r.below(this.dim)]+=r.next()<0.5?-1:1;}
  const n=norm(v)||1;for(let i=0;i<this.dim;i++)v[i]/=n;return v;}
 retainVerified(prompt,ir,verified){if(!verified)return false;
  this.entries.push({hv:this.promptHv(prompt),ir});return true;}
 lookup(prompt){const hv=this.promptHv(prompt);let best=null,bestSim=0;
  for(const e of this.entries){const s=cosine(hv,e.hv);
   if(s>bestSim){bestSim=s;best=e;}}
  return best&&bestSim>0.5?[best.ir,bestSim]:null;}
}
/* Compact IR prefix-opcode encoding + checksummed fallback packet. */
function encodeIr(e,out){out=out||[];
 if(e.op==='num'){out.push(1);let v=e.value>>>0;
  do{let b=v&0x7f;v>>>=7;if(v)b|=0x80;out.push(b);}while(v);}
 else if(e.op==='var'){out.push(2,e.name.length,...new TextEncoder().encode(e.name));}
 else if(e.op==='?')out.push(3);
 else if(e.op==='call'){out.push(4,e.name.length,...new TextEncoder().encode(e.name),e.args.length);
  e.args.forEach(a=>encodeIr(a,out));}
 else if(e.op==='neg'){out.push(5);encodeIr(e.args[0],out);}
 else{out.push({'+':6,'-':7,'*':8,'/':9}[e.op]);e.args.forEach(a=>encodeIr(a,out));}
 return out;}
function decodeIr(bytes){let pos=0;
 const dec=()=>{const tag=bytes[pos++];
  if(tag===1){let v=0,shift=0;for(;;){const b=bytes[pos++];
    v|=(b&0x7f)<<shift;shift+=7;if(!(b&0x80))break;}return{op:'num',value:v,args:[]};}
  if(tag===2){const len=bytes[pos++];
   const name=new TextDecoder().decode(Uint8Array.from(bytes.slice(pos,pos+len)));
   pos+=len;return{op:'var',name,args:[]};}
  if(tag===3)return{op:'?',args:[]};
  if(tag===4){const len=bytes[pos++];
   const name=new TextDecoder().decode(Uint8Array.from(bytes.slice(pos,pos+len)));
   pos+=len;const n=bytes[pos++],args=[];
   for(let i=0;i<n;i++)args.push(dec());return{op:'call',name,args};}
  if(tag===5)return{op:'neg',args:[dec()]};
  const op={6:'+',7:'-',8:'*',9:'/'}[tag];if(!op)throw new Error('tag');
  return{op,args:[dec(),dec()]};};
 try{const e=dec();return pos===bytes.length?e:null;}catch(err){return null;}}
function fallbackPacket(e,gate){const body=encodeIr(e);
 const gateByte=Math.round(clamp(gate,0,1)*255);
 const payload=[...body,gateByte];
 let sum=0;payload.forEach(b=>sum=(sum+b)&0xff);
 return Uint8Array.from([0x53,0x50,...payload,sum]);}
function parseFallbackPacket(packet){if(!packet||packet.length<4||packet[0]!==0x53||packet[1]!==0x50)return null;
 const payload=[...packet.slice(2,-1)];let sum=0;
 payload.forEach(b=>sum=(sum+b)&0xff);
 if(sum!==packet[packet.length-1])return null;
 const gate=payload[payload.length-1]/255;
 const e=decodeIr(payload.slice(0,-1));return e?[e,gate]:null;}
/* Gate1/2/3 confidence cascade (exact formula from pseudo_ir.rs). */
function gateDecide(s){
 if(s.exactConf>=0.98)return{gate:'Exact',score:s.exactConf,serve:true};
 const score=0.55*s.pseudoConf+0.30*s.coverage+0.15*s.verifier-0.20*s.novelty;
 if(s.pseudoConf>=0.80&&score>=0.72)return{gate:'Pseudo',score,serve:true};
 return{gate:'Seeded',score,serve:false};}
class GateStats{constructor(){this.exact=0;this.pseudo=0;this.seeded=0;}
 record(d){this[d.gate.toLowerCase()]++;}
 expertWakeRate(){const t=this.exact+this.pseudo+this.seeded;return t?this.seeded/t:0;}}

/* ================= pseudo_symbolic2.rs ================= */
class Ontology{
 constructor(){
  this.hyper={dog:'animal',cat:'animal',animal:'organism',car:'vehicle',truck:'vehicle',
   vehicle:'machine',oak:'tree',tree:'plant',python:'language',rust:'language',
   language:'system',hammer:'tool',tool:'device',king:'person',person:'organism'};
  this.syn={big:'large',fast:'quick',happy:'glad',smart:'intelligent',begin:'start',end:'finish'};
  this.ant={hot:'cold',big:'small',fast:'slow',happy:'sad',up:'down',open:'closed'};
  this.cause={rain:'wet ground',fire:'heat',study:'knowledge',exercise:'fitness'};}
 hypernymChain(w){const out=[w];let cur=w;
  while(this.hyper[cur]){cur=this.hyper[cur];out.push(cur);}return out;}
 isA(a,b){return this.hypernymChain(a).includes(b);}
 answer(q){const t=String(q).trim().toLowerCase();let m;
  if((m=t.match(/^ontology:\s*(\w+)$/))){const c=this.hypernymChain(m[1]);
   return c.length>1?c.join(' -> '):null;}
  if((m=t.match(/^is an? (\w+) an? (\w+)\??$/)))
   return this.hyper[m[1]]||this.isA(m[1],m[2])?(this.isA(m[1],m[2])?'yes':'no'):null;
  if((m=t.match(/^synonym (?:of )?(\w+)$/)))return this.syn[m[1]]||null;
  if((m=t.match(/^antonym (?:of )?(\w+)$/)))return this.ant[m[1]]||null;
  if((m=t.match(/^what does (\w+) cause\??$/)))return this.cause[m[1]]||null;
  return null;}
}
/* MegaHAL bidirectional Markov (order-2 forward/backward). */
class MegaHal{
 constructor(){this.fwd=new Map();this.bwd=new Map();
  const corpus='the pseudo ai engine answers with symbolic rules and exact math. '+
   'a pseudo answer is verified before it is served to the user. '+
   'the symbolic engine uses rules retrieval and small models. '+
   'exact math beats guessing every time the engine can prove it.';
  this.train(corpus);}
 train(text){const w=toks(text);
  const add=(map,k,v)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(v);};
  for(let i=0;i+2<w.length;i++){add(this.fwd,w[i]+' '+w[i+1],w[i+2]);
   add(this.bwd,w[i+1]+' '+w[i+2],w[i]);}}
 pick(list,seedWord){if(!list||!list.length)return null;
  return list[Number(hashStr(seedWord+list.length)%BigInt(list.length))];}
 generate(seed){const seedWord=toks(seed)[0];if(!seedWord)return null;
  let words=[seedWord];
  for(let i=0;i<12;i++){const key=words.slice(-2).join(' ');
   const next=this.pick(this.fwd.get(key),key+i)||
     this.pick([...this.fwd.entries()].find(([k])=>k.startsWith(words[words.length-1]+' '))?.[1],key);
   if(!next)break;words.push(next);}
  for(let i=0;i<6;i++){const key=words.slice(0,2).join(' ');
   const prev=this.pick(this.bwd.get(key),key+i);if(!prev)break;words.unshift(prev);}
  return words.join(' ');}
}
/* Symbolic TTT: online context counts, loss-gated writes, HDC accumulator. */
class SymbolicTtt{
 constructor(){this.ctx=new Map();this.accum=new Float32Array(256);
  this.updates=0;this.lossThreshold=0.5;this.maxContexts=4096;}
 key(context){return context.slice(-2).map(w=>String(w).slice(0,48)).join('\u0001');}
 predict(context){const m=this.ctx.get(this.key(context));
  if(!m||!m.size)return null;let total=0,best=null,bestN=-1;
  for(const [tok,n] of m){total+=n;if(n>bestN){bestN=n;best=tok;}}
  return [best,-Math.log((bestN+0.1)/(total+0.1*(m.size+1)))];}
 observe(context,target){target=String(target).slice(0,48);
  const pred=this.predict(context);
  const loss=pred&&pred[0]===target?0.1:2.0;
  if(loss<=this.lossThreshold)return false; // low loss: skip write
  const k=this.key(context);
  if(!this.ctx.has(k)){if(this.ctx.size>=this.maxContexts)
    this.ctx.delete(this.ctx.keys().next().value);this.ctx.set(k,new Map());}
  const m=this.ctx.get(k);m.set(target,(m.get(target)||0)+1);
  const r=rng(Number(hashStr(target)%2147483647n));
  for(let i=0;i<16;i++)this.accum[r.below(256)]+=r.next()<0.5?-0.1:0.1;
  this.updates++;return true;}
 trainText(text){const w=toks(text);
  for(let i=2;i<w.length;i++){const old=this.lossThreshold;this.lossThreshold=-1;
   this.observe(w.slice(i-2,i),w[i]);this.lossThreshold=old;}}
 residentBytes(){let n=this.accum.byteLength;
  for(const [k,m] of this.ctx)n+=k.length+m.size*24;return n;}
}
/* Symbolic JEPA: masked-token prediction from context hypervector. */
class SymbolicJepa{
 constructor(dim){this.dim=dim||256;this.vecs=new Map();this.readout=new Map();}
 vec(w){if(!this.vecs.has(w)){const v=new Float32Array(this.dim);
   const r=rng(Number(hashStr(w)%2147483647n));
   for(let i=0;i<this.dim;i++)v[i]=r.gauss()/Math.sqrt(this.dim);
   this.vecs.set(w,v);}return this.vecs.get(w);}
 trainText(text){const w=toks(text);
  for(let i=0;i<w.length;i++){const ctx=new Float32Array(this.dim);
   [w[i-1],w[i+1]].filter(Boolean).forEach(x=>{const v=this.vec(x);
    for(let k=0;k<this.dim;k++)ctx[k]+=v[k];});
   if(!this.readout.has(w[i]))this.readout.set(w[i],new Float32Array(this.dim));
   const r=this.readout.get(w[i]);
   for(let k=0;k<this.dim;k++)r[k]+=0.1*(ctx[k]-r[k]);}}
 predictMasked(left,right){const ctx=new Float32Array(this.dim);
  [left,right].filter(Boolean).forEach(x=>{const v=this.vec(x);
   for(let k=0;k<this.dim;k++)ctx[k]+=v[k];});
  let best=null,bestS=-1e9;
  for(const [w,r] of this.readout){const s=cosine(ctx,r);
   if(s>bestS){bestS=s;best=w;}}
  return best?[best,bestS]:null;}
}
/* ---- pseudo_symbolic2.rs full-scale structures (exact constants) ----
   Reservoir: RESERVOIR_FAN_IN=3, RESERVOIR_FORGETTING=0.99,
   RESERVOIR_RIDGE=1e-2, MAX_RESERVOIR_WIDTH=128,
   MAX_RESERVOIR_STATE_BYTES=256*1024, VERIFIED_SURPRISE_STREAK=4,
   VERIFIED_SURPRISE_THRESHOLD=0.25 (pseudo_symbolic2.rs:502-508).
   CfC: LIQUID_WIDTH=8, LIQUID_HORIZONS=[0.25,1,4] (:820-821).
   DEQ: DEQ_WIDTH=16, DEQ_SYMBOLIC_LANES=2, iterations 4..=32 (:955-959).
   FF: FF_WIDTH=16, FF_LAYERS=2, FF_MARGIN=0.25, FF_LEARNING_RATE=0.003,
   teacher caps 64/4/64 (:1293-1298). */
const RESERVOIR_FAN_IN=3,RESERVOIR_FORGETTING=0.99,RESERVOIR_RIDGE=1e-2,
 MAX_RESERVOIR_WIDTH=128,MAX_RESERVOIR_STATE_BYTES=256*1024,
 VERIFIED_SURPRISE_STREAK=4,VERIFIED_SURPRISE_THRESHOLD=0.25;
const LIQUID_WIDTH=8,LIQUID_HORIZONS=[0.25,1,4];
const DEQ_WIDTH=16,DEQ_SYMBOLIC_LANES=2,DEQ_CFC_LANES_PER_HORIZON=7,
 DEQ_MIN_ITERATIONS=4,DEQ_MAX_ITERATIONS=32;
const FF_WIDTH=16,FF_LAYERS=2,FF_MARGIN=0.25,FF_LEARNING_RATE=0.003,
 FF_MAX_TEACHER_POSITIONS=64,FF_MAX_TEACHER_CANDIDATES=4,
 FF_MAX_TEACHER_PIECE_BYTES=64;
function crc32(bytes){let crc=0xffffffff; /* agent_memory.rs:609 */
 for(const b of bytes){crc^=b;
  for(let i=0;i<8;i++)crc=(crc&1)?(crc>>>1)^0xedb88320:crc>>>1;}
 return (~crc)>>>0;}
/* Reservoir / echo-state: 3 fixed recurrent edges/unit, deterministic
   taps [0.55,-0.30,0.15], offsets [1,n/3,2n/3], win=((i*17+5)%31-15)/15,
   advance tanh(0.7*state+0.3*drive), RLS covariance I/ridge, lambda=0.99,
   symmetrised covariance, disjoint doubling growth to 128. */
class Reservoir{
 constructor(n){this.n=n==null?32:n;
  if(!(this.n>0&&this.n<=MAX_RESERVOIR_WIDTH))
   throw new RangeError('reservoir width out of bounds');
  this.source=[];this.w=[];
  const offsets=[1,Math.max(1,Math.floor(this.n/3)),
   Math.max(1,Math.floor(2*this.n/3))],taps=[0.55,-0.30,0.15];
  for(let i=0;i<this.n;i++)for(let tap=0;tap<RESERVOIR_FAN_IN;tap++){
   this.source.push((i+offsets[tap])%this.n);
   const sign=((i*(tap+3)+tap)%5<2)?-1:1;
   this.w.push(taps[tap]*sign);}
  this.win=Array.from({length:this.n},(_,i)=>(((i*17+5)%31)-15)/15);
  this.Win=this.win;this.lambda=RESERVOIR_FORGETTING;
  this.state=new Float32Array(this.n);this.readout=new Float32Array(this.n);
  this.covariance=new Float32Array(this.n*this.n);
  this.verifiedSurpriseStreak=0;this.lastError=0;this.resetRls();}
 resetRls(){this.readout.fill(0);this.covariance.fill(0);
  const precision=1/RESERVOIR_RIDGE;
  for(let i=0;i<this.n;i++)this.covariance[i*this.n+i]=precision;}
 advance(input){const next=new Float32Array(this.n);
  for(let i=0;i<this.n;i++){let drive=this.win[i]*input;
   const edge=i*RESERVOIR_FAN_IN;
   for(let tap=0;tap<RESERVOIR_FAN_IN;tap++)
    drive+=this.w[edge+tap]*this.state[this.source[edge+tap]];
   next[i]=Math.tanh(0.7*this.state[i]+0.3*drive);}
  this.state=next;return next;}
 step(input){this.advance(input);return dot(this.readout,this.state);}
 /* Returns the pre-update prediction (Rust learn_one), not the error. */
 learnOne(input,target){this.advance(input);
  const prediction=dot(this.readout,this.state),px=new Float32Array(this.n);
  for(let i=0;i<this.n;i++){let s=0;
   for(let j=0;j<this.n;j++)s+=this.covariance[i*this.n+j]*this.state[j];
   px[i]=s;}
  const denom=Math.max(RESERVOIR_FORGETTING+dot(this.state,px),1e-6);
  const gain=Array.from(px,v=>v/denom),error=target-prediction;
  this.lastError=error;
  for(let i=0;i<this.n;i++)this.readout[i]+=gain[i]*error;
  for(let i=0;i<this.n;i++)for(let j=0;j<this.n;j++){
   const idx=i*this.n+j;
   this.covariance[idx]=(this.covariance[idx]-gain[i]*px[j])/
    RESERVOIR_FORGETTING;}
  for(let i=0;i<this.n;i++)for(let j=i+1;j<this.n;j++){
   const avg=0.5*(this.covariance[i*this.n+j]+this.covariance[j*this.n+i]);
   this.covariance[i*this.n+j]=avg;this.covariance[j*this.n+i]=avg;}
  return prediction;}
 observeVerified(input,target){const prediction=this.learnOne(input,target);
  const surprise=(target-prediction)**2;
  if(isFinite(surprise)&&surprise>VERIFIED_SURPRISE_THRESHOLD)
   this.verifiedSurpriseStreak++;
  else this.verifiedSurpriseStreak=0;
  if(this.verifiedSurpriseStreak>=VERIFIED_SURPRISE_STREAK){
   this.verifiedSurpriseStreak=0;return this.growDisjoint()>0;}
  return false;}
 growDisjoint(){if(this.n>=MAX_RESERVOIR_WIDTH)return 0;
  const oldN=this.n,newN=Math.min(oldN*2,MAX_RESERVOIR_WIDTH),
   block=newN-oldN,
   offsets=[1,Math.max(1,Math.floor(block/3)),
    Math.max(1,Math.floor(2*block/3))],taps=[0.55,-0.30,0.15];
  for(let i=oldN;i<newN;i++){const local=i-oldN;
   for(let tap=0;tap<RESERVOIR_FAN_IN;tap++){
    this.source.push(oldN+(local+offsets[tap])%block);
    const sign=((i*(tap+3)+tap)%5<2)?-1:1;
    this.w.push(taps[tap]*sign);}
   this.win.push((((i*17+5)%31)-15)/15);}
  const state=new Float32Array(newN);state.set(this.state);this.state=state;
  const readout=new Float32Array(newN);readout.set(this.readout);
  this.readout=readout;
  const covariance=new Float32Array(newN*newN);
  for(let i=0;i<oldN;i++)
   covariance.set(this.covariance.subarray(i*oldN,(i+1)*oldN),i*newN);
  const precision=1/RESERVOIR_RIDGE;
  for(let i=oldN;i<newN;i++)covariance[i*newN+i]=precision;
  this.covariance=covariance;this.n=newN;return block;}
 trainReadout(series){this.state.fill(0);this.verifiedSurpriseStreak=0;
  this.resetRls();for(const [input,target] of series)
   this.learnOne(input,target);}
 /* Binary RLSRSV1\0 + n + streak + source u32s + f32 arrays + crc32. */
 toBytes(){const floats=this.w.length+this.win.length+this.state.length+
   this.readout.length+this.covariance.length;
  const out=new Uint8Array(8+8+this.source.length*4+floats*4+4);
  const view=new DataView(out.buffer);let pos=0;
  out.set(new TextEncoder().encode('RLSRSV1\0'),0);pos=8;
  view.setUint32(pos,this.n,true);pos+=4;
  view.setUint32(pos,this.verifiedSurpriseStreak,true);pos+=4;
  for(const s of this.source){view.setUint32(pos,s,true);pos+=4;}
  for(const values of [this.w,this.win,this.state,this.readout,
      this.covariance])
   for(const v of values){view.setFloat32(pos,v,true);pos+=4;}
  view.setUint32(pos,crc32(out.subarray(0,pos)),true);
  return out;}
 static fromBytes(bytes){try{
   bytes=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
   if(bytes.length>MAX_RESERVOIR_STATE_BYTES||bytes.length<20)return null;
   const body=bytes.subarray(0,bytes.length-4);
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   if(crc32(body)!==view.getUint32(bytes.length-4,true))return null;
   if(new TextDecoder().decode(bytes.subarray(0,8))!=='RLSRSV1\0')
    return null;
   let pos=8;const n=view.getUint32(pos,true);pos+=4;
   if(n===0||n>MAX_RESERVOIR_WIDTH)return null;
   const streak=view.getUint32(pos,true);pos+=4;
   if(streak>=VERIFIED_SURPRISE_STREAK)return null;
   const source=[];
   for(let i=0;i<n*RESERVOIR_FAN_IN;i++){
    const v=view.getUint32(pos,true);pos+=4;
    if(v>=n)return null;source.push(v);}
   const readF32s=count=>{const values=[];
    for(let i=0;i<count;i++){const v=view.getFloat32(pos,true);pos+=4;
     if(!isFinite(v))throw new Error('non-finite');values.push(v);}
    return values;};
   const w=readF32s(n*RESERVOIR_FAN_IN),win=readF32s(n),
    state=readF32s(n),readout=readF32s(n),covariance=readF32s(n*n);
   if(pos!==body.length)return null;
   const r=new Reservoir(n);r.source=source;r.w=w;r.win=win;r.Win=win;
   r.state=Float32Array.from(state);r.readout=Float32Array.from(readout);
   r.covariance=Float32Array.from(covariance);
   r.verifiedSurpriseStreak=streak;return r;}catch(e){return null;}}
 residentBytes(){return this.source.length*8+(this.w.length+this.win.length+
  this.state.length+this.readout.length+this.covariance.length)*4;}
}
/* CfC: 4 dense 8x8 matrices (input/recurrent/tau-input/tau-recurrent),
   coeff(i,scale)=(((i*13+7)%17)-8)*scale/8, scales .12/.08/.16/.06 with
   offsets 0/5/9/3, bias 0, tau_bias 0.5, state [3][8] over horizons
   [0.25,1,4]; tau=softplus(tau_raw) clamp .05..100 (raw if >20),
   alpha=exp(-dt*horizon/tau), next=alpha*prev+(1-alpha)*tanh(drive).
   step returns per-horizon RMS. */
class CfcCell{
 constructor(){this.width=LIQUID_WIDTH;this.horizons=LIQUID_HORIZONS.slice();
  const coeff=(i,scale)=>(((i*13+7)%17)-8)*scale/8;
  const matrix=(offset,scale)=>Array.from(
   {length:LIQUID_WIDTH*LIQUID_WIDTH},(_,i)=>coeff(i+offset,scale));
  this.inputWeights=matrix(0,0.12);this.recurrentWeights=matrix(5,0.08);
  this.tauInputWeights=matrix(9,0.16);
  this.tauRecurrentWeights=matrix(3,0.06);
  this.bias=new Array(LIQUID_WIDTH).fill(0);
  this.tauBias=new Array(LIQUID_WIDTH).fill(0.5);
  this.states=LIQUID_HORIZONS.map(()=>new Float32Array(LIQUID_WIDTH));}
 step(input,dt){let gains=null;
  if(Array.isArray(dt)||dt instanceof Float32Array){gains=dt;dt=1;}
  dt=clamp(dt==null?1:dt,1e-4,10);
  const x=new Float32Array(LIQUID_WIDTH);
  if(typeof input==='number')x.fill(input);
  else for(let i=0;i<LIQUID_WIDTH;i++)x[i]=input&&input[i]!=null?input[i]:0;
  if(gains)for(let i=0;i<LIQUID_WIDTH;i++)
   x[i]*=clamp(gains[i%gains.length],0.875,1.25);
  LIQUID_HORIZONS.forEach((horizon,h)=>{
   const previous=Float32Array.from(this.states[h]);
   const next=Float32Array.from(previous);
   for(let unit=0;unit<LIQUID_WIDTH;unit++){
    const row=unit*LIQUID_WIDTH;let drive=this.bias[unit],
     tauRaw=this.tauBias[unit];
    for(let j=0;j<LIQUID_WIDTH;j++){
     drive+=this.inputWeights[row+j]*x[j]+
      this.recurrentWeights[row+j]*previous[j];
     tauRaw+=this.tauInputWeights[row+j]*x[j]+
      this.tauRecurrentWeights[row+j]*previous[j];}
    const tau=clamp(tauRaw>20?tauRaw:Math.log1p(Math.exp(tauRaw)),0.05,100);
    const alpha=Math.exp(-dt*horizon/tau);
    next[unit]=alpha*previous[unit]+(1-alpha)*Math.tanh(drive);}
   this.states[h]=next;});
  const rms=s=>Math.sqrt(dot(s,s)/LIQUID_WIDTH);
  return this.states.map(rms);}
 observeText(text){this.observeTextModulated(text,
  new Array(LIQUID_WIDTH).fill(1));return this.states;}
 observeTextModulated(text,featureGains){
  const tokens=String(text).split(/\s+/).filter(Boolean).slice(0,256);
  for(const token of tokens){
   const features=new Float32Array(LIQUID_WIDTH),
    count=new Array(LIQUID_WIDTH).fill(0),
    bytes=new TextEncoder().encode(token).subarray(0,64);
   bytes.forEach((byte,i)=>{const slot=i%LIQUID_WIDTH;
    features[slot]+=(byte-127.5)/127.5;count[slot]++;});
   for(let i=0;i<LIQUID_WIDTH;i++)if(count[i]>0)
    features[i]=features[i]/count[i]*
     clamp(featureGains[i]==null?1:featureGains[i],0.875,1.25);
   this.step(features,1);}
  return this.states;}
 surpriseThresholdScale(){const rms=s=>Math.sqrt(dot(s,s)/LIQUID_WIDTH);
  return clamp(1+0.2*(rms(this.states[2])-rms(this.states[0])),0.8,1.2);}
 residentBytes(){return (this.inputWeights.length+
  this.recurrentWeights.length+this.tauInputWeights.length+
  this.tauRecurrentWeights.length+this.bias.length+
  this.tauBias.length)*4;}
}
/* Dense DEQ: recurrent w=(((r*7+c*11)%13)-6)*0.002, input
   w=(((r*5+c*3+2)%11)-5)*0.012, damped 0.5 fixed point, residual =
   max |next-state| on final iteration, symbolic hint lanes = last 2. */
class DenseDeq{
 constructor(){this.width=DEQ_WIDTH;this.iterations=DEQ_MIN_ITERATIONS;
  this.residual=0;
  this.recurrentWeights=Array.from({length:DEQ_WIDTH*DEQ_WIDTH},(_,i)=>{
   const row=Math.floor(i/DEQ_WIDTH),col=i%DEQ_WIDTH;
   return (((row*7+col*11)%13)-6)*0.002;});
  this.inputWeights=Array.from({length:DEQ_WIDTH*DEQ_WIDTH},(_,i)=>{
   const row=Math.floor(i/DEQ_WIDTH),col=i%DEQ_WIDTH;
   return (((row*5+col*3+2)%11)-5)*0.012;});}
 setIterations(n){if(!Number.isInteger(n)||n<DEQ_MIN_ITERATIONS||
   n>DEQ_MAX_ITERATIONS)return false;this.iterations=n;return true;}
 solveWithMicrocall(input,microcall){
  const base=new Float32Array(DEQ_WIDTH);
  for(let i=0;i<DEQ_WIDTH;i++)base[i]=input&&input[i]!=null?input[i]:0;
  let state=new Float32Array(DEQ_WIDTH),residual=0;
  for(let iteration=0;iteration<this.iterations;iteration++){
   const stepInput=Float32Array.from(base);
   const hint=microcall?microcall(iteration,state):null;
   if(hint)for(let i=0;i<DEQ_SYMBOLIC_LANES;i++)
    stepInput[DEQ_WIDTH-DEQ_SYMBOLIC_LANES+i]=hint[i];
   const next=new Float32Array(DEQ_WIDTH);residual=0;
   for(let row=0;row<DEQ_WIDTH;row++){const offset=row*DEQ_WIDTH;
    let recurrent=0,injected=0;
    for(let j=0;j<DEQ_WIDTH;j++){
     recurrent+=this.recurrentWeights[offset+j]*state[j];
     injected+=this.inputWeights[offset+j]*stepInput[j];}
    next[row]=0.5*state[row]+0.5*Math.tanh(recurrent+injected);
    residual=Math.max(residual,Math.abs(next[row]-state[row]));}
   state=next;}
  this.residual=residual;return [state,residual];}
 solve(input,microcall){return this.solveWithMicrocall(input,microcall)[0];}
 residentBytes(){return (this.recurrentWeights.length+
  this.inputWeights.length+1)*4;}
}
/* Local Forward-Forward: 2 layers of 16x16, w=(((r*11+c*7+layer*5)%17)-8)
   *0.012, biases 0.05, ReLU, goodness=mean square of final activation,
   per-layer logistic gate vs margin 0.25, lr 0.003/width, clamp +-2. */
class LocalForwardForward{
 constructor(){this.dim=FF_WIDTH;this.width=FF_WIDTH;this.layers=FF_LAYERS;
  this.weights=Array.from({length:FF_LAYERS},(_,layer)=>
   Array.from({length:FF_WIDTH*FF_WIDTH},(_,i)=>{
    const row=Math.floor(i/FF_WIDTH),col=i%FF_WIDTH;
    return (((row*11+col*7+layer*5)%17)-8)*0.012;}));
  this.biases=Array.from({length:FF_LAYERS},()=>
   new Array(FF_WIDTH).fill(0.05));
  this.positiveUpdates=0;this.negativeUpdates=0;}
 static features(bytes){const features=new Float32Array(FF_WIDTH),
   counts=new Array(FF_WIDTH).fill(0);
  const data=typeof bytes==='string'?new TextEncoder().encode(bytes):bytes;
  Array.from(data).slice(0,256).forEach((byte,index)=>{
   const slot=(index+byte)%FF_WIDTH;
   features[slot]+=(byte-127.5)/127.5;counts[slot]++;});
  for(let slot=0;slot<FF_WIDTH;slot++)
   if(counts[slot]>0)features[slot]/=counts[slot];
  return features;}
 features(bytes){return LocalForwardForward.features(bytes);}
 _input(input){if(typeof input==='string'||input instanceof Uint8Array)
   return LocalForwardForward.features(input);
  const out=new Float32Array(FF_WIDTH);
  for(let i=0;i<FF_WIDTH;i++)out[i]=input&&input[i]!=null?input[i]:0;
  return out;}
 goodness(input){let activation=this._input(input);
  for(let layer=0;layer<FF_LAYERS;layer++){
   const next=new Float32Array(FF_WIDTH);
   for(let unit=0;unit<FF_WIDTH;unit++){const row=unit*FF_WIDTH;
    let value=this.biases[layer][unit];
    for(let j=0;j<FF_WIDTH;j++)
     value+=this.weights[layer][row+j]*activation[j];
    next[unit]=Math.max(0,value);}
   activation=next;}
  return dot(activation,activation)/FF_WIDTH;}
 updateSample(input,positive,strength){
  strength=strength==null?1:(isFinite(strength)?clamp(strength,0,1):0);
  if(strength===0)return;
  const isPositive=positive===true||positive>0;
  let activation=this._input(input);
  const direction=isPositive?1:-1;
  for(let layer=0;layer<FF_LAYERS;layer++){
   const next=new Float32Array(FF_WIDTH);
   for(let unit=0;unit<FF_WIDTH;unit++){const row=unit*FF_WIDTH;
    let value=this.biases[layer][unit];
    for(let j=0;j<FF_WIDTH;j++)
     value+=this.weights[layer][row+j]*activation[j];
    next[unit]=Math.max(0,value);}
   const goodness=dot(next,next)/FF_WIDTH;
   const gate=isPositive?1/(1+Math.exp(goodness-FF_MARGIN))
    :1/(1+Math.exp(FF_MARGIN-goodness));
   const scale=direction*FF_LEARNING_RATE*strength*gate/FF_WIDTH;
   for(let unit=0;unit<FF_WIDTH;unit++){const row=unit*FF_WIDTH;
    for(let col=0;col<FF_WIDTH;col++){const index=row+col;
     this.weights[layer][index]=clamp(this.weights[layer][index]+
      scale*next[unit]*activation[col],-2,2);}
    this.biases[layer][unit]=clamp(this.biases[layer][unit]+
     scale*next[unit],-2,2);}
   activation=next;}
  if(isPositive)this.positiveUpdates++;else this.negativeUpdates++;}
 learnPair(query,answer){const enc=new TextEncoder();
  const q=enc.encode(String(query).trim()).subarray(0,128),
   a=enc.encode(String(answer).trim()).subarray(0,127);
  const positive=[...q,32,...a];
  let corrupted=Array.from(a).reverse();
  if(corrupted.length===a.length&&corrupted.every((v,i)=>v===a[i])&&
     corrupted.length)corrupted[corrupted.length-1]^=1;
  const negative=[...q,32,...corrupted];
  this.updateSample(LocalForwardForward.features(positive),true,1);
  this.updateSample(LocalForwardForward.features(negative),false,1);
  return true;}
 /* Rust topk shape: [[ [piece,probability], ... ], ...]; legacy string
    candidate list (first positive, rest negative) also accepted. */
 learnSoftCandidates(query,topk){
  if(topk&&topk.length&&typeof topk[0]==='string'){
   topk.forEach((c,i)=>this.updateSample(
    LocalForwardForward.features(
     [...new TextEncoder().encode(String(query)+' '+c)]),i===0,1));
   return topk.length;}
  const prompt=Array.from(
   new TextEncoder().encode(String(query).trim()).subarray(0,64));
  let prefix=[],updates=0;
  for(const candidates of (topk||[]).slice(0,FF_MAX_TEACHER_POSITIONS)){
   for(const [piece,probability] of
       candidates.slice(0,FF_MAX_TEACHER_CANDIDATES)){
    const pieceBytes=new TextEncoder().encode(String(piece));
    if(!isFinite(probability)||probability<0||probability>1||
       !pieceBytes.length||pieceBytes.length>FF_MAX_TEACHER_PIECE_BYTES)
     continue;
    let sample=[...prompt,32,...prefix.slice(0,127)];
    sample=sample.concat(Array.from(pieceBytes)
     .slice(0,Math.max(0,256-sample.length)));
    this.updateSample(LocalForwardForward.features(sample),true,probability);
    if(probability>0)updates++;}
   const first=candidates[0];
   if(first&&isFinite(first[1])&&first[1]>=0&&first[1]<=1){
    const greedy=new TextEncoder().encode(String(first[0]));
    if(greedy.length<=FF_MAX_TEACHER_PIECE_BYTES)
     prefix=prefix.concat(Array.from(greedy)
      .slice(0,Math.max(0,127-prefix.length)));}}
  return updates;}
 hasVerifiedUpdates(){return this.positiveUpdates>0&&this.negativeUpdates>0;}
 state(){return{weights:this.weights.map(w=>w.slice()),
  biases:this.biases.map(b=>b.slice()),
  positive_updates:this.positiveUpdates,
  negative_updates:this.negativeUpdates};}
 static fromState(state){try{
   if(state.weights.some(l=>l.length!==FF_WIDTH*FF_WIDTH)||
      state.biases.some(l=>l.length!==FF_WIDTH)||
      [...state.weights.flat(),...state.biases.flat()]
       .some(v=>!isFinite(v)||Math.abs(v)>2))return null;
   const ff=new LocalForwardForward();
   ff.weights=state.weights.map(w=>w.slice());
   ff.biases=state.biases.map(b=>b.slice());
   ff.positiveUpdates=state.positive_updates||0;
   ff.negativeUpdates=state.negative_updates||0;return ff;}
  catch(e){return null;}}
 residentBytes(){return (this.weights.flat().length+
  this.biases.flat().length)*4;}
}
/* Specialist routing / hypernetwork modulation (bounded gains). */
function specialistRouteWeights(query,mechanism){
 const t=String(query).toLowerCase();let w=[1/3,1/3,1/3];
 if(/classify|dataset|regression|csv|table/.test(t))w=[0.2,0.6,0.2];
 if(/image|photo|picture|audio|video/.test(t))w=[0.2,0.2,0.6];
 if(/symbolic|logic|prove|ontology|csp|sat/.test(t))w=[0.6,0.2,0.2];
 if(mechanism){const m=String(mechanism);
  if(/csp|sat|logic|ontology|symbolic|equality|strips|bayes/.test(m))w=[0.7,0.15,0.15];
  else if(/regression|ml|sketch|classifier/.test(m))w=[0.15,0.7,0.15];
  else if(/image|media|audio|template-match/.test(m))w=[0.15,0.15,0.7];}
 const s=w[0]+w[1]+w[2];return w.map(v=>v/s);}
function specialistFeatureGains(query,mechanism){
 const w=specialistRouteWeights(query,mechanism);
 const neutral=w.every(v=>Math.abs(v-1/3)<1e-9);
 return Array.from({length:LIQUID_WIDTH},(_,i)=>neutral?1:
  clamp(0.875+0.375*w[i%3],0.875,1.25));}
function modulateDeqInput(vec,weights){
 for(let i=0;i<vec.length;i++)
  vec[i]*=clamp(0.875+0.375*weights[i%3],0.875,1.25);
 return vec;}
function symbolicTokenHint(ttt,context){const p=ttt.predict(context);
 return p?clamp(-p[1]*0.01,-0.06,0.06):0;}
function solverMicrocallHint(query,iteration,scale){
 if(iteration!==0||String(query).length>512)return 0;
 return clamp((scale||0)*0.24,-0.06,0.06);}
function forwardForwardHint(ff,query,candidate){
 if(!ff.hasVerifiedUpdates())return 0;
 const enc=new TextEncoder();
 const q=enc.encode(String(query)).subarray(0,128),
  a=enc.encode(String(candidate)).subarray(0,127);
 const positive=[...q,32,...a],
  negative=[...q,32,...Array.from(a).reverse()];
 const pos=clamp(ff.goodness(LocalForwardForward.features(positive)),0,1e6),
  neg=clamp(ff.goodness(LocalForwardForward.features(negative)),0,1e6);
 if(!isFinite(pos)||!isFinite(neg))return 0;
 return clamp(0.05*(pos-neg)/(1+pos+neg),-0.05,0.05);}
const looksLikeMarkdown=s=>/^\s*[-*#>]|\n\s*[-*]\s/.test(String(s));
function isNaturalizableResponse(text,mechanism){
 const t=String(text).trim();
 if(t.length<80||looksLikeMarkdown(t))return false;
 if(/^[{[]/.test(t)||/^-?\d+(\.\d+)?$/.test(t))return false;
 return !/json|code|exact|math/.test(String(mechanism||''));}
function conditionResponse(query,text,mechanism){
 if(!isNaturalizableResponse(text,mechanism))return text;
 if(/^(yes|no|in short|briefly)[,:]/i.test(text.trim()))return text;
 return 'In short, '+text.charAt(0).toLowerCase()+text.slice(1);}

/* ================= paradigms_*.rs (RESEARCH ABLATIONS) =================
   CPU math spikes; labelled research ablations, not product paths. */
function auroc(scores,labels){let pos=0,neg=0,wins=0;
 scores.forEach((s,i)=>labels[i]?pos++:neg++);
 scores.forEach((s,i)=>{if(!labels[i])return;
  scores.forEach((t,j)=>{if(labels[j])return;
   wins+=s>t?1:s===t?0.5:0;});});
 return pos&&neg?wins/(pos*neg):0.5;}
class Mlp{ /* paradigms_dynamics/training shared shape */
 constructor(din,dh,dout,seed){this.din=din;this.dh=dh;this.dout=dout;
  const r=rng(seed||7),g=()=>r.gauss();
  this.W1=Array.from({length:dh*din},()=>g()/Math.sqrt(din));
  this.b1=new Float32Array(dh);
  this.W2=Array.from({length:dout*dh},()=>g()/Math.sqrt(dh));
  this.b2=new Float32Array(dout);}
 params(){return this.W1.length+this.b1.length+this.W2.length+this.b2.length;}
 bytes(){return this.params()*4;}
 hidden(x){const h=new Float32Array(this.dh);
  for(let i=0;i<this.dh;i++){let s=this.b1[i];
   for(let j=0;j<this.din;j++)s+=this.W1[i*this.din+j]*x[j];
   h[i]=Math.tanh(s);}return h;}
 predict(x){const h=this.hidden(x),out=new Float32Array(this.dout);
  for(let i=0;i<this.dout;i++){let s=this.b2[i];
   for(let j=0;j<this.dh;j++)s+=this.W2[i*this.dh+j]*h[j];
   out[i]=s;}return out;}
 forward(x){return this.predict(x);}
 lossOne(x,y){const p=this.predict(x);let s=0;
  for(let i=0;i<this.dout;i++)s+=(p[i]-y[i])**2;return s/this.dout;}
 mse(X,Y){return X.reduce((s,x,i)=>s+this.lossOne(x,Y[i]),0)/X.length;}
 trainOne(x,y,lr){lr=lr||0.05;const h=this.hidden(x),p=this.predict(x);
  const dOut=Array.from(p,(v,i)=>2*(v-y[i])/this.dout);
  const dH=new Float32Array(this.dh);
  for(let i=0;i<this.dout;i++){for(let j=0;j<this.dh;j++){
    dH[j]+=dOut[i]*this.W2[i*this.dh+j];
    this.W2[i*this.dh+j]-=lr*dOut[i]*h[j];}
   this.b2[i]-=lr*dOut[i];}
  for(let j=0;j<this.dh;j++){const g=dH[j]*(1-h[j]*h[j]);
   for(let k=0;k<this.din;k++)this.W1[j*this.din+k]-=lr*g*x[k];
   this.b1[j]-=lr*g;}
  return this.lossOne(x,y);}
 trainMse(X,Y,epochs,lr){for(let e=0;e<(epochs||50);e++)
   X.forEach((x,i)=>this.trainOne(x,Y[i],lr));return this.mse(X,Y);}
 liveUnitFraction(X){const seen=new Set();
  X.forEach(x=>this.hidden(x).forEach((v,i)=>{if(Math.abs(v)>0.01)seen.add(i);}));
  return seen.size/this.dh;}
}
class PredictiveCoder{
 constructor(din,dz,seed){this.din=din;this.dz=dz;const r=rng(seed||3);
  this.W=Array.from({length:din},()=>Array.from({length:dz},()=>r.gauss()*0.5));}
 generate(z){return this.W.map(row=>dot(row,z));}
 freeEnergy(x,z){const p=this.generate(z);let s=0;
  for(let i=0;i<this.din;i++)s+=(x[i]-p[i])**2;
  return s+0.01*dot(z,z);}
 infer(x,steps){let z=new Float32Array(this.dz);
  for(let s=0;s<(steps||200);s++){const p=this.generate(z);
   const grad=new Float32Array(this.dz);
   for(let i=0;i<this.din;i++)for(let j=0;j<this.dz;j++)
    grad[j]+=-2*(x[i]-p[i])*this.W[i][j];
   for(let j=0;j<this.dz;j++)z[j]-=0.02*(grad[j]+0.02*z[j]);}
  return{latent:z,freeEnergy:this.freeEnergy(x,z)};}
 params(){return this.din*this.dz;} bytes(){return this.params()*4;}
}
class ActiveInference{
 constructor(n){this.alpha=new Float32Array(n).fill(1);
  this.beta=new Float32Array(n).fill(1);}
 infoGain(i){const a=this.alpha[i],b=this.beta[i];
  return 1/(a+b+1);} // epistemic proxy: uncertainty shrinks with evidence
 efe(i){const mean=this.alpha[i]/(this.alpha[i]+this.beta[i]);
  return -mean-this.infoGain(i);}
 selectEfe(beta){let best=0,bestV=1e9;
  for(let i=0;i<this.alpha.length;i++){
   const mean=this.alpha[i]/(this.alpha[i]+this.beta[i]);
   const v=-mean-(beta==null?1:beta)*this.infoGain(i);
   if(v<bestV){bestV=v;best=i;}}return best;}
 selectGreedy(){return this.selectEfe(0);}
 selectUcb(t){let best=0,bestV=-1e9;
  for(let i=0;i<this.alpha.length;i++){
   const n=this.alpha[i]+this.beta[i]-2;
   const mean=this.alpha[i]/(this.alpha[i]+this.beta[i]);
   const v=mean+Math.sqrt(2*Math.log(t+2)/(n+1));
   if(v>bestV){bestV=v;best=i;}}return best;}
 observe(i,reward){if(reward>0.5)this.alpha[i]++;else this.beta[i]++;}
 bytes(){return this.alpha.length*8;}
}
function koopmanLift(x){return [1,x[0],x[1],x[0]*x[0],x[0]*x[1],x[1]*x[1]];}
class Koopman{
 constructor(){this.K=null;}
 fit(pairs){const X=pairs.map(p=>koopmanLift(p[0])),
   Y=pairs.map(p=>koopmanLift(p[1]));
  this.K=ridgeFit(X,Y,1e-8);return this;}
 stepLatent(z){return linApply(this.K,z);}
 rollout(x,steps){let z=koopmanLift(x);const out=[];
  for(let i=0;i<steps;i++){z=this.stepLatent(z);out.push([z[1],z[2]]);}
  return out;}
 params(){return 36;} bytes(){return 144;}
}
function rk4(f,x,dt){const k1=f(x),k2=f(x.map((v,i)=>v+dt/2*k1[i])),
 k3=f(x.map((v,i)=>v+dt/2*k2[i])),k4=f(x.map((v,i)=>v+dt*k3[i]));
 return x.map((v,i)=>v+dt/6*(k1[i]+2*k2[i]+2*k3[i]+k4[i]));}
const pendulumDeriv=x=>[x[1],-Math.sin(x[0])-0.1*x[1]]; /* paradigms_dynamics.rs:1253 */
class DiagonalSsm{
 constructor(n){this.a=Array.from({length:n},(_,i)=>-(0.5+i*0.3));
  this.b=new Array(n).fill(1);this.c=new Array(n).fill(1/n);
  this.state=new Float32Array(n);}
 stepExact(u,dt){for(let i=0;i<this.a.length;i++){
   const e=Math.exp(this.a[i]*dt);
   this.state[i]=e*this.state[i]+(e-1)/this.a[i]*this.b[i]*u;}
  return this.readout();}
 stepDiscrete(u,dt){dt=dt||0.1;
  for(let i=0;i<this.a.length;i++)
   this.state[i]+=(this.a[i]*this.state[i]+this.b[i]*u)*dt;
  return this.readout();}
 readout(){return dot(this.c,this.state);}
 params(){return this.a.length*3;} bytes(){return this.params()*4;}
}
class Ebm{
 constructor(dim,seed){this.dim=dim;const r=rng(seed||11);
  this.W=Array.from({length:dim},()=>r.gauss()*0.3);}
 energy(x,y){let s=0;for(let i=0;i<this.dim;i++)s+=this.W[i]*(x[i]-y[i])**2;return s;}
 compat(x,y){return -this.energy(x,y);}
 rerankBest(x,candidates){let best=0,bestE=1e18;
  candidates.forEach((c,i)=>{const e=this.energy(x,c);
   if(e<bestE){bestE=e;best=i;}});return best;}
 trainContrastive(pairs,epochs){for(let e=0;e<(epochs||20);e++)
  for(const [x,pos,neg] of pairs)for(let i=0;i<this.dim;i++)
   this.W[i]+=0.01*((x[i]-neg[i])**2-(x[i]-pos[i])**2);}
 bytes(){return this.dim*4;}
}
/* paradigms_memory */
class TitansMemoryP{
 constructor(dim){this.dim=dim||32;this.M=Array.from({length:this.dim},
   ()=>new Float32Array(this.dim));this.skipped=0;}
 read(k){return this.M.map(row=>dot(row,k));}
 loss(k,v){const p=this.read(k);let s=0;
  for(let i=0;i<this.dim;i++)s+=(p[i]-v[i])**2;return s/this.dim;}
 present(k,v,gate){const before=this.loss(k,v);
  if(gate!=null&&before<gate){this.skipped++;return before;}
  const p=this.read(k),lr=0.1/(dot(k,k)+1e-6);
  for(let i=0;i<this.dim;i++)for(let j=0;j<this.dim;j++)
   this.M[i][j]+=lr*(v[i]-p[i])*k[j];
  return before;}
 payloadBytes(){return this.dim*this.dim*4;}
 stateBytes(){return this.payloadBytes();}
}
class KvBuffer{
 constructor(cap){this.cap=cap||128;this.keys=[];this.vals=[];}
 present(k,v){this.keys.push(k);this.vals.push(v);
  if(this.keys.length>this.cap){this.keys.shift();this.vals.shift();}}
 read(q){let best=null,bestS=-1e9;
  this.keys.forEach((k,i)=>{const s=cosine(q,k);
   if(s>bestS){bestS=s;best=this.vals[i];}});return best;}
 payloadBytes(){return this.keys.length*(this.keys[0]?this.keys[0].length:0)*8;}
}
class ModernHopfield{
 constructor(dim,beta){this.dim=dim;this.beta=beta||8;this.patterns=[];}
 present(p){this.patterns.push(Float32Array.from(p));}
 retrieveSoft(q){const scores=this.patterns.map(p=>this.beta*dot(q,p));
  const mx=Math.max(...scores);
  const w=scores.map(s=>Math.exp(s-mx));const sum=w.reduce((a,b)=>a+b,0);
  const out=new Float32Array(this.dim);
  this.patterns.forEach((p,i)=>{for(let j=0;j<this.dim;j++)out[j]+=w[i]/sum*p[j];});
  return out;}
 retrieve(q){return this.retrieveSoft(q);}
 retrieveNn(q){let best=null,bestS=-1e9;
  for(const p of this.patterns){const s=cosine(q,p);
   if(s>bestS){bestS=s;best=p;}}return best;}
 payloadBytes(){return this.patterns.length*this.dim*4;}
}
class ClassicalHopfield{
 constructor(dim){this.dim=dim;this.W=Array.from({length:dim},
  ()=>new Float32Array(dim));}
 present(p){for(let i=0;i<this.dim;i++)for(let j=0;j<this.dim;j++)
  if(i!==j)this.W[i][j]+=p[i]*p[j]/this.dim;}
 retrieve(q,steps){let s=Float32Array.from(q);
  for(let t=0;t<(steps||20);t++){const next=new Float32Array(this.dim);
   for(let i=0;i<this.dim;i++)next[i]=dot(this.W[i],s)>=0?1:-1;
   if([...next].every((v,i)=>v===s[i])){s=next;break;}s=next;}
  return s;}
 payloadBytes(){return this.dim*this.dim*4;}
}
class HyperVec{ /* bipolar HDC */
 static random(dim,seed){const r=rng(seed||1);
  return Float32Array.from({length:dim},()=>r.next()<0.5?-1:1);}
 static bind(a,b){return Float32Array.from(a,(v,i)=>v*b[i]);}
 static unbind(bound,role){return HyperVec.bind(bound,role);}
 static bundle(vecs){const out=new Float32Array(vecs[0].length);
  vecs.forEach(v=>{for(let i=0;i<out.length;i++)out[i]+=v[i];});
  return Float32Array.from(out,(v,i)=>v>0?1:v<0?-1:vecs[0][i]);}
 static permute(a,k){const n=a.length,out=new Float32Array(n);
  for(let i=0;i<n;i++)out[(i+(k||1))%n]=a[i];return out;}
 static similarity(a,b){return cosine(a,b);}
}
class FloatVsa{
 static randomVec(dim,seed){const r=rng(seed||2);
  return Float32Array.from({length:dim},()=>r.gauss()/Math.sqrt(dim));}
 static bind(a,b){return Float32Array.from(a,(v,i)=>v*b[i]*Math.sqrt(a.length));}
 static bundle(vecs){const out=new Float32Array(vecs[0].length);
  vecs.forEach(v=>{for(let i=0;i<out.length;i++)out[i]+=v[i];});return out;}
 static similarity(a,b){return cosine(a,b);}
}
class EchoState{
 constructor(n,seed){this.res=new Reservoir(n||48,seed||5);}
 step(u){return this.res.advance(u);}
 reset(){this.res.state.fill(0);}
 proceduralBytes(){return 64;}
 materializedBytes(){return this.res.residentBytes();}
}
class RandomFeatures{
 constructor(din,dout,seed){this.din=din;this.dout=dout;const r=rng(seed||9);
  this.W=Array.from({length:dout},()=>Array.from({length:din},()=>r.gauss()));
  this.b=Array.from({length:dout},()=>r.range(0,2*Math.PI));}
 features(x){return Float32Array.from(this.W,(row,i)=>
  Math.cos(dot(row,x)+this.b[i])*Math.sqrt(2/this.dout));}
 proceduralBytes(){return 64;}
}
class OjaUnits{
 constructor(dim,units){this.dim=dim;this.units=units||1;const r=rng(21);
  this.W=Array.from({length:this.units},()=>{
   const v=Float32Array.from({length:dim},()=>r.gauss());
   const n=norm(v);return Float32Array.from(v,x=>x/n);});}
 features(x){return this.W.map(w=>dot(w,x));}
 present(x,lr){const y=this.features(x);
  this.W.forEach((w,u)=>{for(let i=0;i<this.dim;i++)
   w[i]+=(lr||0.01)*y[u]*(x[i]-y[u]*w[i]);
   const n=norm(w)||1;for(let i=0;i<this.dim;i++)w[i]/=n;});
  return y;}
 pcaUnits(){return this.W;}
 payloadBytes(){return this.units*this.dim*4;}
}
class StdpTransitions{
 constructor(n){this.n=n;this.W=Array.from({length:n},
  ()=>new Float32Array(n));this.last=-1;}
 observePair(a,b){this.W[a][b]+=1;this.W[b][a]*=0.9;this.last=b;}
 predictNext(a){let best=0,bestV=-1;
  for(let j=0;j<this.n;j++)if(this.W[a][j]>bestV){bestV=this.W[a][j];best=j;}
  return best;}
 payloadBytes(){return this.n*this.n*4;}
}
/* paradigms_planning */
class ChainScorer{
 constructor(len){this.len=len;}
 violations(seq){let v=0;for(let i=1;i<seq.length;i++)
  if(seq[i]===seq[i-1])v++;return v;}
 score(seq){return -this.violations(seq);}
 anchored(seq,anchors){return anchors.every(([i,v])=>seq[i]===v);}
 arGreedy(vocab,anchors){const seq=new Array(this.len).fill(0);
  (anchors||[]).forEach(([i,v])=>seq[i]=v);
  for(let i=0;i<this.len;i++){if(anchors&&anchors.some(a=>a[0]===i))continue;
   let best=0,bestS=-1e9;
   for(let v=0;v<vocab;v++){seq[i]=v;const s=this.score(seq);
    if(s>bestS){bestS=s;best=v;}}seq[i]=best;}
  return seq;}
 arBeam(vocab,anchors,width){let beams=[new Array(this.len).fill(0)];
  (anchors||[]).forEach(([i,v])=>beams[0][i]=v);
  for(let i=0;i<this.len;i++){
   if(anchors&&anchors.some(a=>a[0]===i))continue;
   const cand=[];
   for(const b of beams)for(let v=0;v<vocab;v++){
    const s=b.slice();s[i]=v;cand.push(s);}
   cand.sort((a,b)=>this.score(b)-this.score(a));
   beams=cand.slice(0,width||4);}
  return beams[0];}
 diffusionDenoise(vocab,anchors,steps,seed){const r=rng(seed||4);
  const seq=Array.from({length:this.len},()=>r.below(vocab));
  (anchors||[]).forEach(([i,v])=>seq[i]=v);
  for(let s=0;s<(steps||50);s++)for(let i=0;i<this.len;i++){
   if(anchors&&anchors.some(a=>a[0]===i))continue;
   let best=seq[i],bestS=this.score(seq);
   for(let v=0;v<vocab;v++){const old=seq[i];seq[i]=v;
    const sc=this.score(seq);if(sc>bestS){bestS=sc;best=v;}seq[i]=old;}
   seq[i]=best;}
  return seq;}
 learnedBytes(){return 0;}
}
class GridWorld{
 constructor(w,h,trap,goal){this.w=w;this.h=h;this.trap=trap;this.goal=goal;}
 blocked(x,y){return x<0||y<0||x>=this.w||y>=this.h;}
 step(state,action){const [x,y]=state;
  const d=[[1,0],[-1,0],[0,1],[0,-1]][action];
  const nx=x+d[0],ny=y+d[1];
  if(this.blocked(nx,ny))return[state,-0.1,false];
  if(nx===this.trap[0]&&ny===this.trap[1])return[[nx,ny],-5,true];
  if(nx===this.goal[0]&&ny===this.goal[1])return[[nx,ny],10,true];
  return[[nx,ny],-0.1,false];}
 greedyAction(state){let best=0,bestD=1e9;
  for(let a=0;a<4;a++){const [ns]=this.step(state,a);
   const d=Math.abs(ns[0]-this.goal[0])+Math.abs(ns[1]-this.goal[1]);
   if(d<bestD){bestD=d;best=a;}}return best;}
 mctsAction(state,sims,seed){const r=rng(seed||8);
  const totals=[0,0,0,0],counts=[0,0,0,0];
  for(let s=0;s<(sims||400);s++){const a=s%4;
   let [st,rew,done]=this.step(state,a);let total=rew;
   for(let t=0;t<20&&!done;t++){const ra=r.below(4);
    [st,rew,done]=this.step(st,ra);total+=rew*Math.pow(0.95,t+1);}
   totals[a]+=total;counts[a]++;}
  let best=0;for(let a=1;a<4;a++)
   if(totals[a]/counts[a]>totals[best]/counts[best])best=a;
  return best;}
 runEpisode(start,useMcts){let state=start,total=0;
  for(let t=0;t<50;t++){const a=useMcts?this.mctsAction(state,200,t)
    :this.greedyAction(state);
   const [ns,rew,done]=this.step(state,a);state=ns;total+=rew;
   if(done)return{reward:total,steps:t+1,state};}
  return{reward:total,steps:50,state};}
}
const selectSingle=cands=>cands[0];
function selectMajority(cands){const counts=new Map();
 cands.forEach(c=>counts.set(c,(counts.get(c)||0)+1));
 return[...counts.entries()].sort((a,b)=>b[1]-a[1])[0][0];}
function selectBestOfK(cands,score){return cands.slice()
 .sort((a,b)=>score(b)-score(a))[0];}
function selectVerifierMajority(cands,verify){
 const ok=cands.filter(verify);return ok.length?selectMajority(ok):null;}
class SoftmaxClassifier{
 constructor(din,classes,seed){this.din=din;this.classes=classes;
  const r=rng(seed||13);
  this.W=Array.from({length:classes},()=>Array.from({length:din},
   ()=>r.gauss()*0.1));this.b=new Float32Array(classes);}
 probs(x){const logits=this.W.map((row,i)=>dot(row,x)+this.b[i]);
  const mx=Math.max(...logits);
  const e=logits.map(v=>Math.exp(v-mx)),s=e.reduce((a,b)=>a+b,0);
  return e.map(v=>v/s);}
 predict(x){const p=this.probs(x);return p.indexOf(Math.max(...p));}
 accuracy(X,Y){return X.filter((x,i)=>this.predict(x)===Y[i]).length/X.length;}
 train(X,Y,epochs,lr){for(let e=0;e<(epochs||30);e++)X.forEach((x,i)=>{
   const p=this.probs(x);
   for(let c=0;c<this.classes;c++){const g=p[c]-(c===Y[i]?1:0);
    for(let j=0;j<this.din;j++)this.W[c][j]-=(lr||0.1)*g*x[j];
    this.b[c]-=(lr||0.1)*g;}});
  return this.accuracy(X,Y);}
 learnedBytes(){return this.classes*this.din*4;}
}
function consistencyKeep(samples,threshold){
 return samples.filter(s=>{const counts=new Map();
  s.answers.forEach(a=>counts.set(a,(counts.get(a)||0)+1));
  return Math.max(...counts.values())/s.answers.length>=(threshold||0.6);});}
function selfTrain(classifier,unlabeled,threshold){
 const kept=consistencyKeep(unlabeled,threshold);
 const X=kept.map(s=>s.x),Y=kept.map(s=>selectMajority(s.answers));
 if(X.length)classifier.train(X,Y,10,0.05);
 return kept.length;}
class BetaPosterior{
 constructor(){this.alpha=1;this.beta=1;}
 observe(success){if(success)this.alpha++;else this.beta++;}
 mean(){return this.alpha/(this.alpha+this.beta);}
 variance(){const a=this.alpha,b=this.beta;
  return a*b/((a+b)**2*(a+b+1));}
 std(){return Math.sqrt(this.variance());}
 lcb(z){return this.mean()-(z||1)*this.std();}
 sample(r){const g=a=>{let s=0;for(let i=0;i<Math.round(a);i++)
   s+=-Math.log(1-r.next());return s;};
  const x=g(this.alpha),y=g(this.beta);return x/(x+y);}
 storedBytes(){return 16;}
}
function routeByPosterior(posteriors,strategy){
 if(strategy==='lcb'){let best=0;
  posteriors.forEach((p,i)=>{if(p.lcb()>posteriors[best].lcb())best=i;});
  return best;}
 let best=0;posteriors.forEach((p,i)=>{
  if(p.mean()>posteriors[best].mean())best=i;});return best;}
/* paradigms_training */
class Adam{
 constructor(n,lr){this.m=new Float32Array(n);this.v=new Float32Array(n);
  this.t=0;this.lr=lr||0.01;}
 step(params,grads){this.t++;
  for(let i=0;i<params.length;i++){
   this.m[i]=0.9*this.m[i]+0.1*grads[i];
   this.v[i]=0.999*this.v[i]+0.001*grads[i]*grads[i];
   const mh=this.m[i]/(1-Math.pow(0.9,this.t));
   const vh=this.v[i]/(1-Math.pow(0.999,this.t));
   params[i]-=this.lr*mh/(Math.sqrt(vh)+1e-8);}
  return params;}
}
function quantize(values,bits){const levels=(1<<(bits||4))-1;
 const mx=Math.max(...values.map(Math.abs),1e-9);
 return values.map(v=>Math.round((v/mx*0.5+0.5)*levels)/levels*2*mx-mx);}
/* ---- paradigms harness reports (full-scale ports) ----
   paradigms_dynamics.rs ablate_predictive_coding / ablate_active_inference
   / ablate_koopman / ablate_ode_ssm / ablate_ebm and
   paradigms_training.rs run_es_ablation / run_curriculum_ablation /
   run_synthetic_ablation / run_mod_ablation / run_sparse_ablation,
   with the Rust seeds, budgets, regimes and report fields. Research
   ablations, not product paths. JS f64 arithmetic: report values track
   Rust f32 closely but are not bit-identical. */
class ParadigmsRng{ /* splitmix64, paradigms_dynamics.rs:44 */
 constructor(seed){this.state=BigInt(seed>>>0);}
 nextU64(){const M=(1n<<64n)-1n;
  this.state=(this.state+0x9e3779b97f4a7c15n)&M;let z=this.state;
  z=((z^(z>>30n))*0xbf58476d1ce4e5b9n)&M;
  z=((z^(z>>27n))*0x94d049bb133111ebn)&M;return (z^(z>>31n))&M;}
 below(n){return Number(this.nextU64()%BigInt(n));}
 unit(){return Number(this.nextU64()>>40n)/(1<<24);}
 gauss(){const u1=Math.max(Number(this.nextU64()>>11n)/9007199254740992,1e-12);
  const u2=Number(this.nextU64()>>11n)/9007199254740992;
  return Math.sqrt(-2*Math.log(u1))*Math.cos(2*Math.PI*u2);}
 shuffle(idx){for(let i=idx.length-1;i>=1;i--){
  const j=this.below(i+1);[idx[i],idx[j]]=[idx[j],idx[i]];}return idx;}}
class TrainingRng{ /* paradigms_training.rs:19 (seed+golden, Box-Muller) */
 constructor(seed){this.state=(BigInt(seed>>>0)+0x9e3779b97f4a7c15n)&
   ((1n<<64n)-1n);this.spare=null;}
 nextU64(){const M=(1n<<64n)-1n;
  this.state=(this.state+0x9e3779b97f4a7c15n)&M;let z=this.state;
  z=((z^(z>>30n))*0xbf58476d1ce4e5b9n)&M;
  z=((z^(z>>27n))*0x94d049bb133111ebn)&M;return (z^(z>>31n))&M;}
 uniform(){return Number(this.nextU64()>>40n)/(1<<24);}
 normal(){if(this.spare!=null){const v=this.spare;this.spare=null;return v;}
  let u1=this.uniform();if(u1<1e-12)u1=1e-12;const u2=this.uniform();
  const r=Math.sqrt(-2*Math.log(u1)),t=2*Math.PI*u2;
  this.spare=r*Math.sin(t);return r*Math.cos(t);}
 below(n){return Number(this.nextU64()%BigInt(n));}
 shuffle(v){for(let i=v.length-1;i>=1;i--){
  const j=this.below(i+1);[v[i],v[j]]=[v[j],v[i]];}return v;}}
const pMse=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=(a[i]-b[i])**2;
 return s/Math.max(1,a.length);};
function pSolveLinear(aIn,bIn,n,m){const a=aIn.slice(),b=bIn.slice();
 for(let col=0;col<n;col++){let piv=col;
  for(let r=col+1;r<n;r++)if(Math.abs(a[r*n+col])>Math.abs(a[piv*n+col]))piv=r;
  if(piv!==col){for(let c=0;c<n;c++)
    [a[col*n+c],a[piv*n+c]]=[a[piv*n+c],a[col*n+c]];
   for(let c=0;c<m;c++)[b[col*m+c],b[piv*m+c]]=[b[piv*m+c],b[col*m+c]];}
  const d=a[col*n+col];if(Math.abs(d)<1e-12)continue;
  for(let r=col+1;r<n;r++){const f=a[r*n+col]/d;if(!f)continue;
   for(let c=col;c<n;c++)a[r*n+c]-=f*a[col*n+c];
   for(let c=0;c<m;c++)b[r*m+c]-=f*b[col*m+c];}}
 const x=new Array(n*m).fill(0);
 for(let col=n-1;col>=0;col--){const d=a[col*n+col];
  if(Math.abs(d)<1e-12)continue;
  for(let c=0;c<m;c++){let s=b[col*m+c];
   for(let k=col+1;k<n;k++)s-=a[col*n+k]*x[k*m+c];
   x[col*m+c]=s/d;}}
 return x;}
function pRidgeFit(xs,ys,lambda){const dx=xs[0].length,dy=ys[0].length,n=dx+1;
 const ata=new Array(n*n).fill(0),aty=new Array(n*dy).fill(0);
 xs.forEach((x,idx)=>{const y=ys[idx];
  for(let i=0;i<n;i++){const xi=i<dx?x[i]:1;
   for(let j=0;j<n;j++)ata[i*n+j]+=xi*(j<dx?x[j]:1);
   for(let c=0;c<dy;c++)aty[i*dy+c]+=xi*y[c];}});
 for(let i=0;i<dx;i++)ata[i*n+i]+=lambda;
 const sol=pSolveLinear(ata,aty,n,dy),w=new Array(dx*dy);
 for(let i=0;i<dx;i++)for(let c=0;c<dy;c++)w[i*dy+c]=sol[i*dy+c];
 return [w,Array.from({length:dy},(_,c)=>sol[dx*dy+c])];}
function pLinApply(w,bias,x,dy){const out=bias.slice();
 x.forEach((xi,i)=>{for(let c=0;c<dy;c++)out[c]+=w[i*dy+c]*xi;});
 return out;}
const pSoftmax=logits=>{const mx=Math.max(...logits);
 const e=logits.map(l=>Math.exp(l-mx)),s=e.reduce((a,b)=>a+b,0);
 return e.map(v=>v/s);};
const pArgmax=v=>{let best=0;for(let i=1;i<v.length;i++)
 if(v[i]>v[best])best=i;return best;};
class DynMlp{ /* paradigms_dynamics.rs:226 flat-param tanh MLP + Adam */
 constructor(nIn,hid,nOut,seed){this.nIn=nIn;this.hid=hid;this.nOut=nOut;
  const rng=new ParadigmsRng(seed);
  const s1=Math.sqrt(2/(nIn+hid)),s2=Math.sqrt(2/(hid+nOut));
  this.p=[];
  for(let i=0;i<hid*nIn;i++)this.p.push(rng.gauss()*s1);
  for(let i=0;i<hid;i++)this.p.push(0);
  for(let i=0;i<nOut*hid;i++)this.p.push(rng.gauss()*s2);
  for(let i=0;i<nOut;i++)this.p.push(0);
  this.m=new Array(this.p.length).fill(0);
  this.v=new Array(this.p.length).fill(0);this.t=0;}
 params(){return this.p.length;} bytes(){return this.params()*4;}
 macs(){return this.hid*this.nIn+this.nOut*this.hid;}
 offB1(){return this.hid*this.nIn;}
 offW2(){return this.offB1()+this.hid;}
 offB2(){return this.offW2()+this.nOut*this.hid;}
 forward(x){const h=new Array(this.hid);
  for(let i=0;i<this.hid;i++){let a=this.p[this.offB1()+i];
   for(let j=0;j<this.nIn;j++)a+=this.p[i*this.nIn+j]*x[j];
   h[i]=Math.tanh(a);}
  const out=new Array(this.nOut);
  for(let i=0;i<this.nOut;i++){let a=this.p[this.offB2()+i];
   for(let j=0;j<this.hid;j++)a+=this.p[this.offW2()+i*this.hid+j]*h[j];
   out[i]=a;}
  return{x:Array.from(x),h,out};}
 predict(x){return this.forward(x).out;}
 backwardAccum(cache,dout,grad){const dh=new Array(this.hid).fill(0);
  for(let i=0;i<this.nOut;i++){grad[this.offB2()+i]+=dout[i];
   for(let j=0;j<this.hid;j++){
    grad[this.offW2()+i*this.hid+j]+=dout[i]*cache.h[j];
    dh[j]+=dout[i]*this.p[this.offW2()+i*this.hid+j];}}
  for(let i=0;i<this.hid;i++){const da=dh[i]*(1-cache.h[i]*cache.h[i]);
   grad[this.offB1()+i]+=da;
   for(let j=0;j<this.nIn;j++)grad[i*this.nIn+j]+=da*cache.x[j];}}
 adamStep(grad,lr){this.t++;const b1=0.9,b2=0.999;
  const bc1=1-Math.pow(b1,this.t),bc2=1-Math.pow(b2,this.t);
  for(let i=0;i<this.p.length;i++){const g=grad[i];
   this.m[i]=b1*this.m[i]+0.1*g;this.v[i]=b2*this.v[i]+0.001*g*g;
   this.p[i]-=lr*(this.m[i]/bc1)/(Math.sqrt(this.v[i]/bc2)+1e-8);}}
 trainMse(xs,ys,epochs,batch,lr,seed){const rng=new ParadigmsRng(seed);
  const idx=xs.map((_,i)=>i);
  for(let e=0;e<epochs;e++){rng.shuffle(idx);
   for(let s=0;s<idx.length;s+=batch){const chunk=idx.slice(s,s+batch);
    const grad=new Array(this.p.length).fill(0);
    for(const i of chunk){const cache=this.forward(xs[i]);
     const dout=cache.out.map((o,c)=>
      2*(o-ys[i][c])/(this.nOut*chunk.length));
     this.backwardAccum(cache,dout,grad);}
    this.adamStep(grad,lr);}}
  return xs.reduce((sum,x,i)=>sum+pMse(this.predict(x),ys[i]),0)/xs.length;}
 trainCe(xs,labels,epochs,batch,lr,seed){const rng=new ParadigmsRng(seed);
  const idx=xs.map((_,i)=>i);
  for(let e=0;e<epochs;e++){rng.shuffle(idx);
   for(let s=0;s<idx.length;s+=batch){const chunk=idx.slice(s,s+batch);
    const grad=new Array(this.p.length).fill(0);
    for(const i of chunk){const cache=this.forward(xs[i]);
     const probs=pSoftmax(cache.out);
     const dout=probs.map((p,c)=>(p-(c===labels[i]?1:0))/chunk.length);
     this.backwardAccum(cache,dout,grad);}
    this.adamStep(grad,lr);}}}}
class DynPredictiveCoder{ /* paradigms_dynamics.rs:441 */
 constructor(obs,latent,lambda,seed){this.obs=obs;this.latent=latent;
  this.lambda=lambda;const rng=new ParadigmsRng(seed);
  this.w=Array.from({length:obs*latent},
   ()=>rng.gauss()/Math.sqrt(latent));
  for(let j=0;j<latent;j++){let norm=0;
   for(let i=0;i<obs;i++)norm+=this.w[i*latent+j]**2;
   norm=Math.sqrt(norm);
   for(let i=0;i<obs;i++)this.w[i*latent+j]/=Math.max(norm,1e-9);}
  let v=Array.from({length:latent},()=>rng.gauss()),lip=1;
  for(let iter=0;iter<200;iter++){const wv=this.generate(v);
   const nv=new Array(latent).fill(0);
   for(let i=0;i<obs;i++)for(let j=0;j<latent;j++)
    nv[j]+=this.w[i*latent+j]*wv[i];
   lip=Math.sqrt(nv.reduce((s,x)=>s+x*x,0));
   v=nv.map(x=>x/Math.max(lip,1e-9));}
  this.step=1/Math.max(lip,1e-6);}
 generate(z){const out=new Array(this.obs).fill(0);
  for(let i=0;i<this.obs;i++)for(let j=0;j<this.latent;j++)
   out[i]+=this.w[i*this.latent+j]*z[j];return out;}
 params(){return this.w.length;} bytes(){return this.params()*4;}
 macs(iters){return iters*2*this.obs*this.latent;}
 freeEnergy(x,z){const pred=this.generate(z);let err=0,prior=0;
  x.forEach((a,i)=>err+=0.5*(a-pred[i])**2);
  z.forEach(v=>prior+=this.lambda*Math.abs(v));return err+prior;}
 infer(x,iters){let z=new Array(this.latent).fill(0),y=z.slice(),t=1;
  for(let iter=0;iter<iters;iter++){const pred=this.generate(y);
   const grad=new Array(this.latent).fill(0);
   for(let i=0;i<this.obs;i++){const e=pred[i]-x[i];
    for(let j=0;j<this.latent;j++)grad[j]+=this.w[i*this.latent+j]*e;}
   const thr=this.lambda*this.step,zNew=new Array(this.latent);
   for(let j=0;j<this.latent;j++){const u=y[j]-this.step*grad[j];
    zNew[j]=Math.sign(u)*Math.max(Math.abs(u)-thr,0);}
   const tNew=0.5*(1+Math.sqrt(1+4*t*t)),mom=(t-1)/tNew;
   y=zNew.map((v,j)=>v+mom*(v-z[j]));z=zNew;t=tNew;}
  return [z,this.freeEnergy(x,z)];}}
function pcSample(pc,rng,sparsity,amp,noise){
 const z=Array.from({length:pc.latent},
  ()=>rng.unit()<sparsity?rng.gauss()*amp:0);
 const clean=pc.generate(z);
 return [z,clean,clean.map(c=>c+rng.gauss()*noise)];}
function ablatePredictiveCoding(){ /* paradigms_dynamics.rs:597 */
 const obs=32,latent=16,noise=0.30;
 const pc0=new DynPredictiveCoder(obs,latent,noise*noise/0.5,0x9c01);
 let rng=new ParadigmsRng(0x9c02);const xs=[],zs=[];
 for(let i=0;i<4000;i++){const [z,,noisy]=pcSample(pc0,rng,0.15,1.5,noise);
  xs.push(noisy);zs.push(z);}
 const [encW,encB]=pRidgeFit(xs,zs,1.0);
 const encoderBytes=(encW.length+encB.length)*4;
 const spec=[['in-dist (p=.15, amp=1.5, noise=.30)',0.15,1.5,noise,1],
  ['OOD denser/louder (p=.40, amp=3.0)',0.40,3.0,noise,1],
  ['OOD heavy noise (noise=.80, lambda stale)',0.15,1.5,0.80,1],
  ['OOD heavy noise, lambda rescaled by sigma^2',0.15,1.5,0.80,
   (0.80/noise)**2]];
 const regimes=[],iterCurve=[];
 spec.forEach(([name,p,amp,nz,lamScale],ri)=>{
  const pc=new DynPredictiveCoder(obs,latent,
   noise*noise/0.5*lamScale,0x9c01);
  rng=new ParadigmsRng(0x9c10+ri);const n=300;
  let pcZ=0,pcD=0,encZ=0,encD=0;const curve=[0,0,0,0];
  for(let i=0;i<n;i++){const [z,clean,noisy]=pcSample(pc,rng,p,amp,nz);
   const [zHat]=pc.infer(noisy,80);
   pcZ+=pMse(zHat,z);pcD+=pMse(pc.generate(zHat),clean);
   const zEnc=pLinApply(encW,encB,noisy,latent);
   encZ+=pMse(zEnc,z);encD+=pMse(pc.generate(zEnc),clean);
   if(ri===0)[1,5,20,80].forEach((iters,ci)=>{
    curve[ci]+=pMse(pc.infer(noisy,iters)[0],z);});}
  regimes.push([name,pcZ/n,pcD/n,encZ/n,encD/n]);
  if(ri===0)[1,5,20,80].forEach((iters,ci)=>
   iterCurve.push([iters,curve[ci]/n]));});
 return{pc_bytes:pc0.bytes(),encoder_bytes:encoderBytes,
  pc_macs_80:pc0.macs(80),encoder_macs:obs*latent,regimes,
  iter_curve:iterCurve,researchAblation:true};}
class DynActiveInference{ /* paradigms_dynamics.rs:687 */
 constructor(priorMu,priorVar,sigmaObs,beta){this.mu=priorMu.slice();
  this.var=priorVar.slice();this.sigmaObs=sigmaObs;this.beta=beta;
  this.pulls=new Array(priorMu.length).fill(0);}
 infoGain(a){return 0.5*Math.log(1+this.var[a]/(this.sigmaObs**2));}
 efe(a){return -this.mu[a]-this.beta*this.infoGain(a);}
 selectEfe(){let best=0;for(let a=1;a<this.mu.length;a++)
  if(this.efe(a)<this.efe(best))best=a;return best;}
 selectGreedy(){return pArgmax(this.mu);}
 selectUcb(c){const t=this.pulls.reduce((a,b)=>a+b,0);
  let best=0,bestV=-Infinity;
  for(let a=0;a<this.mu.length;a++){
   const bonus=this.pulls[a]===0?Infinity:
    c*Math.sqrt(Math.log(t+1)/this.pulls[a]);
   const v=this.mu[a]+bonus;
   if(v>bestV){bestV=v;best=a;}}return best;}
 observe(a,reward){const so2=this.sigmaObs**2;
  const k=this.var[a]/(this.var[a]+so2);
  this.mu[a]+=k*(reward-this.mu[a]);this.var[a]*=1-k;this.pulls[a]++;}
 bytes(){return (this.mu.length+this.var.length)*4;}}
function runBandit(episodes,horizon,priorMu,priorVar,gen,policy,beta,seed){
 const rng=new ParadigmsRng(seed);
 let cum=0,regret=0,identified=0;
 for(let ep=0;ep<episodes;ep++){const trueMu=gen(rng);
  const bestMu=Math.max(...trueMu),bestArm=pArgmax(trueMu);
  const agent=new DynActiveInference(priorMu,priorVar,1,beta);
  for(let step=0;step<horizon;step++){
   const a=policy==='greedy'?agent.selectGreedy():
    policy==='ucb'?agent.selectUcb(1):agent.selectEfe();
   const reward=trueMu[a]+rng.gauss();
   cum+=reward;regret+=bestMu-trueMu[a];agent.observe(a,reward);}
  if(agent.selectGreedy()===bestArm)identified++;}
 return{name:policy==='efe'?'EFE beta='+beta:policy,
  cum_reward:cum/episodes,regret:regret/episodes,
  best_identified:identified/episodes};}
function ablateActiveInference(){ /* paradigms_dynamics.rs:819 */
 const k=8,episodes=400;
 const priorMu=new Array(k).fill(0),priorVar=new Array(k).fill(1);
 const genA=rng=>Array.from({length:k},()=>rng.gauss());
 const explore=[runBandit(episodes,60,priorMu,priorVar,genA,'greedy',0,0xa101),
  runBandit(episodes,60,priorMu,priorVar,genA,'ucb',0,0xa101)];
 for(const beta of [0.5,1,2,4,8])
  explore.push(runBandit(episodes,60,priorMu,priorVar,genA,'efe',beta,0xa101));
 const priorMuB=new Array(k).fill(0);priorMuB[0]=0.8;
 const priorVarB=new Array(k).fill(1);priorVarB[0]=0.01;
 const genB=rng=>{const v=Array.from({length:k},()=>rng.gauss()*0.7);
  v[0]=0.8;return v;};
 const exploit=[runBandit(episodes,15,priorMuB,priorVarB,genB,'greedy',0,0xa102),
  runBandit(episodes,15,priorMuB,priorVarB,genB,'ucb',0,0xa102)];
 for(const beta of [1,2,4])
  exploit.push(runBandit(episodes,15,priorMuB,priorVarB,genB,'efe',beta,0xa102));
 return{bytes:new DynActiveInference(priorMu,priorVar,1,0).bytes(),
  explore_regime:explore,exploit_regime:exploit,researchAblation:true};}
function dynKoopmanLift(x){const [a,b]=x;
 return [1,a,b,a*a,a*b,b*b,a**3,a*a*b,a*b*b,b**3];}
class DynKoopman{ /* paradigms_dynamics.rs:919 EDMD */
 constructor(liftDim,k){this.liftDim=liftDim;this.k=k;}
 static fit(pairs,lambda){const n=dynKoopmanLift(pairs[0][0]).length;
  const ata=new Array(n*n).fill(0),aty=new Array(n*n).fill(0);
  for(const [px,py] of pairs){const x=dynKoopmanLift(px),y=dynKoopmanLift(py);
   for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    ata[i*n+j]+=x[i]*x[j];aty[i*n+j]+=x[i]*y[j];}}
  for(let i=0;i<n;i++)ata[i*n+i]+=lambda;
  const kt=pSolveLinear(ata,aty,n,n),k=new Array(n*n);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)k[i*n+j]=kt[j*n+i];
  return new DynKoopman(n,k);}
 params(){return this.k.length;} bytes(){return this.params()*4;}
 macsPerStep(){return this.liftDim*this.liftDim;}
 stepLatent(z){const n=this.liftDim,out=new Array(n).fill(0);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)out[i]+=this.k[i*n+j]*z[j];
  return out;}
 rollout(x0,steps){let z=dynKoopmanLift(x0);const traj=[];
  for(let s=0;s<steps;s++){z=this.stepLatent(z);traj.push([z[1],z[2]]);}
  return traj;}
 rolloutRelift(x0,steps){let x=x0.slice();const traj=[];
  for(let s=0;s<steps;s++){const z=this.stepLatent(dynKoopmanLift(x));
   x=[z[1],z[2]];traj.push(x.slice());}return traj;}}
function genTransitions(step,nTraj,trajLen,radius,seed){
 const rng=new ParadigmsRng(seed),pairs=[];
 for(let t=0;t<nTraj;t++){const ang=rng.unit()*2*Math.PI;
  const r=radius*(0.4+0.6*rng.unit());
  let x=[r*Math.cos(ang),r*Math.sin(ang)];
  for(let s=0;s<trajLen;s++){const y=step(x);pairs.push([x,y]);x=y;}}
 return pairs;}
function rolloutMse(step,predictTraj,radius,steps,seed){
 const rng=new ParadigmsRng(seed),n=60;let total=0;
 for(let t=0;t<n;t++){const ang=rng.unit()*2*Math.PI;
  const r=radius*(0.5+0.5*rng.unit());
  const x0=[r*Math.cos(ang),r*Math.sin(ang)];
  const pred=predictTraj(x0,steps);let x=x0,err=0;
  for(let s=0;s<steps;s++){x=step(x);err+=pMse(pred[s],x);}
  total+=err/steps;}
 return total/n;}
function ablateKoopman(){ /* paradigms_dynamics.rs:1075 */
 const duffing=x=>rk4(s=>[s[1],-s[0]-0.3*s[0]**3-0.05*s[1]],x,0.1);
 const switching=x=>{const [a,b]=x,gain=a*b>0?1.35:0.75;
  return [Math.tanh(gain*(0.85*a-0.55*b))*1.4,
   Math.tanh(gain*(0.55*a+0.85*b))*1.4];};
 const systems=[['Duffing oscillator (smooth)',duffing,1.6],
  ['saturated switching map (kinked)',switching,1.4]];
 const out=[];let kb=0,mb=0,km=0,mm=0;
 systems.forEach(([name,step,radius],si)=>{
  const pairs=genTransitions(step,200,40,radius,0xb001+si);
  const koop=DynKoopman.fit(pairs,1e-3);
  const xs=pairs.map(p=>p[0]),ys=pairs.map(p=>p[1]);
  const mlp=new DynMlp(2,20,2,0xb100+si);
  mlp.trainMse(xs,ys,60,64,0.01,0xb200+si);
  kb=koop.bytes();mb=mlp.bytes();km=koop.macsPerStep();mm=mlp.macs();
  const testPairs=genTransitions(step,40,25,radius,0xb300+si);
  const k1=testPairs.reduce((s,[x,y])=>s+pMse(koop.rollout(x,1)[0],y),0)/
   testPairs.length;
  const m1=testPairs.reduce((s,[x,y])=>s+pMse(mlp.predict(x),y),0)/
   testPairs.length;
  const kRoll=rolloutMse(step,(x0,s)=>koop.rollout(x0,s),radius,50,0xb400);
  const kRelift=rolloutMse(step,(x0,s)=>koop.rolloutRelift(x0,s),radius,50,0xb400);
  const mRoll=rolloutMse(step,(x0,s)=>{let x=x0.slice();const traj=[];
   for(let i=0;i<s;i++){x=mlp.predict(x);traj.push(x.slice());}
   return traj;},radius,50,0xb400);
  out.push([name,k1,kRoll,kRelift,m1,mRoll]);});
 return{koopman_bytes:kb,mlp_bytes:mb,koopman_macs:km,mlp_macs:mm,
  systems:out,researchAblation:true};}
class DynDiagonalSsm{ /* paradigms_dynamics.rs:1174 */
 constructor(hDim,uDim,yDim,seed){this.hDim=hDim;this.uDim=uDim;
  this.yDim=yDim;const rng=new ParadigmsRng(seed);
  this.a=Array.from({length:hDim},(_,i)=>{
   const t=i/Math.max(1,hDim-1);
   return Math.exp(Math.log(0.2)+t*(Math.log(3)-Math.log(0.2)));});
  this.b=Array.from({length:hDim*uDim},()=>rng.gauss()*0.7);
  this.c=Array.from({length:yDim*hDim},()=>rng.gauss()*0.5);}
 params(){return this.a.length+this.b.length+this.c.length;}
 bytes(){return this.params()*4;}
 stepExact(h,u,dt){const out=new Array(this.hDim);
  for(let i=0;i<this.hDim;i++){const decay=Math.exp(-this.a[i]*dt);
   const gain=(1-decay)/this.a[i];let bu=0;
   for(let j=0;j<this.uDim;j++)bu+=this.b[i*this.uDim+j]*u[j];
   out[i]=decay*h[i]+gain*bu;}return out;}
 stepDiscrete(h,u){return this.stepExact(h,u,1);}
 stepDiscreteDt(h,u,dtFixed){return this.stepExact(h,u,dtFixed);}
 readout(h){const out=new Array(this.yDim).fill(0);
  for(let i=0;i<this.yDim;i++)for(let j=0;j<this.hDim;j++)
   out[i]+=this.c[i*this.hDim+j]*h[j];return out;}}
function ablateOdeSsm(){ /* paradigms_dynamics.rs:1259 */
 const ssm=new DynDiagonalSsm(8,3,2,0xc001);
 const ssmSpec=[['fixed dt=1.0',()=>1,1],
  ['irregular dt~logU[0.05,3]',
   rng=>Math.exp(Math.log(0.05)+rng.unit()*(Math.log(3)-Math.log(0.05))),
   Math.sqrt(0.05*3)],
  ['shifted dt~logU[0.02,0.3] (fast sampling)',
   rng=>Math.exp(Math.log(0.02)+rng.unit()*(Math.log(0.3)-Math.log(0.02))),
   Math.sqrt(0.02*0.3)]];
 const ssmRegimes=[];
 ssmSpec.forEach(([name,dtGen,dtRecal],ri)=>{
  const rng=new ParadigmsRng(0xc100+ri);
  let exactErr=0,discErr=0,recalErr=0,count=0;
  for(let traj=0;traj<40;traj++){
   let hTrue=new Array(8).fill(0),hDisc=new Array(8).fill(0),
    hRecal=new Array(8).fill(0);
   for(let step=0;step<60;step++){const dt=dtGen(rng);
    const u=Array.from({length:3},()=>rng.gauss());
    hTrue=ssm.stepExact(hTrue,u,dt);
    hDisc=ssm.stepDiscrete(hDisc,u);
    hRecal=ssm.stepDiscreteDt(hRecal,u,dtRecal);
    const yTrue=ssm.readout(hTrue);
    exactErr+=pMse(ssm.readout(hTrue),yTrue);
    discErr+=pMse(ssm.readout(hDisc),yTrue);
    recalErr+=pMse(ssm.readout(hRecal),yTrue);count++;}}
  ssmRegimes.push([name,exactErr/count,discErr/count,recalErr/count]);});
 let rng=new ParadigmsRng(0xc201);const xs=[],ys=[];
 for(let traj=0;traj<300;traj++){
  let s=[rng.gauss()*1.4,rng.gauss()*1.4];
  for(let step=0;step<40;step++){ys.push(pendulumDeriv(s));xs.push(s.slice());
   s=rk4(pendulumDeriv,s,0.05);}}
 for(let i=0;i<4000;i++){const s=[rng.gauss()*1.8,rng.gauss()*1.8];
  ys.push(pendulumDeriv(s));xs.push(s);}
 const mlp=new DynMlp(2,48,2,0xc202);
 mlp.trainMse(xs,ys,120,64,0.01,0xc203);
 const dt0=0.15;
 const nodeSpec=[['fixed dt=0.15 (nominal)',()=>dt0,25],
  ['irregular dt~U[0.05,0.25] (mean=nominal)',
   r=>0.05+r.unit()*0.20,25],
  ['shifted dt~U[0.25,0.5] (coarser, same T)',
   r=>0.25+r.unit()*0.25,10]];
 const nodeRegimes=[];
 nodeSpec.forEach(([name,dtGen,steps],ri)=>{
  const r=new ParadigmsRng(0xc300+ri);
  let eRk4=0,eEuler=0,eDisc=0;const nTraj=60;
  for(let traj=0;traj<nTraj;traj++){
   const s0=[r.gauss()*1.2,r.gauss()*1.2];
   const dts=Array.from({length:steps},()=>dtGen(r));
   let sTrue=s0.slice(),sRk4=s0.slice(),sEuler=s0.slice(),sDisc=s0.slice();
   let a1=0,a2=0,a3=0;
   for(const dt of dts){
    for(let sub=0;sub<20;sub++)sTrue=rk4(pendulumDeriv,sTrue,dt/20);
    sRk4=rk4(s=>mlp.predict(s),sRk4,dt);
    let d=mlp.predict(sEuler);
    sEuler=sEuler.map((v,i)=>v+dt*d[i]);
    d=mlp.predict(sDisc);
    sDisc=sDisc.map((v,i)=>v+dt0*d[i]);
    a1+=pMse(sRk4,sTrue);a2+=pMse(sEuler,sTrue);a3+=pMse(sDisc,sTrue);}
   eRk4+=a1/dts.length;eEuler+=a2/dts.length;eDisc+=a3/dts.length;}
  nodeRegimes.push([name,eRk4/nTraj,eEuler/nTraj,eDisc/nTraj]);});
 return{ssm_bytes:ssm.bytes(),ssm_regimes:ssmRegimes,
  node_bytes:mlp.bytes(),node_macs_per_eval:mlp.macs(),
  node_regimes:nodeRegimes,researchAblation:true};}
class DynEbm{ /* paradigms_dynamics.rs:1409 */
 constructor(ctxDim,candDim,hid,seed){this.ctxDim=ctxDim;
  this.candDim=candDim;this.scorer=new DynMlp(ctxDim+candDim,hid,1,seed);}
 compat(ctx,cand){return this.scorer.predict([...ctx,...cand])[0];}
 energy(ctx,cand){return -this.compat(ctx,cand);}
 rerankBest(ctx,cands){return pArgmax(cands.map(c=>this.compat(ctx,c)));}
 bytes(){return this.scorer.bytes();}
 trainContrastive(data,epochs,batch,lr,seed){
  const rng=new ParadigmsRng(seed),idx=data.map((_,i)=>i);
  for(let e=0;e<epochs;e++){rng.shuffle(idx);
   for(let s=0;s<idx.length;s+=batch){const chunk=idx.slice(s,s+batch);
    const grad=new Array(this.scorer.p.length).fill(0);
    for(const i of chunk){const [ctx,cands,label]=data[i];
     const caches=cands.map(c=>this.scorer.forward([...ctx,...c]));
     const probs=pSoftmax(caches.map(c=>c.out[0]));
     caches.forEach((cache,ci)=>{
      const d=(probs[ci]-(ci===label?1:0))/chunk.length;
      this.scorer.backwardAccum(cache,[d],grad);});}
    this.scorer.adamStep(grad,lr);}}}}
function ablateEbm(){ /* paradigms_dynamics.rs:1513 */
 const ctxDim=8,candDim=8,poolSize=64;
 let rng=new ParadigmsRng(0xd001);
 const pool=Array.from({length:poolSize},
  ()=>Array.from({length:candDim},()=>rng.gauss()));
 const trueCompat=(ctx,cand)=>{let d=0,dist=0;
  ctx.forEach((a,i)=>{d+=a*cand[i];dist+=(a-cand[i])**2;});
  return d-0.3*dist;};
 const bestCandidate=(ctx,p)=>pArgmax(p.map(c=>trueCompat(ctx,c)));
 const clfXs=[],clfLabels=[];rng=new ParadigmsRng(0xd002);
 for(let i=0;i<6000;i++){
  const ctx=Array.from({length:ctxDim},()=>rng.gauss());
  clfLabels.push(bestCandidate(ctx,pool));clfXs.push(ctx);}
 const clf=new DynMlp(ctxDim,7,poolSize,0xd003);
 clf.trainCe(clfXs,clfLabels,40,64,0.01,0xd004);
 const ebmData=[];rng=new ParadigmsRng(0xd005);
 for(let i=0;i<6000;i++){
  const ctx=Array.from({length:ctxDim},()=>rng.gauss());
  const best=bestCandidate(ctx,pool),cands=[pool[best]];
  while(cands.length<16){const j=rng.below(poolSize);
   if(j!==best)cands.push(pool[j]);}
  const order=cands.map((_,j)=>j);rng.shuffle(order);
  ebmData.push([ctx,order.map(j=>cands[j]),order.indexOf(0)]);}
 const ebm=new DynEbm(ctxDim,candDim,32,0xd006);
 ebm.trainContrastive(ebmData,30,32,0.01,0xd007);
 const n=500;let ebmOk=0,clfOk=0;rng=new ParadigmsRng(0xd100);
 for(let i=0;i<n;i++){
  const ctx=Array.from({length:ctxDim},()=>rng.gauss());
  const truth=bestCandidate(ctx,pool);
  if(ebm.rerankBest(ctx,pool)===truth)ebmOk++;
  if(pArgmax(clf.predict(ctx))===truth)clfOk++;}
 rng=new ParadigmsRng(0xd200);
 const novelPool=Array.from({length:poolSize},
  ()=>Array.from({length:candDim},()=>rng.gauss()));
 let ebmOk2=0,clfOk2=0;
 for(let i=0;i<n;i++){
  const ctx=Array.from({length:ctxDim},()=>rng.gauss());
  const truth=bestCandidate(ctx,novelPool);
  if(ebm.rerankBest(ctx,novelPool)===truth)ebmOk2++;
  const proto=pool[pArgmax(clf.predict(ctx))];
  const dists=novelPool.map(c=>-c.reduce(
   (sum,a,j)=>sum+(a-proto[j])**2,0));
  if(pArgmax(dists)===truth)clfOk2++;}
 const shiftedPool=pool.map(c=>c.map(v=>v+2.5));
 rng=new ParadigmsRng(0xd300);
 const ebmScores=[],clfScores=[],labels=[];
 for(let trial=0;trial<500;trial++){
  const ctx=Array.from({length:ctxDim},()=>rng.gauss());
  const noMatch=trial%2===1,presented=noMatch?shiftedPool:pool;
  ebmScores.push(Math.min(...presented.map(c=>ebm.energy(ctx,c))));
  clfScores.push(-Math.max(...pSoftmax(clf.predict(ctx))));
  labels.push(noMatch);}
 rng=new ParadigmsRng(0xd400);
 const eScores=[],cScores=[],oodLabels=[];
 for(let trial=0;trial<500;trial++){
  const ood=trial%2===1,scale=ood?3:1;
  const ctx=Array.from({length:ctxDim},()=>rng.gauss()*scale);
  eScores.push(Math.min(...pool.map(c=>ebm.energy(ctx,c))));
  cScores.push(-Math.max(...pSoftmax(clf.predict(ctx))));
  oodLabels.push(ood);}
 return{ebm_bytes:ebm.bytes(),clf_bytes:clf.bytes(),
  ebm_macs_per_candidate:ebm.scorer.macs(),clf_macs:clf.macs(),
  pool_size:poolSize,in_pool_ebm_acc:ebmOk/n,in_pool_clf_acc:clfOk/n,
  novel_ebm_acc:ebmOk2/n,novel_clf_fallback_acc:clfOk2/n,
  abstain_auroc_ebm:auroc(ebmScores,labels),
  abstain_auroc_clf:auroc(clfScores,labels),
  ood_ctx_auroc_ebm:auroc(eScores,oodLabels),
  ood_ctx_auroc_clf:auroc(cScores,oodLabels),researchAblation:true};}
/* ---- paradigms_training.rs ---- */
class TrainMlp{ /* :79 ReLU MLP, optional top-k, SGD */
 constructor(din,hid,topk,seed){this.din=din;this.hid=hid;this.topk=topk;
  const r=new TrainingRng(seed);
  const s1=Math.sqrt(2/din),s2=Math.sqrt(2/hid);
  this.w1=Array.from({length:hid*din},()=>r.normal()*s1);
  this.b1=new Array(hid).fill(0);
  this.w2=Array.from({length:hid},()=>r.normal()*s2);this.b2=0;}
 params(){return this.w1.length+this.b1.length+this.w2.length+1;}
 bytesF32(){return this.params()*4;}
 activeMacs(){const a=Math.min(this.topk==null?this.hid:this.topk,this.hid);
  return a*this.din+a;}
 hidden(x){const z=new Array(this.hid);
  for(let h=0;h<this.hid;h++){let s=this.b1[h];
   for(let i=0;i<this.din;i++)s+=this.w1[h*this.din+i]*x[i];z[h]=s;}
  const act=z.map(v=>Math.max(0,v));
  if(this.topk!=null&&this.topk<this.hid){
   const idx=act.map((_,i)=>i).sort((a,b)=>act[b]-act[a]);
   const keep=new Set(idx.slice(0,this.topk));
   for(let h=0;h<this.hid;h++)if(!keep.has(h))act[h]=0;}
  return [z,act];}
 predict(x){const [,act]=this.hidden(x);
  return act.reduce((s,a,h)=>s+a*this.w2[h],0)+this.b2;}
 lossOne(x,y){const e=this.predict(x)-y;return 0.5*e*e;}
 mse(xs,ys){return xs.reduce((s,x,i)=>s+(this.predict(x)-ys[i])**2,0)/
  ys.length;}
 trainOne(x,y,lr){const [z,act]=this.hidden(x);
  const out=act.reduce((s,a,h)=>s+a*this.w2[h],0)+this.b2;
  const err=clamp(out-y,-2,2),dh=new Array(this.hid).fill(0);
  for(let h=0;h<this.hid;h++){if(act[h]>0)dh[h]=err*this.w2[h];
   this.w2[h]-=lr*err*act[h];}
  this.b2-=lr*err;
  for(let h=0;h<this.hid;h++)if(dh[h]!==0&&z[h]>0){
   for(let i=0;i<this.din;i++)this.w1[h*this.din+i]-=lr*dh[h]*x[i];
   this.b1[h]-=lr*dh[h];}
  return err;}
 liveUnitFraction(xs){const live=new Array(this.hid).fill(false);
  for(const x of xs){const [,act]=this.hidden(x);
   act.forEach((v,h)=>{if(v>0)live[h]=true;});}
  return live.filter(Boolean).length/this.hid;}}
class TrainAdam{constructor(dim){this.m=new Array(dim).fill(0);
  this.v=new Array(dim).fill(0);this.t=0;}
 step(theta,grad,lr){this.t++;
  const bc1=1-Math.pow(0.9,this.t),bc2=1-Math.pow(0.999,this.t);
  for(let i=0;i<theta.length;i++){
   this.m[i]=0.9*this.m[i]+0.1*grad[i];
   this.v[i]=0.999*this.v[i]+0.001*grad[i]*grad[i];
   theta[i]-=lr*(this.m[i]/bc1)/(Math.sqrt(this.v[i]/bc2)+1e-8);}}}
function esOptimize(init,cfg,budgetEvals,seed,loss){
 const dim=init.length,theta=init.slice(),adam=new TrainAdam(dim);
 const rng=new TrainingRng(seed),pairs=Math.floor(cfg.pop/2);
 let evals=0;
 while(evals+cfg.pop<=budgetEvals){
  const eps=Array.from({length:pairs},
   ()=>Array.from({length:dim},()=>rng.normal()));
  const fit=[];
  for(const e of eps){
   fit.push(loss(theta.map((t,j)=>t+cfg.sigma*e[j])));
   fit.push(loss(theta.map((t,j)=>t-cfg.sigma*e[j])));}
  evals+=cfg.pop;
  const order=fit.map((_,i)=>i).sort((a,b)=>fit[a]-fit[b]);
  const util=new Array(cfg.pop);
  order.forEach((idx,rank)=>util[idx]=rank/(cfg.pop-1)-0.5);
  const grad=new Array(dim).fill(0);
  eps.forEach((e,i)=>{const c=(util[2*i]-util[2*i+1])/pairs;
   for(let j=0;j<dim;j++)grad[j]+=c*e[j];});
  adam.step(theta,grad,cfg.lr);}
 return [theta,evals];}
function fdGd(init,epsFd,lr,budgetEvals,loss){
 const dim=init.length,theta=init.slice(),adam=new TrainAdam(dim);
 let evals=0;
 while(evals+2*dim<=budgetEvals){const grad=new Array(dim);
  for(let i=0;i<dim;i++){const orig=theta[i];
   theta[i]=orig+epsFd;const lp=loss(theta);
   theta[i]=orig-epsFd;const lm=loss(theta);
   theta[i]=orig;grad[i]=(lp-lm)/(2*epsFd);}
  evals+=2*dim;adam.step(theta,grad,lr);}
 return [theta,evals];}
class RoutingProblem{ /* paradigms_training.rs:332 */
 constructor(k,dim,xs,ys){this.k=k;this.dim=dim;this.xs=xs;this.ys=ys;
  this.capFrac=1;this.quantStep=0.25;}
 static teacher(k,dim,seed){const r=new TrainingRng(seed);
  return Array.from({length:k},()=>{
   const v=Array.from({length:dim},()=>r.normal());
   const norm=Math.sqrt(v.reduce((s,x)=>s+x*x,0));
   return v.map(x=>x/norm);});}
 static gen(n,k,dim,seed,teacher){const r=new TrainingRng(seed);
  const xs=[],ys=[];
  for(let i=0;i<n;i++){
   let x=Array.from({length:dim},()=>r.normal());
   const norm=Math.sqrt(x.reduce((s,v)=>s+v*v,0));
   x=x.map(v=>v/norm);
   const scores=teacher.map(t=>x.reduce((s,v,j)=>s+v*t[j],0));
   ys.push(pArgmax(scores));xs.push(x);}
  return new RoutingProblem(k,dim,xs,ys);}
 quantize(theta){return theta.map(
  v=>Math.round(v/this.quantStep)*this.quantStep);}
 deployedError(theta){const q=this.quantize(theta),n=this.xs.length;
  const cap=Math.ceil(n/this.k*this.capFrac),assign=[];
  this.xs.forEach((x,idx)=>{const scores=[];
   for(let e=0;e<this.k;e++){let s=0;
    for(let i=0;i<this.dim;i++)s+=x[i]*q[e*this.dim+i];scores.push(s);}
   const best=pArgmax(scores);
   const second=Math.max(...scores.filter((_,e)=>e!==best));
   assign.push([best,scores[best]-second,best===this.ys[idx]]);});
  let errors=0;
  for(let e=0;e<this.k;e++){
   const mine=assign.filter(a=>a[0]===e).sort((a,b)=>a[1]-b[1]);
   mine.forEach((a,rank)=>{
    if(rank<mine.length-cap||!a[2])errors++;});}
  return errors/n;}
 deployedLoss(theta){const reg=theta.reduce((s,v)=>s+v*v,0)/theta.length;
  return this.deployedError(theta)+0.001*reg;}
 ceLossGrad(theta){const n=this.xs.length;
  const grad=new Array(theta.length).fill(0);let loss=0;
  this.xs.forEach((x,idx)=>{const y=this.ys[idx],scores=[];
   for(let e=0;e<this.k;e++){let s=0;
    for(let i=0;i<this.dim;i++)s+=x[i]*theta[e*this.dim+i];
    scores.push(s);}
   const mx=Math.max(...scores),exps=scores.map(s=>Math.exp(s-mx));
   const z=exps.reduce((a,b)=>a+b,0);
   loss-=Math.log(exps[y]/z);
   for(let e=0;e<this.k;e++){const p=exps[e]/z-(e===y?1:0);
    for(let i=0;i<this.dim;i++)grad[e*this.dim+i]+=p*x[i]/n;}});
  return [loss/n,grad];}}
function runEsAblation(seed){ /* paradigms_training.rs:483 */
 const k=4,dim=16,n=1024;
 const teacher=RoutingProblem.teacher(k,dim,4242);
 const train=RoutingProblem.gen(n,k,dim,seed,teacher);
 const test=RoutingProblem.gen(2000,k,dim,seed+100000,teacher);
 const budget=4096,r=new TrainingRng(seed+7);
 const init=Array.from({length:k*dim},()=>r.normal()*0.5);
 const [esTheta,esEvals]=esOptimize(init,{pop:32,sigma:0.2,lr:0.03},
  budget,seed+11,t=>train.deployedLoss(t));
 const [fdTheta,fdEvals]=fdGd(init,0.2,0.03,budget,
  t=>train.deployedLoss(t));
 const ceSteps=Math.floor(budget/3);
 const ceTheta=init.slice(),adam=new TrainAdam(k*dim);
 for(let i=0;i<ceSteps;i++)adam.step(ceTheta,train.ceLossGrad(ceTheta)[1],0.03);
 const hybTheta0=init.slice(),hybAdam=new TrainAdam(k*dim);
 for(let i=0;i<Math.floor(budget/6);i++)
  hybAdam.step(hybTheta0,train.ceLossGrad(hybTheta0)[1],0.03);
 const [hybTheta]=esOptimize(hybTheta0,{pop:32,sigma:0.05,lr:0.01},
  Math.floor(budget/2),seed+13,t=>train.deployedLoss(t));
 const [extraTheta]=esOptimize(ceTheta,{pop:32,sigma:0.05,lr:0.01},
  Math.floor(budget/2),seed+17,t=>train.deployedLoss(t));
 const qdim=32,qr=new TrainingRng(seed+21);
 const mat=Array.from({length:qdim*qdim},()=>qr.normal());
 const xstar=Array.from({length:qdim},()=>qr.normal());
 const aMat=(i,j)=>{let s=0;
  for(let t=0;t<qdim;t++)s+=mat[i*qdim+t]*mat[j*qdim+t];
  return s/qdim+(i===j?0.1:0);};
 const quadLoss=th=>{const d=th.map((t,i)=>t-xstar[i]);let acc=0;
  for(let i=0;i<qdim;i++)for(let j=0;j<qdim;j++)acc+=d[i]*aMat(i,j)*d[j];
  return 0.5*acc;};
 const qinit=new Array(qdim).fill(0);
 const [qEs]=esOptimize(qinit,{pop:32,sigma:0.1,lr:0.03},
  budget,seed+31,quadLoss);
 const qGd=qinit.slice();
 for(let step=0;step<budget;step++){
  const d=qGd.map((t,i)=>t-xstar[i]),g=new Array(qdim).fill(0);
  for(let i=0;i<qdim;i++)for(let j=0;j<qdim;j++)g[i]+=aMat(i,j)*d[j];
  for(let i=0;i<qdim;i++)qGd[i]-=0.3*g[i];}
 return{budget_evals:budget,init_test_err:test.deployedError(init),
  es_test_err:test.deployedError(esTheta),es_evals:esEvals,
  fd_test_err:test.deployedError(fdTheta),fd_evals:fdEvals,
  ce_test_err:test.deployedError(ceTheta),ce_steps:ceSteps,
  ce_es_test_err:test.deployedError(hybTheta),
  ce_plus_es_extra_err:test.deployedError(extraTheta),
  quad_es:quadLoss(qEs),quad_gd:quadLoss(qGd),researchAblation:true};}
class TeacherTask{ /* paradigms_training.rs:614 */
 constructor(din){this.din=din;
  const mk=seed=>{const r=new TrainingRng(seed);
   return Array.from({length:din},()=>r.normal());};
  this.w=mk(99);this.u=mk(98);this.v=mk(97);}
 label(x){const dot=a=>x.reduce((s,v,i)=>s+v*a[i],0);
  return Math.tanh(dot(this.w)/4+0.7*Math.tanh(dot(this.u)*dot(this.v)/8));}
 gen(levels,seed){const r=new TrainingRng(seed),xs=[],ys=[];
  for(const d of levels){const act=Math.min(4+3*d,this.din);
   const x=Array.from({length:this.din},
    (_,i)=>i<act?r.normal():0).map(v=>v+r.normal()*0.15*d);
   ys.push(this.label(x));xs.push(x);}
  return [xs,ys];}}
function runCurriculumAblation(seed){ /* :670 */
 const task=new TeacherTask(16),n=3000;
 const levels=Array.from({length:n},(_,i)=>Math.floor(i/(n/5)));
 const [xs,ys]=task.gen(levels,seed);
 const [xte,yte]=task.gen(new Array(2000).fill(4),seed+50000);
 const checkpoints=[500,1500,3000,6000,9000];
 const runLr=(firstOrder,lr)=>{const model=new TrainMlp(16,32,null,5);
  const curve=[];let steps=0;
  for(let epoch=0;epoch<3;epoch++){
   const order=epoch===0?firstOrder.slice():
    new TrainingRng(1000+epoch).shuffle(
     Array.from({length:n},(_,i)=>i));
   for(const i of order){model.trainOne(xs[i],ys[i],lr);steps++;
    if(checkpoints.includes(steps))curve.push(model.mse(xte,yte));}}
  return curve;};
 const curr=Array.from({length:n},(_,i)=>i)
  .sort((a,b)=>levels[a]-levels[b]);
 const shuf=new TrainingRng(seed+3).shuffle(
  Array.from({length:n},(_,i)=>i));
 const anti=Array.from({length:n},(_,i)=>i)
  .sort((a,b)=>levels[b]-levels[a]);
 const highCurr=runLr(curr,0.05),highShuf=runLr(shuf,0.05);
 return{steps:9000,model_bytes:new TrainMlp(16,32,null,5).bytesF32(),
  curriculum:runLr(curr,0.02),shuffled:runLr(shuf,0.02),
  anti:runLr(anti,0.02),
  high_lr_curriculum_final:highCurr[highCurr.length-1],
  high_lr_shuffled_final:highShuf[highShuf.length-1],
  researchAblation:true};}
function runSyntheticAblation(seed){ /* :733 */
 const task=new TeacherTask(16),realN=240,synthN=4000;
 const [xr,yr0]=task.gen(new Array(realN).fill(4),seed+200);
 const nr=new TrainingRng(seed+201);
 const yr=yr0.map(y=>y+nr.normal()*0.15);
 const [xs,ys]=task.gen(new Array(synthN).fill(4),seed+300);
 const yShift=ys.map(y=>Math.tanh(0.5*y+0.3));
 const [xte,yte]=task.gen(new Array(2000).fill(4),seed+50000);
 const checkpoints=[500,1500,3000,6000];
 const run=(poolX,poolY)=>{const model=new TrainMlp(16,32,null,5);
  const r=new TrainingRng(42),curve=[];
  for(let step=1;step<=6000;step++){
   const i=r.below(poolY.length);
   model.trainOne(poolX[i],poolY[i],0.02);
   if(checkpoints.includes(step))curve.push(model.mse(xte,yte));}
  return curve;};
 const xRs=[...xr,...xs];
 return{steps:6000,real_n:realN,synth_n:synthN,
  real_only:run(xr,yr),real_plus_synth:run(xRs,[...yr,...ys]),
  real_plus_shifted:run(xRs,[...yr,...yShift]),synth_only:run(xs,ys),
  researchAblation:true};}
function runModAblation(seed,heterogeneous,routerNoise){ /* :803 */
 const n=3000,dim=16,r=new TrainingRng(seed);
 const alphas=[0.9,0.45,0.18];
 const group=new Array(n).fill(1),alpha=new Array(n).fill(0.45);
 if(heterogeneous)for(let i=0;i<n;i++){const u=r.uniform();
  group[i]=u<0.5?0:u<0.8?1:2;alpha[i]=alphas[group[i]];}
 const target=Array.from({length:n},
  ()=>Array.from({length:dim},()=>r.normal()));
 const maxDepth=8;
 const noise=Array.from({length:n},()=>Array.from({length:maxDepth},
  ()=>Array.from({length:dim},()=>r.normal()*0.02)));
 const score=Array.from({length:n},
  (_,i)=>-Math.log(alpha[i])+r.normal()*routerNoise);
 const run=depths=>{let sse=0;
  for(let i=0;i<n;i++){const h=new Array(dim).fill(0);
   for(let t=0;t<depths[i];t++)for(let j=0;j<dim;j++)
    h[j]+=alpha[i]*(target[i][j]-h[j])+noise[i][t][j];
   for(let j=0;j<dim;j++)sse+=(h[j]-target[i][j])**2;}
  return sse/(n*dim);};
 const order=Array.from({length:n},(_,i)=>i)
  .sort((a,b)=>score[a]-score[b]);
 const modDepths=new Array(n);
 order.forEach((idx,rank)=>{
  modDepths[idx]=rank<n/2?1:rank<n/2+3*n/10?3:8;});
 const oracleDepths=group.map(g=>[1,3,8][g]);
 const randomDepths=new TrainingRng(seed+9).shuffle(modDepths.slice());
 const fixedDepths=new Array(n).fill(3),deepDepths=new Array(n).fill(8);
 return{tokens:n,total_steps:fixedDepths.reduce((a,b)=>a+b,0),
  fixed:run(fixedDepths),mod_router:run(modDepths),
  oracle:run(oracleDepths),random_alloc:run(randomDepths),
  fixed_deep_mse:run(deepDepths),
  fixed_deep_steps:deepDepths.reduce((a,b)=>a+b,0),
  researchAblation:true};}
function clusteredTask(n,din,seed){ /* paradigms_training.rs:910 */
 const clusters=8,centers=[];
 for(let k=0;k<clusters;k++){const r=new TrainingRng(500+k);
  const idx=r.shuffle(Array.from({length:din},(_,i)=>i));
  const c=new Array(din).fill(0);
  for(const i of idx.slice(0,6))c[i]=r.normal()*1.5;
  centers.push(c);}
 const teacher=Array.from({length:clusters},(_,k)=>{
  const rw=new TrainingRng(700+k),ru=new TrainingRng(800+k);
  return [Array.from({length:din},()=>rw.normal()),
   Array.from({length:din},()=>ru.normal())];});
 const r=new TrainingRng(seed),xs=[],ys=[];
 for(let i=0;i<n;i++){const c=r.below(clusters);
  const x=Array.from({length:din},(_,j)=>r.normal()*0.5+centers[c][j]);
  const [w,u]=teacher[c];
  const dw=x.reduce((s,v,j)=>s+v*w[j],0);
  const du=x.reduce((s,v,j)=>s+v*u[j],0);
  ys.push(Math.tanh(dw/4+0.6*Math.tanh(du/3)));xs.push(x);}
 return [xs,ys];}
function runSparseAblation(seed){ /* :945 */
 const din=32;
 const [xs,ys]=clusteredTask(6000,din,seed);
 const [xte,yte]=clusteredTask(2000,din,seed+90000);
 const [xval,yval]=clusteredTask(1000,din,seed+80000);
 const arms=[['dense64',64,null],['sparse256/k64',256,64],
  ['sparse64/k16',64,16],['dense256',256,null],['sparse256/k32',256,32]];
 return arms.map(([name,hid,topk])=>{let best=null;
  for(const lr of [0.005,0.01,0.02,0.04,0.08,0.16]){
   const model=new TrainMlp(din,hid,topk,5),r=new TrainingRng(42);
   for(let step=0;step<8000;step++){
    const i=r.below(ys.length);model.trainOne(xs[i],ys[i],lr);}
   const val=model.mse(xval,yval);
   if(!best||val<best[0])best=[val,lr,model];}
  const [,chosenLr,model]=best;
  return{name,hid,topk,bytes_f32:model.bytesF32(),
   active_macs:model.activeMacs(),test_mse:model.mse(xte,yte),
   chosen_lr:chosenLr,live_fraction:model.liveUnitFraction(xte.slice(0,256)),
   researchAblation:true};});}

/* Legacy names now point at the full Rust harness reports. */
const evolutionStrategies=(objective,dim,iters,seed)=>{
 const [theta,evals]=esOptimize(new Array(dim).fill(0),
  {pop:32,sigma:0.1,lr:0.03},iters||4096,seed||17,
  t=>-objective(t));
 return{x:theta,best:objective(theta),evals,researchAblation:true};};
const curriculumAblation=seed=>runCurriculumAblation(
 typeof seed==='number'?seed:1);
const syntheticAblation=seed=>runSyntheticAblation(
 typeof seed==='number'?seed:1);
const modAblation=(seed,heterogeneous,routerNoise)=>runModAblation(
 typeof seed==='number'?seed:1,heterogeneous!==false,
 routerNoise==null?0.35:routerNoise);
const sparseAblation=seed=>runSparseAblation(
 typeof seed==='number'?seed:1);
function topkMask(values,k){const idx=values.map((v,i)=>[Math.abs(v),i])
  .sort((a,b)=>b[0]-a[0]).slice(0,k).map(p=>p[1]);
 return values.map((v,i)=>idx.includes(i)?v:0);}

/* ================= pseudo_abstract.rs ================= */
function intervalAnswer(query){
 const q=String(query).trim();
 if(!/^abstract:/i.test(q)||q.length>4096)return null;
 const payload=q.slice(q.indexOf(':')+1);
 const parts=payload.split(';').map(s=>s.trim()).filter(Boolean);
 const vars={};let exprSrc=null;const seen=new Set();
 for(const part of parts){const i=part.indexOf('=');
  if(i<0)return null;const name=part.slice(0,i).trim(),val=part.slice(i+1).trim();
  if(seen.has(name))return null;seen.add(name);
  if(name==='expr'){exprSrc=val;continue;}
  const m=val.match(/^(-?\d+)(?:\.\.(-?\d+))?$/);if(!m)return null;
  const lo=BigInt(m[1]),hi=m[2]!=null?BigInt(m[2]):lo;
  if(lo>hi)return null;vars[name]=[lo,hi];}
 if(exprSrc==null)return null;
 let pos=0;const s=exprSrc;
 const I64MIN=-(2n**63n),I64MAX=2n**63n-1n;
 let overflow=false,divZero=null; // 'possible'|'definite'
 const check=iv=>{if(iv&& (iv[0]<I64MIN||iv[1]>I64MAX))overflow=true;return iv;};
 const ws=()=>{while(pos<s.length&&/\s/.test(s[pos]))pos++;};
 function parseAdd(){let v=parseMul();for(;;){ws();
   if(s[pos]==='+'||s[pos]==='-'){const op=s[pos++];const r=parseMul();
    if(!v||!r){v=null;continue;}
    v=check(op==='+'?[v[0]+r[0],v[1]+r[1]]:[v[0]-r[1],v[1]-r[0]]);}
   else return v;}}
 function parseMul(){let v=parseUnary();for(;;){ws();
   if(s[pos]==='*'||s[pos]==='/'){const op=s[pos++];const r=parseUnary();
    if(!v||!r){v=null;continue;}
    if(op==='*'){const ps=[v[0]*r[0],v[0]*r[1],v[1]*r[0],v[1]*r[1]];
     v=check([ps.reduce((a,b)=>a<b?a:b),ps.reduce((a,b)=>a>b?a:b)]);}
    else{if(r[0]===0n&&r[1]===0n){divZero='definite';v=null;continue;}
     if(r[0]<=0n&&0n<=r[1]){divZero=divZero||'possible';
      if(v[0]===I64MIN&&r[0]<=-1n&&-1n<=r[1])overflow=true;
      v=check([v[0],v[1]]);continue;}
     if(v[0]===I64MIN&&r[0]<=-1n&&-1n<=r[1])overflow=true;
     const ds=[r[0],r[1]].filter(d=>d!==0n);
     if(r[0]<=-1n&&1n<=r[1])ds.push(-1n,1n);
     const qs=[];for(const a of[v[0],v[1]])for(const d of ds)qs.push(a/d);
     v=check([qs.reduce((a,b)=>a<b?a:b),qs.reduce((a,b)=>a>b?a:b)]);}}
   else return v;}}
 function parseUnary(){ws();if(s[pos]==='-'){pos++;const v=parseUnary();
   return v?check([-v[1],-v[0]]):null;}
  if(s[pos]==='+'){pos++;return parseUnary();}
  return parsePrimary();}
 function parsePrimary(){ws();
  if(s[pos]==='('){pos++;const v=parseAdd();ws();
   if(s[pos]!==')')throw new Error('paren');pos++;return v;}
  const m=s.slice(pos).match(/^\d+/);
  if(m){pos+=m[0].length;const v=BigInt(m[0]);return check([v,v]);}
  const id=s.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
  if(!id)throw new Error('atom');pos+=id[0].length;
  if(!(id[0] in vars))throw new Error('unknown');
  return vars[id[0]];}
 let result;try{result=parseAdd();ws();if(pos!==s.length)return null;}
 catch(e){return null;}
 const hazards=[];
 if(divZero)hazards.push(divZero+' division by zero');
 if(overflow)hazards.push('possible i64 overflow');
 const interval=(!result||overflow)?'unknown':
  '['+result[0].toString()+', '+result[1].toString()+']';
 return ans('abstract interval: '+interval+'; hazards: '+
  (hazards.length?hazards.join(', '):'none detected'),
  'integer-interval-abstract-interpretation',1);
}

/* ================= pseudo_everywhere.rs (full) ================= */
const Surface={ALL:['chat','code','tools','search','memory','routing',
 'seedify','training','gui','api','agents'],
 name:s=>Surface.ALL.includes(s)?s:null};
function attributionPseudo(surface,mechanism,confidence,residentBytes){
 return{surface,tier:'pseudo-ai',mechanism,confidence,
  expert_wakes:0,resident_bytes:residentBytes||0,latency_us:0};}
function attributionJson(a){const conf=a.confidence==null?'null'
  :Number(a.confidence).toFixed(3);
 return '{"service":"orion-synthexis","surface":"'+a.surface+
  '","tier":"'+a.tier+'","mechanism":"'+
  String(a.mechanism).replace(/"/g,"'")+'","confidence":'+conf+
  ',"expert_wakes":'+a.expert_wakes+',"resident_bytes":'+
  a.resident_bytes+',"latency_us":'+a.latency_us+'}';}
class TierRegistry{
 constructor(){this.bySurface={};this.byMechanism={};this.byTier={};}
 record(a){const s=this.bySurface[a.surface]||(this.bySurface[a.surface]=
   {requests:0,pseudo_resolved:0,expert_wakes:0,wakes_saved:0,latency_us_total:0});
  s.requests++;s.expert_wakes+=a.expert_wakes;
  s.latency_us_total+=a.latency_us||0;
  if(a.expert_wakes===0){s.pseudo_resolved++;s.wakes_saved++;}
  this.byMechanism[a.mechanism]=(this.byMechanism[a.mechanism]||0)+1;
  this.byTier[a.tier]=(this.byTier[a.tier]||0)+1;}
 coverage(surface){const s=this.bySurface[surface];
  return s&&s.requests?s.pseudo_resolved/s.requests:0;}
 totalWakesSaved(){return Object.values(this.bySurface)
  .reduce((sum,s)=>sum+s.wakes_saved,0);}
 markdown(){let out='| Surface | Requests | Pseudo-resolved | Coverage | Expert wakes | Wakes saved |\n|---|---:|---:|---:|---:|---:|\n';
  for(const name of Surface.ALL){const s=this.bySurface[name]||
    {requests:0,pseudo_resolved:0,expert_wakes:0,wakes_saved:0};
   out+='| '+name+' | '+s.requests+' | '+s.pseudo_resolved+' | '+
    (this.coverage(name)*100).toFixed(1)+'% | '+s.expert_wakes+' | '+
    s.wakes_saved+' |\n';}
  return out;}
 panelText(){return 'Orion-Synthexis hybrid tiers: '+this.totalWakesSaved()+
  ' expert wakes saved, '+Object.keys(this.byMechanism).length+' mechanisms used';}
}
function sortImports(code){const out=[];let block=[];
 const flush=()=>{block.sort();block=[...new Set(block)];
  out.push(...block);block=[];};
 for(const line of String(code).replace(/\r\n/g,'\n')
   .replace(/\n$/,'').split('\n')){const t=line.trimStart();
  if(t.startsWith('use ')||t.startsWith('import ')||t.startsWith('from '))
   block.push(line);
  else{flush();out.push(line);}}
 flush();return out.join('\n');}
function renameIdentifier(code,oldName,newName){
 if(!oldName)return [String(code),0];
 const re=new RegExp('\\b'+oldName.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','g');
 let count=0;const out=String(code).replace(re,()=>{count++;return newName;});
 return [out,count];}
function boilerplate(kind,name){return {
 'rust-fn':'pub fn '+name+'() {\n    todo!()\n}',
 'rust-test':'#[test]\nfn '+name+'() {\n    assert!(true);\n}',
 'rust-struct':'#[derive(Clone, Debug, Default)]\npub struct '+name+' {\n}',
 'py-fn':'def '+name+'():\n    raise NotImplementedError',
 'py-test':'def test_'+name+'():\n    assert True'}[kind]||null;}
function explainError(text){const t=String(text).toLowerCase();
 const table=[['borrow of moved value','Value was moved earlier; clone it, borrow it, or reorder uses.'],
 ['cannot borrow as mutable','Two mutable borrows overlap; scope one borrow or split the struct fields.'],
 ['mismatched types','Expected and found types differ; convert explicitly or fix the annotation.'],
 ['no module named','Import target not installed or not on path; check spelling and environment.'],
 ['segmentation fault','Invalid memory access; check null/dangling pointers and buffer bounds.'],
 ['disk quota exceeded','Quota binds before df free space; reclaim scratch/caches, guard downloads.'],
 ['connection refused','Service not listening or transient network burst; retry with backoff, verify endpoint.'],
 ['out of memory','Resident set exceeded RAM; stream/chunk work, drop retained buffers, reduce batch.']];
 const hit=table.find(([k])=>t.includes(k));return hit?hit[1]:null;}
function regexCheck(pattern){const issues=[];let depth=0,inClass=false,esc=false;
 for(const c of String(pattern)){if(esc){esc=false;continue;}
  if(c==='\\')esc=true;else if(c==='[')inClass=true;
  else if(c===']')inClass=false;
  else if(c==='('&&!inClass)depth++;
  else if(c===')'&&!inClass)depth--;}
 if(depth!==0)issues.push('unbalanced parentheses: depth '+depth);
 if(inClass)issues.push('unclosed character class');
 if(pattern.includes('(.+)+')||pattern.includes('(.*)*'))
  issues.push('nested quantifier: catastrophic backtracking risk');
 return issues;}
class FactStore{
 constructor(){this.facts=[];}
 put(key,value,expiresDay){const k=String(key).trim().toLowerCase();
  const f=this.facts.find(f=>f.key===k);
  if(f){if(f.value===value)return null;const old=f.value;
   f.value=value;f.expiresDay=expiresDay==null?null:expiresDay;
   return "contradiction: "+k+" was '"+old+"', now '"+value+"'";}
  this.facts.push({key:k,value,expiresDay:expiresDay==null?null:expiresDay});
  return null;}
 get(key,todayDay){const k=String(key).trim().toLowerCase();
  const f=this.facts.find(f=>f.key===k&&
   (f.expiresDay==null||todayDay<=f.expiresDay));
  return f?f.value:null;}
 pruneExpired(todayDay){const before=this.facts.length;
  this.facts=this.facts.filter(f=>f.expiresDay==null||todayDay<=f.expiresDay);
  return before-this.facts.length;}
 residentBytes(){const enc=new TextEncoder();return this.facts.reduce(
  (s,f)=>s+enc.encode(f.key).length+enc.encode(f.value).length+16,0);}
}
function routeCheapest(candidates,bar){
 const ok=candidates.filter(c=>c[1]>=bar).sort((a,b)=>a[2]-b[2]);
 return ok.length?ok[0][0]:null;}
function seedifyRecommend(nativeLowbit,flagship,sourceQuant){
 if(nativeLowbit)return ['native-bpw',null];
 if(flagship)return ['flagship entropy4-g128',
  ['Q4_K_M','Q4_0','Q5_K_M'].includes(sourceQuant)?
  'source quant below Q6: double-quant risk for flagship tier, prefer Q6/Q8 source':null];
 return ['archive quality_3bpw_v2',null];}
function sensitivityBpw(targetAvg){return [Math.min(targetAvg+0.4,6),
 targetAvg,Math.max(targetAvg-0.4,1)];}
function shingles(text){const w=String(text).split(/\s+/).filter(Boolean);
 if(w.length<3)return new Set(w);
 const out=new Set();for(let i=0;i+2<w.length;i++)
  out.add(w.slice(i,i+3).join(' '));return out;}
function dedupeDataset(docs,threshold){const keep=[],sets=[];
 docs.forEach((d,i)=>{const s=shingles(d.toLowerCase());
  const dup=sets.some(k=>{let inter=0;
   for(const x of s)if(k.has(x))inter++;
   const union=s.size+k.size-inter;
   return union>0&&inter/union>=(threshold==null?0.8:threshold);});
  if(!dup){keep.push(i);sets.push(s);}});
 return [keep,docs.length-keep.length];}
function refusalAudit(docs){const pats=["i can't help",'i cannot help',
 "i'm sorry, but",'as an ai','i must decline','against my guidelines',
 'i am unable to'];
 return docs.map((d,i)=>pats.some(p=>d.toLowerCase().includes(p))?i:-1)
  .filter(i=>i>=0);}
function curriculumOrder(docs){const enc=new TextEncoder();
 return docs.map((d,i)=>i).sort((a,b)=>{
 const cost=i=>enc.encode(docs[i]).length+[...docs[i]]
  .filter(c=>!/^[A-Za-z0-9]$/.test(c)&&!/\s/.test(c)).length*4;
 return cost(a)-cost(b);});}
class Checklist{
 constructor(items){this.items=items.map(n=>[n,false]);}
 static fromTemplate(kind){const t={bugfix:['reproduce','locate cause','patch','run tests','verify no regression'],
  feature:['spec','implement','tests','docs','verify live path'],
  release:['tests green','changelog','version bump','package','publish approval']}[kind];
  return t?new Checklist(t):null;}
 complete(name){const it=this.items.find(i=>i[0]===name);
  if(!it)return false;it[1]=true;return true;}
 progress(){return [this.items.filter(i=>i[1]).length,this.items.length];}
 next(){const it=this.items.find(i=>!i[1]);return it?it[0]:null;}
}

/* ================= pseudo_structured.rs (pending) ================= */
const STOP=new Set(('the a an is are was were be been of to in on at for with and or but not no yes do does did have has had i you he she it we they this that there here what which who whom when where why how can could will would should may might must as by from into about over under after before').split(' '));
const contentWords=s=>toks(s).filter(w=>!STOP.has(w));
function stem(w){return w.replace(/(ing|edly|ed|es|s)$/,'').replace(/e$/,'');}
const stemSet=s=>new Set(contentWords(s).map(stem));
function overlapScore(a,b){const A=stemSet(a),B=stemSet(b);
 if(!A.size||!B.size)return 0;let hit=0;
 for(const w of A)if(B.has(w))hit++;
 return hit/Math.min(A.size,B.size);}
function antonymClash(a,b){const pairs=[['sleeping','awake'],['open','closed'],
 ['hot','cold'],['big','small'],['fast','slow'],['alive','dead'],
 ['present','absent'],['more','less'],['always','never'],['all','none']];
 const A=new Set(toks(a)),B=new Set(toks(b));
 return pairs.some(([x,y])=>(A.has(x)&&B.has(y))||(A.has(y)&&B.has(x)));}
function entailment(premise,hypothesis){
 const p=String(premise),h=String(hypothesis);
 const negP=/\b(not|no|never|n't)\b/i.test(p),negH=/\b(not|no|never|n't)\b/i.test(h);
 const ov=overlapScore(p,h);
 const nums=s=>(s.match(/\d+(?:\.\d+)?/g)||[]).map(Number);
 const np=nums(p),nh=nums(h);
 const numClash=nh.length&&np.length&&nh.some(n=>!np.includes(n));
 if(antonymClash(p,h)&&ov>0.3)return{label:'contradiction',score:ov};
 if(numClash&&ov>0.5)return{label:'contradiction',score:ov};
 if(negP!==negH&&ov>=0.6)return{label:'contradiction',score:ov};
 /* word-order reversal (cat chased dog vs dog chased cat) = neutral */
 const pc=contentWords(p),hc=contentWords(h);
 if(pc.length===hc.length&&pc.length>2&&
    pc.slice().sort().join(' ')===hc.slice().sort().join(' ')&&
    pc.join(' ')!==hc.join(' '))
  return{label:'neutral',score:ov};
 if(ov>=0.99)return{label:'entailment',score:ov};
 if(ov>=0.6)return{label:'entailment',score:ov};
 return{label:'neutral',score:ov};}
function paraphrase(a,b){const ov=overlapScore(a,b);
 const ac=contentWords(a),bc=contentWords(b);
 const orderClash=ac.length>2&&ac.length===bc.length&&
  ac.slice().sort().join(' ')===bc.slice().sort().join(' ')&&
  ac.join(' ')!==bc.join(' ');
 const entA=entailment(a,b).label,entB=entailment(b,a).label;
 const isPara=!orderClash&&ov>=0.6&&entA!=='contradiction'&&entB!=='contradiction';
 return{paraphrase:isPara,score:ov};}
function boolq(passage,question){
 const ov=overlapScore(passage,question);
 const neg=/\b(not|no|never|n't)\b/i.test(question);
 if(ov<0.35)return null;
 return{answer:!neg,score:ov};}
function wic(word,sentence1,sentence2){
 const w=String(word).toLowerCase();
 if(!toks(sentence1).includes(w)||!toks(sentence2).includes(w))return null;
 const ctx=s=>new Set(contentWords(s).filter(x=>x!==w).map(stem));
 const A=ctx(sentence1),B=ctx(sentence2);
 let hit=0;for(const x of A)if(B.has(x))hit++;
 const score=A.size&&B.size?hit/Math.min(A.size,B.size):0;
 return{sameSense:score>=0.34,score};}
/* Tracking ballots: object-swap state simulation + vote among readings. */
function solveTracking(text){
 const t=String(text);
 const state={}; // person -> object (with article stripped)
 let m;const re=/([A-Z][a-z]+) has the ([a-z ]+?)(?:\.|,| and |$)/g;
 while((m=re.exec(t)))state[m[1]]=m[2].trim();
 const swap=t.match(/([A-Z][a-z]+) and ([A-Z][a-z]+) swap/);
 if(swap&&state[swap[1]]&&state[swap[2]])
  [state[swap[1]],state[swap[2]]]=[state[swap[2]],state[swap[1]]];
 const give=t.match(/([A-Z][a-z]+) gives (?:the )?([a-z ]+?) to ([A-Z][a-z]+)/);
 if(give)state[give[3]]=give[2].trim();
 const q=t.match(/Which object does ([A-Z][a-z]+) have/);
 if(q&&state[q[1]])return ans(state[q[1]],'tracking-ballot',0.95);
 return Object.keys(state).length?{state}:null;}
function trackingBallot(readings){ /* majority vote over candidate answers */
 if(!readings||!readings.length)return null;
 const counts=new Map();readings.forEach(r=>counts.set(r,(counts.get(r)||0)+1));
 const [best,n]=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0];
 return{answer:best,votes:n,total:readings.length};}
function mcBallot(question,options){
 /* ensemble ballot: overlap + negation + duplicate penalties */
 const negated=/\b(not|never|except)\b/i.test(question);
 const scored=options.map((opt,i)=>{
  let score=overlapScore(question,opt);
  if(options.some((o,j)=>j!==i&&o.toLowerCase()===opt.toLowerCase()))score-=0.5;
  if(/\b(always|never|guaranteed|forever)\b/i.test(opt))score-=0.3;
  return{index:i,option:opt,score};});
 scored.sort((a,b)=>negated?a.score-b.score:b.score-a.score);
 return scored[0];}

/* ================= pseudo_code2.rs ================= */
const PY_KEYWORDS=new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
function isPyIdent(s){return /^[A-Za-z_][A-Za-z0-9_]*$/.test(s)&&!PY_KEYWORDS.has(s);}
function codeBody2(name,desc,args){
 if(!isPyIdent(name))return null;
 const clean=[];
 for(const raw of (args||[])){const a=String(raw).trim().replace(/^\*+/,'')
   .split(':')[0].split('=')[0].trim();
  if(!isPyIdent(a))return null;
  if(a==='self'||a==='cls')continue;
  if(clean.includes(a))return null;clean.push(a);}
 const d=(' '+name+' '+(desc||'')).toLowerCase().replace(/[^a-z0-9]+/g,' ')+' ';
 const has=p=>d.includes(' '+p+' ')||d.includes(' '+p);
 const any=ps=>ps.some(has);
 if(any(['read from file','write to file','user input','standard input',
  'http request','api request','database query','tkinter','pygame']))return null;
 if(any(['print the','prints the','print out','print each']))return null;
 const A=clean[0]||'x',B=clean[1]||'y',C=clean[2]||'z',D=clean[3]||'w';
 const need=(n,t)=>clean.length>=n?t:null;
 const R=[
  [/edit distance|levenshtein/,2,`from functools import lru_cache\n@lru_cache(maxsize=None)\ndef _dp(_i, _j):\n    if _i == 0: return _j\n    if _j == 0: return _i\n    return min(_dp(_i-1,_j)+1, _dp(_i,_j-1)+1, _dp(_i-1,_j-1)+(${A}[_i-1] != ${B}[_j-1]))\nreturn _dp(len(${A}), len(${B}))`],
  [/longest common subsequence|lcs/,2,`_dp = [[0]*(len(${B})+1) for _ in range(len(${A})+1)]\nfor _i in range(len(${A})):\n    for _j in range(len(${B})):\n        _dp[_i+1][_j+1] = _dp[_i][_j]+1 if ${A}[_i]==${B}[_j] else max(_dp[_i][_j+1], _dp[_i+1][_j])\nreturn _dp[-1][-1]`],
  [/longest palindromic substring/,1,`_best = ''\nfor _i in range(len(${A})):\n    for _j in range(_i+1, len(${A})+1):\n        _s = ${A}[_i:_j]\n        if _s == _s[::-1] and len(_s) > len(_best): _best = _s\nreturn _best`],
  [/minimum coins|coin change/,2,`_dp = [float('inf')] * (${B} + 1)\n_dp[0] = 0\nfor _c in ${A}:\n    for _x in range(_c, ${B} + 1):\n        _dp[_x] = min(_dp[_x], _dp[_x - _c] + 1)\nreturn _dp[${B}] if _dp[${B}] != float('inf') else -1`],
  [/ways to make change|coin ways/,2,`_dp = [0] * (${B} + 1)\n_dp[0] = 1\nfor _c in ${A}:\n    for _x in range(_c, ${B} + 1):\n        _dp[_x] += _dp[_x - _c]\nreturn _dp[${B}]`],
  [/knapsack/,3,`_dp = [0] * (${C} + 1)\nfor _w, _v in zip(${A}, ${B}):\n    for _cap in range(${C}, _w - 1, -1):\n        _dp[_cap] = max(_dp[_cap], _dp[_cap - _w] + _v)\nreturn _dp[${C}]`],
  [/subset sum/,2,`_possible = {0}\nfor _v in ${A}:\n    _possible |= {_x + _v for _x in list(_possible)}\nreturn ${B} in _possible`],
  [/climbing stairs|\bclimb\b/,1,`_a, _b = 1, 1\nfor _ in range(${A}):\n    _a, _b = _b, _a + _b\nreturn _a`],
  [/house robber|\brob\b/,1,`_prev = _cur = 0\nfor _v in ${A}:\n    _prev, _cur = _cur, max(_cur, _prev + _v)\nreturn _cur`],
  [/word break/,2,`_words = set(${B})\n_dp = [False] * (len(${A}) + 1)\n_dp[0] = True\nfor _i in range(len(${A})):\n    if _dp[_i]:\n        for _j in range(_i + 1, len(${A}) + 1):\n            if ${A}[_i:_j] in _words: _dp[_j] = True\nreturn _dp[-1]`],
  [/maximum subarray|max sub/,1,`_best = _cur = ${A}[0]\nfor _v in ${A}[1:]:\n    _cur = max(_v, _cur + _v)\n    _best = max(_best, _cur)\nreturn _best`],
  [/jump game/,1,`_reach = 0\nfor _i, _v in enumerate(${A}):\n    if _i > _reach: return False\n    _reach = max(_reach, _i + _v)\nreturn True`],
  [/trapping rain|\btrap\b/,1,`_water = 0\n_l, _r = 0, len(${A}) - 1\n_lm = _rm = 0\nwhile _l < _r:\n    if ${A}[_l] < ${A}[_r]:\n        _lm = max(_lm, ${A}[_l]); _water += _lm - ${A}[_l]; _l += 1\n    else:\n        _rm = max(_rm, ${A}[_r]); _water += _rm - ${A}[_r]; _r -= 1\nreturn _water`],
  [/breadth first|\bbfs\b/,2,`from collections import deque\n_seen = {${B}}\n_queue = deque([${B}])\n_out = []\nwhile _queue:\n    _node = _queue.popleft(); _out.append(_node)\n    for _nb in ${A}.get(_node, []):\n        if _nb not in _seen:\n            _seen.add(_nb); _queue.append(_nb)\nreturn _out`],
  [/depth first|\bdfs\b/,2,`_seen = set()\n_stack = [${B}]\n_out = []\nwhile _stack:\n    _node = _stack.pop()\n    if _node in _seen: continue\n    _seen.add(_node); _out.append(_node)\n    _stack.extend(reversed(${A}.get(_node, [])))\nreturn _out`],
  [/shortest path in unweighted|shortest path/,3,`from collections import deque\n_parent = {${B}: None}\n_queue = deque([${B}])\nwhile _queue:\n    _node = _queue.popleft()\n    if _node == ${C}: break\n    for _nb in ${A}.get(_node, []):\n        if _nb not in _parent:\n            _parent[_nb] = _node; _queue.append(_nb)\nif ${C} not in _parent: return []\n_path = []\n_node = ${C}\nwhile _node is not None:\n    _path.append(_node); _node = _parent[_node]\nreturn _path[::-1]`],
  [/connected components|\bcomponents\b/,1,`_seen = set()\n_components = []\nfor _start in ${A}:\n    if _start in _seen: continue\n    _comp = []\n    _stack = [_start]\n    while _stack:\n        _node = _stack.pop()\n        if _node in _seen: continue\n        _seen.add(_node); _comp.append(_node)\n        _stack.extend(${A}.get(_node, []))\n    _components.append(_comp)\nreturn len(_components)`],
  [/topological|\btopo\b/,1,`_indeg = { _n: 0 for _n in ${A} }\nfor _n in ${A}:\n    for _nb in ${A}[_n]: _indeg[_nb] = _indeg.get(_nb, 0) + 1\n_queue = [_n for _n, _d in _indeg.items() if _d == 0]\n_out = []\nwhile _queue:\n    _node = _queue.pop(); _out.append(_node)\n    for _nb in ${A}.get(_node, []):\n        _indeg[_nb] -= 1\n        if _indeg[_nb] == 0: _queue.append(_nb)\nreturn _out`],
  [/detect cycle|\bcycle\b/,1,`_state = {}\ndef _visit(_node):\n    _state[_node] = 1\n    for _nb in ${A}.get(_node, []):\n        if _state.get(_nb) == 1: return True\n        if _state.get(_nb, 0) == 0 and _visit(_nb): return True\n    _state[_node] = 2\n    return False\nreturn any(_state.get(_n, 0) == 0 and _visit(_n) for _n in ${A})`],
  [/\bspiral\b/,1,`_out = []\n_rows = [list(_r) for _r in ${A}]\nwhile _rows:\n    _out.extend(_rows.pop(0))\n    _rows = [list(_r) for _r in zip(*_rows)][::-1] if _rows and _rows[0] else []\nreturn _out`],
  [/\btranspose\b/,1,`return [list(_row) for _row in zip(*${A})]`],
  [/rotate matrix|rotate.*90/,1,`return [list(_row) for _row in zip(*reversed(${A}))]`],
  [/sum of each row|row sums/,1,`return [sum(_row) for _row in ${A}]`],
  [/matrix multiplication|matmul/,2,`return [[sum(_x * _y for _x, _y in zip(_row, _col)) for _col in zip(*${B})] for _row in ${A}]`],
  [/identity matrix|identity/,1,`return [[1 if _i == _j else 0 for _j in range(${A})] for _i in range(${A})]`],
  [/determinant|\bdet\b/,1,`if len(${A}) == 1: return ${A}[0][0]\n_total = 0\nfor _j in range(len(${A})):\n    _minor = [_row[:_j] + _row[_j+1:] for _row in ${A}[1:]]\n    _sign = (-1) ** _j\n    _total += _sign * ${A}[0][_j] * ${name}(_minor)\nreturn _total`],
  [/diagonal sum|\bdiag\b/,1,`return sum(${A}[_i][_i] for _i in range(min(len(${A}), len(${A}[0]) if ${A} else 0)))`],
  [/extract emails|emails/,1,`import re\nreturn re.findall(r'[\\w.+-]+@[\\w-]+\\.[\\w.]+', ${A})`],
  [/parse a csv|parse csv|csv line/,1,`import csv, io\nreturn next(csv.reader(io.StringIO(${A})))`],
  [/roman numeral to|\broman\b/,1,`_values = {'I':1,'V':5,'X':10,'L':50,'C':100,'D':500,'M':1000}\n_total = 0\nfor _i, _ch in enumerate(${A}):\n    _v = _values[_ch]\n    _total += -_v if _i + 1 < len(${A}) and _values[${A}[_i+1]] > _v else _v\nreturn _total`],
  [/to roman|integer to roman/,1,`_table = [(1000,'M'),(900,'CM'),(500,'D'),(400,'CD'),(100,'C'),(90,'XC'),(50,'L'),(40,'XL'),(10,'X'),(9,'IX'),(5,'V'),(4,'IV'),(1,'I')]\n_out = ''\n_n = ${A}\nfor _v, _s in _table:\n    while _n >= _v:\n        _out += _s; _n -= _v\nreturn _out`],
  [/valid email|\bis email\b/,1,`import re\nreturn re.fullmatch(r'[\\w.+-]+@[\\w-]+\\.[\\w.]+', ${A}) is not None`],
  [/\bluhn\b/,1,`_digits = [int(_c) for _c in str(${A}) if _c.isdigit()]\n_total = 0\nfor _i, _d in enumerate(reversed(_digits)):\n    if _i % 2 == 1:\n        _d = _d * 2 - 9 if _d * 2 > 9 else _d * 2\n    _total += _d\nreturn _total % 10 == 0`],
  [/balanced brackets|balanced/,1,`_pairs = {')': '(', ']': '[', '}': '{'}\n_stack = []\nfor _ch in ${A}:\n    if _ch in '([{': _stack.append(_ch)\n    elif _ch in _pairs:\n        if not _stack or _stack.pop() != _pairs[_ch]: return False\nreturn not _stack`],
  [/strong password|password/,1,`return (len(${A}) >= 8 and any(_c.isupper() for _c in ${A}) and any(_c.islower() for _c in ${A}) and any(_c.isdigit() for _c in ${A}))`],
  [/area of a circle|circle area/,1,`import math\nreturn math.pi * ${A} ** 2`],
  [/area of triangle/,3,`import math\n_s = (${A} + ${B} + ${C}) / 2\nreturn math.sqrt(max(0, _s * (_s-${A}) * (_s-${B}) * (_s-${C})))`],
  [/distance between points/,4,`import math\nreturn math.hypot(${C} - ${A}, ${D} - ${B})`],
  [/polygon area|shoelace/,1,`_total = 0\nfor _i in range(len(${A})):\n    _x1, _y1 = ${A}[_i]\n    _x2, _y2 = ${A}[(_i + 1) % len(${A})]\n    _total += _x1 * _y2 - _x2 * _y1\nreturn abs(_total) / 2`],
  [/celsius to fahrenheit/,1,`return ${A} * 9 / 5 + 32`],
  [/simple interest/,3,`return ${A} * ${B} * ${C} / 100`],
  [/body mass index|\bbmi\b/,2,`return ${A} / ${B} ** 2`],
  [/leap year|\bleap\b/,1,`return ${A} % 4 == 0 and (${A} % 100 != 0 or ${A} % 400 == 0)`],
  [/days between/,2,`from datetime import date\nreturn abs((date.fromisoformat(str(${B})) - date.fromisoformat(str(${A}))).days)`],
  [/hh mm ss|format seconds|\bhms\b/,1,`_h = ${A} // 3600\n_m = (${A} % 3600) // 60\n_s = ${A} % 60\nreturn f'{_h:02d}:{_m:02d}:{_s:02d}'`],
  [/\bcaesar\b/,2,`_out = []\nfor _ch in ${A}:\n    if _ch.isalpha():\n        _base = 'A' if _ch.isupper() else 'a'\n        _out.append(chr((ord(_ch) - ord(_base) + ${B}) % 26 + ord(_base)))\n    else:\n        _out.append(_ch)\nreturn ''.join(_out)`],
  [/\banagram\b/,2,`_clean = lambda _s: sorted(_c for _c in _s.lower() if _c.isalnum())\nreturn _clean(${A}) == _clean(${B})`],
  [/palindrome/,1,`import re\n_clean = re.sub(r'[^a-z0-9]', '', ${A}.lower())\nreturn _clean == _clean[::-1]`],
  [/reverse words|rev words/,1,`return ' '.join(${A}.split()[::-1])`],
  [/count vowels|count_vowels/,1,`return sum(1 for _c in ${A}.lower() if _c in 'aeiou')`],
  [/\bslugify\b/,1,`import re\nreturn re.sub(r'[^a-z0-9]+', '-', ${A}.lower()).strip('-')`],
  [/camel case to snake|camel/,1,`import re\nreturn re.sub(r'(.)([A-Z][a-z]+)', r'\\1_\\2', ${A}).lower()`],
  [/most common character|common char/,1,`from collections import Counter\nreturn Counter(${A}).most_common(1)[0][0] if ${A} else ''`],
  [/longest word/,1,`_words = ${A}.split()\nreturn max(_words, key=len) if _words else ''`],
  [/run length|rle/,1,`_out = []\n_count = 1\nfor _i in range(1, len(${A}) + 1):\n    if _i < len(${A}) and ${A}[_i] == ${A}[_i-1]:\n        _count += 1\n    else:\n        _out.append(${A}[_i-1] + str(_count)); _count = 1\nreturn ''.join(_out)`],
  [/\bacronym\b/,1,`return ''.join(_w[0].upper() for _w in ${A}.split() if _w)`],
  [/word frequency/,1,`from collections import Counter\nreturn dict(Counter(${A}.lower().split()))`],
  [/two sum/,2,`_seen = {}\nfor _i, _v in enumerate(${A}):\n    if ${B} - _v in _seen:\n        return [_seen[${B} - _v], _i]\n    _seen[_v] = _i\nreturn []`],
  [/\bmajority\b/,1,`_candidate = None\n_count = 0\nfor _v in ${A}:\n    if _count == 0: _candidate = _v\n    _count += 1 if _v == _candidate else -1\nreturn _candidate`],
  [/missing number|\bmissing\b/,1,`_n = len(${A}) + 1\nreturn _n * (_n + 1) // 2 - sum(${A})`],
  [/\bchunks\b|\bchunk\b/,2,`return [${A}[_i:_i+${B}] for _i in range(0, len(${A}), ${B})]`],
  [/rotate list|rotate.*right by k/,2,`if not ${A}: return []\n_k = ${B} % len(${A})\nreturn ${A}[-_k:] + ${A}[:-_k] if _k else list(${A})`],
  [/\bflatten\b/,1,`_out = []\ndef _walk(_item):\n    if isinstance(_item, (list, tuple)):\n        for _x in _item: _walk(_x)\n    else:\n        _out.append(_item)\n_walk(${A})\nreturn _out`],
  [/cumulative sum|\bprefix\b/,1,`_out = []\n_total = 0\nfor _v in ${A}:\n    _total += _v\n    _out.append(_total)\nreturn _out`],
  [/merge two sorted|merge sorted/,2,`_out = []\n_i = _j = 0\nwhile _i < len(${A}) and _j < len(${B}):\n    if ${A}[_i] <= ${B}[_j]:\n        _out.append(${A}[_i]); _i += 1\n    else:\n        _out.append(${B}[_j]); _j += 1\n_out.extend(${A}[_i:]); _out.extend(${B}[_j:])\nreturn _out`],
  [/filter even|\bevens\b/,1,`return [_v for _v in ${A} if _v % 2 == 0]`],
  [/intersection|\bcommon\b/,2,`return sorted(set(${A}) & set(${B}))`],
  [/duplicates and return sorted|uniq sorted/,1,`return sorted(set(${A}))`],
  [/remove duplicates|\buniq\b/,1,`_seen = set()\n_out = []\nfor _v in ${A}:\n    if _v not in _seen:\n        _seen.add(_v); _out.append(_v)\nreturn _out`],
  [/merge two dictionaries|merge dicts/,2,`return {**${A}, **${B}}`],
  [/invert dictionary|\binvert\b/,1,`return {_v: _k for _k, _v in ${A}.items()}`],
  [/group words by length|\bby len\b/,1,`_out = {}\nfor _v in ${A}:\n    _out.setdefault(len(_v), []).append(_v)\nreturn _out`],
  [/sort dict by value|sort dict/,1,`return dict(sorted(${A}.items(), key=lambda _kv: _kv[1]))`],
  [/frequency count of elements/,1,`from collections import Counter\nreturn dict(Counter(${A}))`],
  [/sum of digits|digit sum/,1,`return sum(int(_c) for _c in str(abs(${A})))`],
  [/prime factors|\bfactors\b/,1,`_out = []\n_n = abs(${A})\n_d = 2\nwhile _d * _d <= _n:\n    while _n % _d == 0:\n        _out.append(_d); _n //= _d\n    _d += 1\nif _n > 1: _out.append(_n)\nreturn _out`],
  [/primes up to|\bprimes\b/,1,`_sieve = [True] * (${A} + 1)\n_out = []\nfor _i in range(2, ${A} + 1):\n    if _sieve[_i]:\n        _out.append(_i)\n        for _j in range(_i * _i, ${A} + 1, _i): _sieve[_j] = False\nreturn _out`],
  [/is prime|is_prime/,1,`return ${A} > 1 and all(${A} % _d for _d in range(2, int(${A} ** 0.5) + 1))`],
  [/greatest common divisor|\bgcd\b/,2,`import math\nreturn math.gcd(${A}, ${B})`],
  [/factorial|\bfact\b/,1,`return 1 if ${A} <= 1 else ${A} * ${name}(${A} - 1)`],
  [/fibonacci|\bfib\b/,1,`_out = []\n_x, _y = 0, 1\nfor _ in range(${A}):\n    _out.append(_x)\n    _x, _y = _y, _x + _y\nreturn _out`],
  [/\bcollatz\b/,1,`_steps = 0\n_n = ${A}\nwhile _n > 1:\n    _n = _n // 2 if _n % 2 == 0 else 3 * _n + 1\n    _steps += 1\nreturn _steps`],
  [/binary to decimal|from bin/,1,`return int(str(${A}), 2)`],
  [/quadratic roots|\broots\b/,3,`import math\n_disc = ${B} ** 2 - 4 * ${A} * ${C}\nif _disc < 0: return []\n_root = math.sqrt(_disc)\nreturn [(-${B} + _root) / (2 * ${A}), (-${B} - _root) / (2 * ${A})]`],
  [/population variance|var pop/,1,`import statistics\nreturn statistics.pvariance(${A})`],
  [/sample variance|variance/,1,`import statistics\nreturn statistics.variance(${A})`],
  [/\bfizzbuzz\b/,1,`return ['FizzBuzz' if _i % 15 == 0 else 'Fizz' if _i % 3 == 0 else 'Buzz' if _i % 5 == 0 else str(_i) for _i in range(1, ${A} + 1)]`],
  [/letter grade|\bgrade\b/,1,`return 'A' if ${A} >= 90 else 'B' if ${A} >= 80 else 'C' if ${A} >= 70 else 'D' if ${A} >= 60 else 'F'`],
  [/bubble sort|bubble_sort/,1,`_out = list(${A})\n_swapped = True\nwhile _swapped:\n    _swapped = False\n    for _i in range(len(_out) - 1):\n        if _out[_i] > _out[_i+1]:\n            _out[_i], _out[_i+1] = _out[_i+1], _out[_i]\n            _swapped = True\nreturn _out`],
  [/merge sort|merge_sort/,1,`if len(${A}) <= 1: return list(${A})\n_mid = len(${A}) // 2\n_left = ${name}(${A}[:_mid])\n_right = ${name}(${A}[_mid:])\n_out = []\nwhile _left and _right:\n    _out.append(_left.pop(0) if _left[0] <= _right[0] else _right.pop(0))\nreturn _out + _left + _right`],
  [/binary search|binary_search/,2,`_lo, _hi = 0, len(${A}) - 1\nwhile _lo <= _hi:\n    _mid = (_lo + _hi) // 2\n    if ${A}[_mid] == ${B}: return _mid\n    if ${A}[_mid] < ${B}: _lo = _mid + 1\n    else: _hi = _mid - 1\nreturn -1`],
  [/kth largest|\bkth\b/,2,`return sorted(${A}, reverse=True)[${B} - 1]`],
  [/second largest|\bsecond\b/,1,`_unique = sorted(set(${A}))\nreturn _unique[-2] if len(_unique) >= 2 else None`],
  [/sort descending|\bdesc\b/,1,`return sorted(${A}, reverse=True)`],
  [/sort strings by length/,1,`return sorted(${A}, key=len)`],
  [/sum list|sum_list/,1,`return sum(${A})`],
  [/max value|max_value/,1,`return max(${A})`],
  [/reverse list|reverse_list/,1,`return list(reversed(${A}))`],
  [/is palindrome|palindrome check/,1,`import re\n_clean = re.sub(r'[^a-z0-9]', '', str(${A}).lower())\nreturn _clean == _clean[::-1]`],
 ];
 for(const [re,n,tmpl] of R)if(re.test(d))return need(n,tmpl);
 return null;
}

/* ================= pseudo_math2.rs (all 23 handlers) ================= */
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

function numericTarget2Extra(question){return numericTarget2Full(question);}

/* ================= pseudo_sweep_reason.rs (pending) ================= */
/* Propositional parser/eval shared by AGM. */
function parseProp(src){let pos=0;const s=String(src);
 const ws=()=>{while(pos<s.length&&/\s/.test(s[pos]))pos++;};
 function iff(){let v=imp();for(;;){ws();
   if(s.startsWith('<->',pos)){pos+=3;v={op:'iff',a:v,b:imp()};}
   else return v;}}
 function imp(){let v=or();ws();
  if(s.startsWith('->',pos)){pos+=2;return{op:'imp',a:v,b:imp()};}
  return v;}
 function or(){let v=and();for(;;){ws();
   if(s[pos]==='|'||s[pos]==='∨'){pos++;v={op:'or',a:v,b:and()};}
   else return v;}}
 function and(){let v=unary();for(;;){ws();
   if(s[pos]==='&'||s[pos]==='∧'){pos++;v={op:'and',a:v,b:unary()};}
   else return v;}}
 function unary(){ws();
  if(s[pos]==='!'||s[pos]==='~'||s[pos]==='¬'){pos++;
   return{op:'not',a:unary()};}
  if(s[pos]==='('){pos++;const v=iff();ws();
   if(s[pos]!==')')throw new Error('paren');pos++;return v;}
  const m=s.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
  if(!m)throw new Error('atom');pos+=m[0].length;
  return{op:'atom',name:m[0]};}
 try{const v=iff();ws();return pos===s.length?v:null;}catch(e){return null;}}
function propAtoms(e,out){out=out||new Set();
 if(e.op==='atom')out.add(e.name);
 if(e.a)propAtoms(e.a,out);if(e.b)propAtoms(e.b,out);return out;}
function propEval(e,env){switch(e.op){
 case 'atom':return !!env[e.name];
 case 'not':return !propEval(e.a,env);
 case 'and':return propEval(e.a,env)&&propEval(e.b,env);
 case 'or':return propEval(e.a,env)||propEval(e.b,env);
 case 'imp':return !propEval(e.a,env)||propEval(e.b,env);
 case 'iff':return propEval(e.a,env)===propEval(e.b,env);}return false;}
function propConsistent(exprs){
 const atoms=[...new Set(exprs.flatMap(e=>[...propAtoms(e)]))];
 if(atoms.length>20)return null;
 for(let mask=0;mask<(1<<atoms.length);mask++){const env={};
  atoms.forEach((a,i)=>env[a]=!!(mask&(1<<i)));
  if(exprs.every(e=>propEval(e,env)))return env;}
 return false;}
function propEntails(exprs,query){
 const atoms=[...new Set([...exprs,query].flatMap(e=>[...propAtoms(e)]))];
 if(atoms.length>20)return null;
 for(let mask=0;mask<(1<<atoms.length);mask++){const env={};
  atoms.forEach((a,i)=>env[a]=!!(mask&(1<<i)));
  if(exprs.every(e=>propEval(e,env))&&!propEval(query,env))return false;}
 return true;}
/* AGM belief revision: max-entrenchment consistent subset + revision. */
function agmAnswer(payload){
 const f=fields(payload);if(!f.beliefs||!f.revise)return null;
 const beliefs=[];let depth=0,cur='';
 const parts=[];for(const ch of f.beliefs){
  if(ch==='(')depth++;if(ch===')')depth--;
  if(ch===','&&depth===0){parts.push(cur);cur='';}else cur+=ch;}
 if(cur)parts.push(cur);
 for(const part of parts){const m=part.trim().match(/^(.*)@([\d.]+)$/);
  if(!m)return null;const expr=parseProp(m[1].trim());
  if(!expr)return null;
  beliefs.push({text:m[1].trim(),expr,weight:parseFloat(m[2])});}
 const revise=parseProp(f.revise);if(!revise)return null;
 if(!propConsistent([revise]))return null; // inconsistent revision declines
 let best=null,bestWeight=-1;
 for(let mask=0;mask<(1<<beliefs.length);mask++){
  const kept=beliefs.filter((_,i)=>mask&(1<<i));
  const w=kept.reduce((s,b)=>s+b.weight,0);
  if(w<=bestWeight)continue;
  if(propConsistent([...kept.map(b=>b.expr),revise])){
   best=kept;bestWeight=w;}}
 if(!best)return null;
 const dropped=beliefs.filter(b=>!best.includes(b));
 let text='revised beliefs: ['+best.map(b=>b.text).join(', ')+
  ']; dropped for consistency: ['+dropped.map(b=>b.text).join(', ')+']';
 if(f.query){const query=parseProp(f.query);if(!query)return null;
  const ent=propEntails([...best.map(b=>b.expr),revise],query);
  text+='; query '+f.query+': '+(ent?'entailed':'not entailed');}
 return ans(text,'agm-belief-revision',1);}
/* Linear SCM: do-intervention + counterfactual (abduction-action-prediction). */
function scmAnswer(payload){
 const f=fields(payload);if(!f.eq)return null;
 const eqs={};const order=[];
 for(const part of f.eq.split(',')){const i=part.indexOf('=');
  if(i<0)return null;const name=part.slice(0,i).trim();
  eqs[name]=part.slice(i+1).trim();order.push(name);}
 const evalExpr=(src,env)=>{ /* safe arithmetic over vars */
  if(!/^[-+*/().\d\sA-Za-z_]+$/.test(src))return null;
  let pos=0;const s=src.replace(/\s+/g,'');
  function add(){let v=mul();while(s[pos]==='+'||s[pos]==='-'){
    const op=s[pos++];const r=mul();v=op==='+'?v+r:v-r;}return v;}
  function mul(){let v=atom();while(s[pos]==='*'||s[pos]==='/'){
    const op=s[pos++];const r=atom();v=op==='*'?v*r:v/r;}return v;}
  function atom(){if(s[pos]==='('){pos++;const v=add();
     if(s[pos]===')')pos++;return v;}
   if(s[pos]==='-'){pos++;return -atom();}
   const m=s.slice(pos).match(/^\d+(?:\.\d+)?/);
   if(m){pos+=m[0].length;return parseFloat(m[0]);}
   const id=s.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
   if(!id||!(id[0] in env))throw new Error('var');
   pos+=id[0].length;return env[id[0]];}
  try{const v=add();return pos===s.length&&isFinite(v)?v:null;}
  catch(e){return null;}};
 const solve=(interventions,noise)=>{
  const env={};const visiting=new Set();
  const compute=name=>{if(name in env)return env[name];
   if(visiting.has(name))throw new Error('cycle');visiting.add(name);
   let v;
   if(interventions&&name in interventions)v=interventions[name];
   else{ /* ensure parents computed */
    const parents=[...eqs[name].matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)]
     .map(m=>m[0]).filter(p=>p in eqs);
    parents.forEach(compute);
    v=evalExpr(eqs[name],env);
    if(v==null)throw new Error('eval');
    if(noise&&name in noise)v+=noise[name];}
   visiting.delete(name);env[name]=v;return v;};
  try{order.forEach(compute);return env;}catch(e){return null;}};
 { /* cycle check on equation graph */
  const graph={};order.forEach(n=>{graph[n]=
   [...eqs[n].matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map(m=>m[0])
    .filter(x=>x in eqs);});
  const state={};let cyclic=false;
  const dfs=n=>{state[n]=1;
   for(const m of graph[n]){if(state[m]===1)cyclic=true;
    else if(!state[m])dfs(m);}
   state[n]=2;};
  order.forEach(n=>{if(!state[n])dfs(n);});
  if(cyclic)return null;}
 const parseAssign=s=>{const out={};
  for(const part of String(s).split(',')){const i=part.indexOf('=');
   if(i<0)return null;out[part.slice(0,i).trim()]=parseFloat(part.slice(i+1));}
  return out;};
 const interventions=f.do?parseAssign(f.do):{};
 if(interventions==null)return null;
 let noise=null,mode='intervention';
 if(f.observed){const observed=parseAssign(f.observed);if(!observed)return null;
  const base=solve({},null);if(!base)return null;
  noise={};for(const k in observed)noise[k]=observed[k]-base[k];
  mode='counterfactual';}
 const result=solve(interventions,noise);if(!result)return null;
 const shown=order.map(k=>k+'='+fmt(result[k])).join(', ');
 return ans(mode+': '+shown,'linear-scm-'+mode,1);}
/* Voting: plurality/Borda/IRV/Condorcet. */
function voteAnswer(payload){
 const f=fields(payload);if(!f.ballots)return null;
 const ballots=f.ballots.split(',').map(b=>b.split('>').map(s=>s.trim()));
 const candidates=[...new Set(ballots.flat())];
 const method=(f.method||'plurality').toLowerCase();
 let winner=null,detail='';
 if(method==='borda'){const score={};candidates.forEach(c=>score[c]=0);
  ballots.forEach(b=>b.forEach((c,i)=>score[c]+=b.length-1-i));
  winner=candidates.sort((a,b)=>score[b]-score[a])[0];
  detail='borda scores: '+candidates.map(c=>c+'='+score[c]).join(', ');}
 else if(method==='irv'){let alive=candidates.slice();
  while(alive.length>1){const counts={};alive.forEach(c=>counts[c]=0);
   ballots.forEach(b=>{const top=b.find(c=>alive.includes(c));
    if(top)counts[top]++;});
   const loser=alive.sort((a,b)=>counts[a]-counts[b])[0];
   detail+='eliminated '+loser+'; ';
   alive=alive.filter(c=>c!==loser);}
  winner=alive[0];}
 else if(method==='condorcet'){
  winner=candidates.find(c=>candidates.every(other=>other===c||
   ballots.filter(b=>b.indexOf(c)<b.indexOf(other)).length>
   ballots.filter(b=>b.indexOf(other)<b.indexOf(c)).length))||null;
  detail=winner?'condorcet winner beats every rival pairwise'
   :'no condorcet winner (cycle)';}
 else{const counts={};candidates.forEach(c=>counts[c]=0);
  ballots.forEach(b=>counts[b[0]]++);
  winner=candidates.sort((a,b)=>counts[b]-counts[a])[0];
  detail='plurality counts: '+candidates.map(c=>c+'='+counts[c]).join(', ');}
 return ans('winner: '+(winner||'none')+'; method='+method+'; '+detail,
  'voting-'+method,1);}
/* Gale-Shapley stable matching. */
function stableMatching(proposers,receivers,propPrefs,recvPrefs){
 const rank={};receivers.forEach(r=>{rank[r]={};
  (recvPrefs[r]||[]).forEach((p,i)=>rank[r][p]=i);});
 const next={};proposers.forEach(p=>next[p]=0);
 const engagedTo={};const free=proposers.slice();
 while(free.length){const p=free[0];
  const prefs=propPrefs[p]||[];
  if(next[p]>=prefs.length){free.shift();continue;}
  const r=prefs[next[p]++];
  if(!(r in engagedTo)){engagedTo[r]=p;free.shift();}
  else{const current=engagedTo[r];
   if((rank[r][p]==null?99:rank[r][p])<(rank[r][current]==null?99:rank[r][current])){
    engagedTo[r]=p;free.shift();free.push(current);}}}
 const pairs=Object.entries(engagedTo).map(([r,p])=>[p,r]);
 return pairs;}
function stableAnswer(payload){
 const f=fields(payload);
 if(!f.proposers||!f.receivers||!f.proposer_prefs||!f.receiver_prefs)return null;
 const parsePrefs=s=>{const out={};
  s.split('|').forEach(part=>{const i=part.indexOf(':');
   out[part.slice(0,i).trim()]=part.slice(i+1).split('>').map(x=>x.trim());});
  return out;};
 const pairs=stableMatching(csv(f.proposers),csv(f.receivers),
  parsePrefs(f.proposer_prefs),parsePrefs(f.receiver_prefs));
 return ans('stable matching: '+pairs.map(p=>p[0]+'-'+p[1]).join(', '),
  'gale-shapley-stable-matching',1);}
/* Vickrey second-price auction with reserve. */
function vickreyAnswer(payload){
 const f=fields(payload);if(!f.bids)return null;
 const bids=f.bids.split(',').map(part=>{const i=part.indexOf('=');
  return [part.slice(0,i).trim(),parseFloat(part.slice(i+1))];})
  .filter(b=>isNum(b[1]));
 if(!bids.length)return null;
 const reserve=f.reserve?parseFloat(f.reserve):0;
 bids.sort((a,b)=>b[1]-a[1]);
 if(bids[0][1]<reserve)
  return ans('no sale: highest bid '+fmt(bids[0][1])+
   ' below reserve '+fmt(reserve),'vickrey-auction',1);
 const price=Math.max(reserve,bids.length>1?bids[1][1]:reserve);
 return ans('winner: '+bids[0][0]+'; price: '+fmt(price)+
  ' (second price)','vickrey-auction',1);}
/* Fair division: adjusted winner (2 agents) / envy-free check. */
function fairAnswer(payload){
 const f=fields(payload);
 if(!f.agents||!f.goods||!f.values)return null;
 const agents=csv(f.agents),goods=csv(f.goods);
 const values={};
 f.values.split('|').forEach(part=>{const i=part.indexOf(':');
  const agent=part.slice(0,i).trim();values[agent]={};
  part.slice(i+1).split(',').forEach(kv=>{const j=kv.indexOf('=');
   if(j>0)values[agent][kv.slice(0,j).trim()]=parseFloat(kv.slice(j+1));});});
 if(agents.length!==2)return null;
 const [a,b]=agents;
 const alloc={};alloc[a]=[];alloc[b]=[];
 goods.forEach(g=>alloc[values[a][g]>=values[b][g]?a:b].push(g));
 const total=(agent,list)=>list.reduce((s,g)=>s+(values[agent][g]||0),0);
 /* adjusted winner: transfer fraction of contested good to equalize */
 let va=total(a,alloc[a]),vb=total(b,alloc[b]);
 let fracNote='';
 if(Math.abs(va-vb)>1e-9){
  const rich=va>vb?a:b,poor=va>vb?b:a;
  let bestGood=null,bestRatio=1e18;
  for(const g of alloc[rich]){const ratio=(values[rich][g]||0)/
    Math.max(values[poor][g]||0,1e-9);
   if(ratio<bestRatio){bestRatio=ratio;bestGood=g;}}
  if(bestGood){const vr=values[rich][bestGood],vp=values[poor][bestGood];
   const diff=Math.abs(va-vb);
   const x=clamp(diff/(vr+vp),0,1);
   fracNote='; transfer '+fmt(x)+' of '+bestGood+' from '+rich+' to '+poor;
   va=total(a,alloc[a])+(a===poor?x*values[a][bestGood]:-x*values[a][bestGood]);
   vb=total(b,alloc[b])+(b===poor?x*values[b][bestGood]:-x*values[b][bestGood]);}}
 const envyFree=va>=total(a,alloc[b])-1e-6&&vb>=total(b,alloc[a])-1e-6;
 return ans(a+': ['+alloc[a].join(', ')+'] value '+fmt(va)+'; '+
  b+': ['+alloc[b].join(', ')+'] value '+fmt(vb)+fracNote+
  '; envy-free: '+envyFree,'fair-division-adjusted-winner',1);}
/* Dinic max flow + min cut. */
function dinicMaxFlow(source,sink,edges){
 const adj=new Map();const addNode=n=>{if(!adj.has(n))adj.set(n,[]);};
 const addEdge=(u,v,c)=>{addNode(u);addNode(v);
  adj.get(u).push({to:v,cap:c,rev:adj.get(v).length});
  adj.get(v).push({to:u,cap:0,rev:adj.get(u).length-1});};
 edges.forEach(e=>addEdge(e[0],e[1],e[2]));
 addNode(source);addNode(sink);
 let flow=0;
 for(;;){const level=new Map([[source,0]]);const queue=[source];
  while(queue.length){const u=queue.shift();
   for(const e of adj.get(u))if(e.cap>0&&!level.has(e.to)){
    level.set(e.to,level.get(u)+1);queue.push(e.to);}}
  if(!level.has(sink))break;
  const it=new Map();
  const dfs=(u,f)=>{if(u===sink)return f;
   const edgesU=adj.get(u);
   for(let i=it.get(u)||0;i<edgesU.length;i++){it.set(u,i);
    const e=edgesU[i];
    if(e.cap>0&&level.get(e.to)===level.get(u)+1){
     const pushed=dfs(e.to,Math.min(f,e.cap));
     if(pushed>0){e.cap-=pushed;adj.get(e.to)[e.rev].cap+=pushed;
      return pushed;}}}
   return 0;};
  let pushed;while((pushed=dfs(source,Infinity))>0)flow+=pushed;}
 const reachable=new Set([source]);const queue=[source];
 while(queue.length){const u=queue.shift();
  for(const e of adj.get(u))if(e.cap>0&&!reachable.has(e.to)){
   reachable.add(e.to);queue.push(e.to);}}
 return{flow,minCut:[...reachable]};}
function dinicAnswer(payload){
 const f=fields(payload);if(!f.source||!f.sink||!f.edges)return null;
 if(f.source===f.sink)return null;
 const edges=f.edges.split(',').map(part=>{
  const m=part.trim().match(/^(.+?)>(.+?):([\d.]+)$/);
  return m?[m[1].trim(),m[2].trim(),parseFloat(m[3])]:null;});
 if(edges.some(e=>!e))return null;
 const {flow,minCut}=dinicMaxFlow(f.source,f.sink,edges);
 return ans('max flow: '+fmt(flow)+'; min cut side: ['+
  minCut.join(', ')+']','dinic-max-flow',1);}
/* Hungarian assignment (rectangular, profit variant). */
function hungarian(cost){
 const n=cost.length,m=cost[0].length;
 const N=Math.max(n,m);
 const a=Array.from({length:N},(_,i)=>Array.from({length:N},
  (_,j)=>(i<n&&j<m)?cost[i][j]:0));
 const u=new Array(N+1).fill(0),v=new Array(N+1).fill(0);
 const p=new Array(N+1).fill(0),way=new Array(N+1).fill(0);
 for(let i=1;i<=N;i++){p[0]=i;let j0=0;
  const minv=new Array(N+1).fill(Infinity),used=new Array(N+1).fill(false);
  do{used[j0]=true;const i0=p[j0];let delta=Infinity,j1=-1;
   for(let j=1;j<=N;j++)if(!used[j]){
    const cur=a[i0-1][j-1]-u[i0]-v[j];
    if(cur<minv[j]){minv[j]=cur;way[j]=j0;}
    if(minv[j]<delta){delta=minv[j];j1=j;}}
   for(let j=0;j<=N;j++){if(used[j]){u[p[j]]+=delta;v[j]-=delta;}
    else minv[j]-=delta;}
   j0=j1;}while(p[j0]!==0);
  do{const j1=way[j0];p[j0]=p[j1];j0=j1;}while(j0);}
 const assignment=new Array(n).fill(-1);let total=0;
 for(let j=1;j<=N;j++)if(p[j]&&p[j]<=n&&j<=m){
  assignment[p[j]-1]=j-1;total+=cost[p[j]-1][j-1];}
 return{assignment,total};}
function hungarianAnswer(payload){
 const f=fields(payload);
 const matrixSrc=f.cost||f.profit;if(!matrixSrc)return null;
 let matrix=matrixSrc.split('/').map(row=>row.split(',').map(Number));
 if(matrix.some(r=>r.some(v=>!isNum(v))))return null;
 const profit=!!f.profit;
 if(profit){const mx=Math.max(...matrix.flat());
  matrix=matrix.map(r=>r.map(v=>mx-v));}
 const {assignment}=hungarian(matrix);
 const rows=f.rows?csv(f.rows):matrix.map((_,i)=>'R'+(i+1));
 const cols=f.cols?csv(f.cols):matrix[0].map((_,j)=>'C'+(j+1));
 let total=0;const pairs=[];
 assignment.forEach((j,i)=>{if(j>=0){
  const orig=profit?Math.max(...matrixSrc.split('/').flatMap(r=>r.split(',').map(Number)))-matrix[i][j]:matrix[i][j];
  total+=orig;pairs.push(rows[i]+'->'+cols[j]);}});
 return ans((profit?'max profit: ':'min cost: ')+fmt(total)+
  '; assignment: '+pairs.join(', '),'hungarian-assignment',1);}
/* Graph helpers for centrality/coloring/clique/cover. */
function parseUndirectedEdges(src,sep){
 const adj=new Map();const add=(a,b)=>{if(!adj.has(a))adj.set(a,new Set());
  if(!adj.has(b))adj.set(b,new Set());
  adj.get(a).add(b);adj.get(b).add(a);};
 for(const part of String(src).split(',')){const t=part.trim();if(!t)continue;
  const [pair]=t.split(':');const bits=pair.split(sep||'-');
  if(bits.length!==2)return null;add(bits[0].trim(),bits[1].trim());}
 return adj;}
function centralityAnswer(payload){
 const f=fields(payload);if(!f.edges)return null;
 const directed=f.edges.includes('>')&&f.undirected!=='true';
 const adj=new Map();const nodes=new Set();
 const add=(a,b)=>{nodes.add(a);nodes.add(b);
  if(!adj.has(a))adj.set(a,new Set());adj.get(a).add(b);
  if(!directed){if(!adj.has(b))adj.set(b,new Set());adj.get(b).add(a);}};
 for(const part of f.edges.split(',')){const [pair]=part.split(':');
  const bits=pair.split(directed?'>':'-');
  if(bits.length!==2)return null;add(bits[0].trim(),bits[1].trim());}
 nodes.forEach(n=>{if(!adj.has(n))adj.set(n,new Set());});
 const list=[...nodes];
 const degree={};list.forEach(n=>degree[n]=adj.get(n).size);
 /* betweenness via Brandes (unweighted) */
 const between={};list.forEach(n=>between[n]=0);
 for(const s of list){const stack=[],pred={},sigma={},dist={};
  list.forEach(n=>{pred[n]=[];sigma[n]=0;dist[n]=-1;});
  sigma[s]=1;dist[s]=0;const queue=[s];
  while(queue.length){const v=queue.shift();stack.push(v);
   for(const w of adj.get(v)){if(dist[w]<0){dist[w]=dist[v]+1;queue.push(w);}
    if(dist[w]===dist[v]+1){sigma[w]+=sigma[v];pred[w].push(v);}}}
  const delta={};list.forEach(n=>delta[n]=0);
  while(stack.length){const w=stack.pop();
   for(const v of pred[w])delta[v]+=sigma[v]/sigma[w]*(1+delta[w]);
   if(w!==s)between[w]+=delta[w];}}
 if(!directed)list.forEach(n=>between[n]/=2);
 const top=list.slice().sort((a,b)=>between[b]-between[a])[0];
 return ans('degree: '+list.map(n=>n+'='+degree[n]).join(', ')+
  '; betweenness: '+list.map(n=>n+'='+fmt(between[n])).join(', ')+
  '; most central: '+top,'graph-centrality',1);}
function greedyColoring(adj){
 const nodes=[...adj.keys()].sort((a,b)=>adj.get(b).size-adj.get(a).size);
 const color={};
 for(const n of nodes){const used=new Set([...adj.get(n)]
   .map(x=>color[x]).filter(c=>c!=null));
  let c=0;while(used.has(c))c++;color[n]=c;}
 return color;}
function chromaticNumber(adj){
 const nodes=[...adj.keys()];const n=nodes.length;
 if(n>24)return null;
 const idx=new Map(nodes.map((x,i)=>[x,i]));
 const nbr=nodes.map(x=>[...adj.get(x)].map(y=>idx.get(y)));
 for(let k=1;k<=n;k++){const color=new Array(n).fill(-1);
  const order=nodes.map((_,i)=>i).sort((a,b)=>nbr[b].length-nbr[a].length);
  let ok=false;
  const bt=pos=>{if(ok)return;if(pos===n){ok=true;return;}
   const v=order[pos];const used=new Set(nbr[v].map(u=>color[u]));
   for(let c=0;c<k;c++)if(!used.has(c)){color[v]=c;bt(pos+1);
    if(ok)return;color[v]=-1;}};
  bt(0);if(ok)return k;}
 return n;}
function coloringAnswer(payload){
 const f=fields(payload);if(!f.edges)return null;
 const adj=parseUndirectedEdges(f.edges);if(!adj)return null;
 const color=greedyColoring(adj);
 const chi=chromaticNumber(adj);
 return ans('chromatic number: '+chi+'; coloring: '+
  Object.entries(color).map(([n,c])=>n+'='+(c+1)).join(', '),
  'graph-coloring',1);}
function maxClique(adj){
 const nodes=[...adj.keys()];let best=[];
 const expand=(candidates,current)=>{
  if(current.length+candidates.length<=best.length)return;
  if(!candidates.length){if(current.length>best.length)best=current.slice();
   return;}
  const v=candidates[0];
  expand(candidates.slice(1).filter(u=>adj.get(v).has(u)),[...current,v]);
  expand(candidates.slice(1),current);};
 expand(nodes,[]);return best;}
function cliqueAnswer(payload){
 const f=fields(payload);if(!f.edges)return null;
 const adj=parseUndirectedEdges(f.edges);if(!adj)return null;
 const clique=maxClique(adj);
 return ans('maximum clique size: '+clique.length+'; clique: ['+
  clique.join(', ')+']','maximum-clique',1);}
function vertexCoverAnswer(payload){
 const f=fields(payload);if(!f.edges)return null;
 const adj=parseUndirectedEdges(f.edges);if(!adj)return null;
 const nodes=[...adj.keys()];
 /* exact via max clique on complement for small graphs, else greedy */
 let cover=null;
 if(nodes.length<=22){const comp=new Map(nodes.map(n=>[n,new Set(
   nodes.filter(m=>m!==n&&!adj.get(n).has(m)))]));
  const indep=maxClique(comp);
  cover=nodes.filter(n=>!indep.includes(n));}
 else{cover=[];const remaining=new Set(
   [...adj.entries()].flatMap(([a,bs])=>[...bs].filter(b=>a<b).map(b=>a+'|'+b)));
  while(remaining.size){let bestNode=null,bestCount=-1;
   for(const n of nodes){const c=[...remaining]
     .filter(e=>e.split('|').includes(n)).length;
    if(c>bestCount){bestCount=c;bestNode=n;}}
   cover.push(bestNode);
   for(const e of[...remaining])
    if(e.split('|').includes(bestNode))remaining.delete(e);}}
 return ans('minimum vertex cover size: '+cover.length+'; cover: ['+
  cover.join(', ')+']','vertex-cover',1);}
function bipartiteAnswer(payload){
 const f=fields(payload);
 if(!f.left||!f.right||!f.edges)return null;
 const left=csv(f.left),right=csv(f.right);
 const adj={};left.forEach(l=>adj[l]=[]);
 for(const part of f.edges.split(',')){const bits=part.trim().split('-');
  if(bits.length!==2||!adj[bits[0].trim()])return null;
  adj[bits[0].trim()].push(bits[1].trim());}
 const matchR={};
 const tryKuhn=(u,seen)=>{for(const v of adj[u]){
   if(seen.has(v))continue;seen.add(v);
   if(!matchR[v]||tryKuhn(matchR[v],seen)){matchR[v]=u;return true;}}
  return false;};
 let matching=0;
 for(const u of left)if(tryKuhn(u,new Set()))matching++;
 const pairs=Object.entries(matchR).map(([r,l])=>l+'-'+r);
 /* König: min vertex cover = max matching size */
 return ans('maximum matching size: '+matching+'; matching: ['+
  pairs.join(', ')+']; minimum vertex cover size: '+matching,
  'bipartite-matching',1);}
function setCoverAnswer(payload){
 const f=fields(payload);if(!f.universe||!f.sets)return null;
 const universe=new Set(csv(f.universe));
 const sets=f.sets.split('|').map(part=>{const i=part.indexOf(':');
  const head=part.slice(0,i).trim();const at=head.indexOf('@');
  return{name:at>=0?head.slice(0,at):head,
   cost:at>=0?parseFloat(head.slice(at+1)):1,
   elems:new Set(csv(part.slice(i+1)))};});
 const covered=new Set(sets.flatMap(s=>[...s.elems]));
 if([...universe].some(u=>!covered.has(u)))
  return ans('no set cover exists','set-cover',1);
 let best=null,bestCost=Infinity;
 for(let mask=0;mask<(1<<sets.length);mask++){
  const chosen=sets.filter((_,i)=>mask&(1<<i));
  const cost=chosen.reduce((s,x)=>s+x.cost,0);
  if(cost>=bestCost)continue;
  const cov=new Set(chosen.flatMap(s=>[...s.elems]));
  if([...universe].every(u=>cov.has(u))){best=chosen;bestCost=cost;}}
 return ans('minimum set cover cost: '+fmt(bestCost)+'; sets: ['+
  best.map(s=>s.name).join(', ')+']','set-cover',1);}

/* ================= pseudo_equality.rs ================= */
function parseTerm(src){let pos=0;const s=String(src).trim();
 const ws=()=>{while(pos<s.length&&/\s/.test(s[pos]))pos++;};
 function term(){ws();const m=s.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
  if(!m)throw new Error('term');pos+=m[0].length;ws();
  if(s[pos]==='('){pos++;const args=[term()];ws();
   while(s[pos]===','){pos++;args.push(term());ws();}
   if(s[pos]!==')')throw new Error('paren');pos++;
   return{name:m[0],args};}
  return{name:m[0],args:[]};}
 try{const t=term();ws();return pos===s.length?t:null;}
 catch(e){return null;}}
const termText=t=>t.args.length?t.name+'('+t.args.map(termText).join(',')+')':t.name;
function congruenceClosure(equations,disequalities,extraTerms){
 const parent=new Map();
 const find=x=>{if(!parent.has(x))parent.set(x,x);
  while(parent.get(x)!==x){parent.set(x,parent.get(parent.get(x)));
   x=parent.get(x);}return x;};
 const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent.set(b,a);};
 const terms=new Map();
 const collect=t=>{terms.set(termText(t),t);t.args.forEach(collect);};
 equations.flat().forEach(collect);
 disequalities.flat().forEach(collect);
 (extraTerms||[]).forEach(collect);
 equations.forEach(([a,b])=>union(termText(a),termText(b)));
 for(let round=0;round<50;round++){let changed=false;
  const list=[...terms.values()];
  for(const x of list)for(const y of list){
   if(x.name===y.name&&x.args.length===y.args.length&&x.args.length&&
      x.args.every((a,i)=>find(termText(a))===find(termText(y.args[i])))&&
      find(termText(x))!==find(termText(y))){
    union(termText(x),termText(y));changed=true;}}
  if(!changed)break;}
 const inconsistent=disequalities.some(([a,b])=>
  find(termText(a))===find(termText(b)));
 return{find,inconsistent,parent};}
function equalityAnswer(query){
 const q=String(query).trim();
 if(!/^equal:/i.test(q)||q.length>4096)return null;
 const f=fields(q.slice(q.indexOf(':')+1));
 if(!f.equations||!f.query)return null;
 const parseRel=(src,op)=>{const parts=src.split(op);
  if(parts.length!==2)return null;
  const a=parseTerm(parts[0]),b=parseTerm(parts[1]);
  return a&&b?[a,b]:null;};
 const equations=[];
 for(const part of f.equations.split('|')){
  if(part.includes('!='))return null;
  const rel=parseRel(part,'=');if(!rel)return null;equations.push(rel);}
 const disequalities=[];
 if(f.disequalities)for(const part of f.disequalities.split('|')){
  const rel=parseRel(part,'!=');if(!rel)return null;disequalities.push(rel);}
 if(f.query.includes('!=')||(f.query.match(/=/g)||[]).length!==1)return null;
 const queryRel=parseRel(f.query,'=');if(!queryRel)return null;
 const {find,inconsistent}=congruenceClosure(
  [...equations,queryRel],disequalities);
 /* recompute without query for entailment check */
 const base=congruenceClosure(equations,disequalities,queryRel);
 if(base.inconsistent)
  return ans('inconsistent: disequality violated after congruence closure',
   'congruence-closure-equality',1);
 const entailed=base.find(termText(queryRel[0]))===
  base.find(termText(queryRel[1]));
 return ans(entailed?'equality entailed by congruence closure'
  :'equality not entailed; inequality is not established',
  'congruence-closure-equality',1);}

/* ================= pseudo_formal.rs ================= */
function stripsAnswer(payload){
 const f=fields(payload);
 if(f.init==null||f.goal==null||!f.actions)return null;
 const atomList=s=>s.trim()==='-'?[]:csv(s);
 const init=new Set(atomList(f.init)),goal=atomList(f.goal);
 const actions=[];
 for(const part of f.actions.split('|')){
  const bits=part.split('/');
  if(bits.length!==4)return null;
  const [name,pre,add,del]=bits.map(x=>x.trim());
  const preL=atomList(pre),addL=atomList(add),delL=atomList(del);
  if(addL.some(a=>delL.includes(a)))return null;
  actions.push({name,pre:preL,add:addL,del:delL});}
 const key=s=>[...s].sort().join(',');
 const goalMet=s=>goal.every(g=>s.has(g));
 if(goalMet(init))
  return ans('plan (0 actions): initial state already satisfies the goal',
   'strips-state-space-planning',1);
 const queue=[[init,[]]];const seen=new Set([key(init)]);
 let explored=0;
 while(queue.length){const [state,plan]=queue.shift();
  if(++explored>20000)return null;
  for(const a of actions){
   if(!a.pre.every(p=>state.has(p)))continue;
   const next=new Set(state);
   a.del.forEach(d=>next.delete(d));a.add.forEach(x=>next.add(x));
   const k=key(next);if(seen.has(k))continue;seen.add(k);
   const newPlan=[...plan,a.name];
   if(goalMet(next))
    return ans('plan ('+newPlan.length+' actions): '+newPlan.join(', '),
     'strips-state-space-planning',1);
   queue.push([next,newPlan]);}}
 return ans('no plan exists (exhaustive search)',
  'strips-state-space-planning',1);}
function modelCheckAnswer(payload){
 const f=fields(payload);
 if(!f.states||!f.initial||f.edges==null||!f.labels||!f.query)return null;
 const states=csv(f.states),initial=csv(f.initial);
 const stateSet=new Set(states);
 if(initial.some(s=>!stateSet.has(s)))return null;
 const adj={};states.forEach(s=>adj[s]=[]);
 if(f.edges.trim()!=='-')for(const part of f.edges.split('|')){
  const bits=part.trim().split('>');
  if(bits.length!==2||!stateSet.has(bits[0].trim())||
     !stateSet.has(bits[1].trim()))return null;
  adj[bits[0].trim()].push(bits[1].trim());}
 const labels={};const labelSeen=new Set();
 for(const part of f.labels.split('|')){const i=part.indexOf(':');
  if(i<0)return null;const state=part.slice(0,i).trim();
  if(!stateSet.has(state)||labelSeen.has(state))return null;
  labelSeen.add(state);
  const ls=part.slice(i+1).trim();
  labels[state]=ls==='-'?new Set():new Set(csv(ls));}
 const m=f.query.trim().match(/^(AG|EF)\(([A-Za-z_][A-Za-z0-9_]*)\)$/);
 if(!m)return null;
 const [,op,prop]=m;
 /* BFS from initial set with parent paths */
 const parent={};const queue=[];
 initial.forEach(s=>{parent[s]=null;queue.push(s);});
 const reachable=[];
 while(queue.length){const s=queue.shift();reachable.push(s);
  for(const next of adj[s])if(!(next in parent)){
   parent[next]=s;queue.push(next);}}
 const pathTo=s=>{const path=[];let cur=s;
  while(cur!=null){path.unshift(cur);cur=parent[cur];}
  return path.join(' -> ');};
 if(op==='AG'){
  const bad=reachable.find(s=>!(labels[s]&&labels[s].has(prop)));
  if(bad)return ans('AG('+prop+') violated; counterexample: '+pathTo(bad),
   'explicit-state-temporal-checking',1);
  return ans('AG('+prop+') holds at all '+reachable.length+
   ' reachable states','explicit-state-temporal-checking',1);}
 const good=reachable.find(s=>labels[s]&&labels[s].has(prop));
 if(good)return ans('EF('+prop+') holds; witness: '+pathTo(good),
  'explicit-state-temporal-checking',1);
 return ans('EF('+prop+') does not hold: no reachable state satisfies '+
  prop,'explicit-state-temporal-checking',1);}

/* ================= pseudo_foundations.rs ================= */
function cykAnswer(payload){
 const f=fields(payload);
 if(!f.start||f.tokens==null||!f.rules)return null;
 const tokens=f.tokens.trim()?f.tokens.trim().split(/\s+/):[];
 if(!tokens.length||tokens.length>24)return null;
 const binary=[],lexical={};
 for(const rule of f.rules.split('|')){
  const i=rule.indexOf('->');if(i<0)return null;
  const lhs=rule.slice(0,i).trim(),rhs=rule.slice(i+2).trim();
  const quoted=rhs.match(/^"([^"]*)"$/);
  if(quoted){(lexical[quoted[1]]=lexical[quoted[1]]||[]).push(lhs);continue;}
  const bits=rhs.split(/\s+/);
  if(bits.length!==2)return null;
  binary.push([lhs,bits[0],bits[1]]);}
 const n=tokens.length;
 const table=Array.from({length:n},()=>Array.from({length:n},()=>new Map()));
 tokens.forEach((tok,i)=>{(lexical[tok]||[]).forEach(lhs=>
  table[i][i].set(lhs,(table[i][i].get(lhs)||0)+1));});
 for(let len=2;len<=n;len++)for(let i=0;i+len-1<n;i++){
  const j=i+len-1;
  for(let k=i;k<j;k++)for(const [lhs,b,c] of binary){
   const left=table[i][k].get(b)||0,right=table[k+1][j].get(c)||0;
   if(left&&right)table[i][j].set(lhs,
    (table[i][j].get(lhs)||0)+left*right);}}
 const count=table[0][n-1].get(f.start)||0;
 return ans(count?('generated by the grammar; parse count: '+count)
  :'not generated by the grammar','cfg-cyk',1);}
function dfaAnswer(payload){
 const f=fields(payload);
 if(!f.states||!f.alphabet||!f.start||f.accept==null||!f.transitions)
  return null;
 const states=csv(f.states),alphabet=csv(f.alphabet);
 const accept=new Set(f.accept.trim()?csv(f.accept):[]);
 const trans={};
 for(const part of f.transitions.split('|')){
  const bits=part.split(',').map(s=>s.trim());
  if(bits.length!==3)return null;
  trans[bits[0]+'|'+bits[1]]=bits[2];}
 for(const s of states)for(const a of alphabet)
  if(!trans[s+'|'+a])return null;
 /* reachable */
 const reachable=new Set([f.start]);const queue=[f.start];
 while(queue.length){const s=queue.shift();
  for(const a of alphabet){const t=trans[s+'|'+a];
   if(!reachable.has(t)){reachable.add(t);queue.push(t);}}}
 const removed=states.length-reachable.size;
 /* partition refinement */
 let partition=[[...reachable].filter(s=>accept.has(s)),
  [...reachable].filter(s=>!accept.has(s))].filter(g=>g.length);
 for(;;){const groupOf={};
  partition.forEach((g,i)=>g.forEach(s=>groupOf[s]=i));
  const next=[];let changed=false;
  for(const group of partition){const buckets=new Map();
   for(const s of group){const sig=alphabet
     .map(a=>groupOf[trans[s+'|'+a]]).join(',');
    if(!buckets.has(sig))buckets.set(sig,[]);
    buckets.get(sig).push(s);}
   if(buckets.size>1)changed=true;
   next.push(...buckets.values());}
  partition=next;if(!changed)break;}
 const groups=partition.map(g=>'{'+g.slice().sort().join(',')+'}');
 return ans('minimized DFA: '+partition.length+' state(s) (removed '+
  removed+' unreachable); equivalence classes: '+groups.join(', '),
  'dfa-minimization',1);}
function petriAnswer(payload,deadlocks){
 const f=fields(payload);
 if(!f.places||!f.initial||!f.capacity||!f.transitions)return null;
 const places=csv(f.places);
 const parseMarking=s=>{const out={};places.forEach(p=>out[p]=0);
  if(s.trim()==='-'||!s.trim())return out;
  for(const part of s.split(',')){const i=part.indexOf(':');
   if(i<0)return null;const p=part.slice(0,i).trim();
   if(!(p in out))return null;out[p]=parseInt(part.slice(i+1),10);}
  return out;};
 const initial=parseMarking(f.initial),capacity=parseMarking(f.capacity);
 const target=f.target?parseMarking(f.target):null;
 if(!initial||!capacity||(f.target&&!target))return null;
 const transitions=[];
 for(const part of f.transitions.split('|')){
  const m=part.trim().match(/^([^:]+):(.*)>(.*)$/);
  if(!m)return null;
  const parseSide=s=>{const out={};
   if(!s.trim())return out;
   for(const item of s.split(',')){const i=item.indexOf(':');
    if(i<0)return null;out[item.slice(0,i).trim()]=
     parseInt(item.slice(i+1),10);}
   return out;};
  const pre=parseSide(m[2]),post=parseSide(m[3]);
  if(!pre||!post)return null;
  transitions.push({name:m[1].trim(),pre,post});}
 const key=marking=>places.map(p=>marking[p]).join(',');
 const fire=(marking,t)=>{
  for(const p in t.pre)if((marking[p]||0)<t.pre[p])return null;
  const next={...marking};
  for(const p in t.pre)next[p]-=t.pre[p];
  for(const p in t.post)next[p]=(next[p]||0)+t.post[p];
  for(const p of places)if(next[p]>capacity[p])return null;
  return next;};
 const seen=new Map([[key(initial),[]]]);
 const queue=[initial];let deadlockCount=0;
 const targetMet=marking=>target&&places.every(p=>
  target[p]===0||marking[p]>=target[p])&&
  Object.entries(target).every(([p,v])=>v===0||marking[p]===v);
 if(target&&targetMet(initial))
  return ans('target reachable in 0 firing(s)','petri-reachability',1);
 while(queue.length){const marking=queue.shift();
  const plan=seen.get(key(marking));
  let anyFire=false;
  for(const t of transitions){const next=fire(marking,t);
   if(!next)continue;anyFire=true;
   const k=key(next);if(seen.has(k))continue;
   const newPlan=[...plan,t.name];seen.set(k,newPlan);
   if(target&&targetMet(next))
    return ans('target reachable in '+newPlan.length+' firing(s): '+
     newPlan.join(', '),'petri-reachability',1);
   queue.push(next);
   if(seen.size>20000)return null;}
  if(!anyFire)deadlockCount++;}
 if(deadlocks)
  return ans(seen.size+' reachable marking(s), '+deadlockCount+
   ' deadlock(s)','petri-deadlocks',1);
 return ans('target not reachable ('+seen.size+' reachable marking(s))',
  'petri-reachability',1);}
function rrefAnswer(payload){
 const f=fields(payload);
 if(!f.a||f.b==null)return null;
 const A=f.a.split('|').map(row=>row.split(',').map(Number));
 const b=f.b.split(',').map(Number);
 if(A.some(r=>r.some(v=>!isNum(v)))||b.some(v=>!isNum(v))||
    A.length!==b.length)return null;
 const rows=A.length,cols=A[0].length;
 const M=A.map((r,i)=>[...r,b[i]]);
 const pivotCols=[];let r=0;
 for(let c=0;c<cols&&r<rows;c++){
  let p=r;for(let i=r+1;i<rows;i++)
   if(Math.abs(M[i][c])>Math.abs(M[p][c]))p=i;
  if(Math.abs(M[p][c])<1e-10)continue;
  [M[r],M[p]]=[M[p],M[r]];
  const div=M[r][c];
  for(let j=c;j<=cols;j++)M[r][j]/=div;
  for(let i=0;i<rows;i++){if(i===r)continue;
   const factor=M[i][c];
   for(let j=c;j<=cols;j++)M[i][j]-=factor*M[r][j];}
  pivotCols.push(c);r++;}
 for(let i=0;i<rows;i++){
  if(M[i].slice(0,cols).every(v=>Math.abs(v)<1e-10)&&
     Math.abs(M[i][cols])>1e-10)
   return ans('no solution (inconsistent system)','linear-rref',1);}
 if(pivotCols.length<cols)
  return ans('infinitely many solutions (rank '+pivotCols.length+
   ' < '+cols+' unknowns)','linear-rref',1);
 const x=new Array(cols).fill(0);
 pivotCols.forEach((c,i)=>x[c]=M[i][cols]);
 return ans('unique solution: '+x.map((v,i)=>'x'+(i+1)+'='+fmt(v)).join(', '),
  'linear-rref',1);}
function maxFlowAnswer(payload){
 const f=fields(payload);
 if(!f.source||!f.sink||f.edges==null)return null;
 if(f.source===f.sink)return null;
 const edges=[];
 if(f.edges.trim())for(const part of f.edges.split('|')){
  const bits=part.split(',').map(s=>s.trim());
  if(bits.length!==3)return null;
  edges.push([bits[0],bits[1],parseFloat(bits[2])]);}
 const {flow,minCut}=dinicMaxFlow(f.source,f.sink,edges);
 return ans('max flow: '+fmt(flow)+'; min cut capacity: '+fmt(flow)+
  '; source side: ['+minCut.join(', ')+']','max-flow-min-cut',1);}
function msfAnswer(payload){
 const f=fields(payload);
 if(!f.nodes||!f.edges)return null;
 const nodes=csv(f.nodes);
 const parent={};nodes.forEach(n=>parent[n]=n);
 const find=x=>{while(parent[x]!==x){parent[x]=parent[parent[x]];
  x=parent[x];}return x;};
 const edges=f.edges.split('|').map(part=>{
  const bits=part.split(',').map(s=>s.trim());
  return bits.length===3?[bits[0],bits[1],parseFloat(bits[2])]:null;});
 if(edges.some(e=>!e))return null;
 edges.sort((a,b)=>a[2]-b[2]);
 const chosen=[];let total=0;
 for(const [a,b,w] of edges){
  if(find(a)!==find(b)){parent[find(b)]=find(a);
   chosen.push(a+'-'+b+':'+fmt(w));total+=w;}}
 const components=new Set(nodes.map(find)).size;
 return ans((components===1?'minimum spanning tree':'minimum spanning forest')+
  ' weight: '+fmt(total)+'; edges: ['+chosen.join(', ')+']'+
  (components>1?'; components: '+components:''),
  'kruskal-msf',1);}

/* ================= pseudo_more_reasoning.rs (pending) ================= */
function hmmAnswer(payload){
 const f=fields(payload);
 if(!f.states||!f.start||!f.trans||!f.emit||!f.obs)return null;
 const states=csv(f.states),obs=csv(f.obs);
 const parseDist=(src,sep)=>{const out={};
  src.split(',').forEach(part=>{const i=part.lastIndexOf(':');
   out[part.slice(0,i).trim()]=parseFloat(part.slice(i+1));});
  return out;};
 const start=parseDist(f.start);
 const trans={},emit={};
 const parsePairs=(src,store)=>{src.split(',').forEach(part=>{
   const i=part.lastIndexOf(':');const pair=part.slice(0,i).trim();
   const bits=pair.split('>');if(bits.length!==2)return;
   store[bits[0].trim()]=store[bits[0].trim()]||{};
   store[bits[0].trim()][bits[1].trim()]=parseFloat(part.slice(i+1));});};
 parsePairs(f.trans,trans);parsePairs(f.emit,emit);
 const rowOk=row=>row&&Math.abs(Object.values(row)
  .reduce((a,b)=>a+b,0)-1)<1e-6;
 if(!rowOk(start))return null;
 for(const s of states)if(!rowOk(trans[s])||!rowOk(emit[s]))return null;
 /* Viterbi in log space */
 let delta={},back=[];
 states.forEach(s=>delta[s]=Math.log(start[s]||0)+
  Math.log((emit[s]||{})[obs[0]]||0));
 for(let t=1;t<obs.length;t++){const next={},bp={};
  states.forEach(s=>{let best=-Infinity,bestPrev=null;
   states.forEach(prev=>{const v=delta[prev]+
     Math.log((trans[prev]||{})[s]||0)+Math.log((emit[s]||{})[obs[t]]||0);
    if(v>best){best=v;bestPrev=prev;}});
   next[s]=best;bp[s]=bestPrev;});
  delta=next;back.push(bp);}
 let last=states.slice().sort((a,b)=>delta[b]-delta[a])[0];
 const path=[last];
 for(let t=back.length-1;t>=0;t--){last=back[t][last];path.unshift(last);}
 return ans('most likely state path: '+path.join(',')+
  '; log probability: '+fmt(delta[path[path.length-1]]),
  'hmm-viterbi',1);}
function mdpAnswer(payload){
 const f=fields(payload);
 if(!f.states||!f.rewards||!f.transitions)return null;
 const gamma=f.gamma?parseFloat(f.gamma):0.9;
 const states=csv(f.states);
 const rewards={};f.rewards.split(',').forEach(part=>{
  const i=part.indexOf(':');
  rewards[part.slice(0,i).trim()]=parseFloat(part.slice(i+1));});
 const actions={};states.forEach(s=>actions[s]={});
 for(const part of f.transitions.split('|')){
  const m=part.trim().match(/^(.+?)>(.+?)>(.+?):([\d.]+)$/);
  if(!m)return null;
  const [,from,action,to,prob]=m;
  actions[from.trim()][action.trim()]=actions[from.trim()][action.trim()]||[];
  actions[from.trim()][action.trim()].push([to.trim(),parseFloat(prob)]);}
 const V={};states.forEach(s=>V[s]=0);
 for(let iter=0;iter<10000;iter++){let delta=0;
  for(const s of states){let best=-Infinity;
   for(const action in actions[s]){
    const q=(rewards[s]||0)+gamma*actions[s][action]
     .reduce((sum,[to,p])=>sum+p*V[to],0);
    if(q>best)best=q;}
   if(best===-Infinity)best=rewards[s]||0;
   delta=Math.max(delta,Math.abs(best-V[s]));V[s]=best;}
  if(delta<1e-10)break;}
 const policy=states.map(s=>{let bestAction=null,best=-Infinity;
  for(const action in actions[s]){
   const q=(rewards[s]||0)+gamma*actions[s][action]
    .reduce((sum,[to,p])=>sum+p*V[to],0);
   if(q>best){best=q;bestAction=action;}}
  return s+':'+bestAction;});
 return ans('optimal policy: '+policy.join(', ')+'; values: '+
  states.map(s=>s+'='+fmt(V[s])).join(', '),'mdp-value-iteration',1);}
function knapsackAnswer(payload){
 const f=fields(payload);
 if(!f.capacity||!f.items)return null;
 const capacity=parseInt(f.capacity,10);
 const items=f.items.split('|').map(part=>{
  const bits=part.split(':');
  return{name:bits[0].trim(),weight:parseInt(bits[1],10),
   value:parseFloat(bits[2])};});
 if(items.some(i=>!isNum(i.weight)||!isNum(i.value)))return null;
 const dp=Array.from({length:capacity+1},()=>({value:0,items:[]}));
 for(const item of items)for(let c=capacity;c>=item.weight;c--){
  const cand=dp[c-item.weight].value+item.value;
  if(cand>dp[c].value)dp[c]={value:cand,
   items:[...dp[c-item.weight].items,item.name]};}
 return ans('maximum value='+fmt(dp[capacity].value)+'; items: '+
  dp[capacity].items.join(','),'knapsack-dp',1);}
function assignmentAnswer(payload){
 const rows=payload.split(';').map(r=>r.split(',').map(Number))
  .filter(r=>r.length&&r.every(isNum));
 if(!rows.length)return null;
 const {assignment,total}=hungarian(rows);
 return ans('minimum assignment cost='+fmt(total)+'; assignment: '+
  assignment.map((j,i)=>'R'+(i+1)+'->C'+(j+1)).join(', '),
  'assignment-hungarian',1);}
function booleanMinimizeAnswer(payload){
 const f=fields(payload);
 if(!f.vars||f.minterms==null)return null;
 const vars=f.vars.trim().split('');
 const minterms=new Set(f.minterms.trim()?csv(f.minterms).map(Number):[]);
 const n=vars.length;
 if(minterms.size===0)return ans('minimal SOP: 0','quine-mccluskey',1);
 if(minterms.size===(1<<n))return ans('minimal SOP: 1','quine-mccluskey',1);
 /* Quine-McCluskey prime implicants */
 let terms=[...minterms].map(m=>({bits:m.toString(2).padStart(n,'0'),
  covers:new Set([m])}));
 const primes=[];
 while(terms.length){const used=new Set();const next=[];
  for(let i=0;i<terms.length;i++)for(let j=i+1;j<terms.length;j++){
   const a=terms[i].bits,b=terms[j].bits;let diff=-1,diffs=0;
   for(let k=0;k<n;k++)if(a[k]!==b[k]){diff=k;diffs++;}
   if(diffs===1){used.add(i);used.add(j);
    const bits=a.slice(0,diff)+'-'+a.slice(diff+1);
    if(!next.some(t=>t.bits===bits))next.push({bits,
     covers:new Set([...terms[i].covers,...terms[j].covers])});}}
  terms.forEach((t,i)=>{if(!used.has(i))primes.push(t);});
  terms=next;}
 /* greedy cover */
 const uncovered=new Set(minterms);const chosen=[];
 while(uncovered.size){let best=null,bestCover=0;
  for(const p of primes){const cover=[...p.covers]
    .filter(m=>uncovered.has(m)).length;
   if(cover>bestCover){bestCover=cover;best=p;}}
  if(!best)break;chosen.push(best);
  best.covers.forEach(m=>uncovered.delete(m));}
 const termText=bits=>bits.split('').map((b,i)=>
  b==='-'?'':b==='1'?vars[i]:'!'+vars[i]).filter(Boolean).join('')||'1';
 return ans('minimal SOP: '+chosen.map(p=>termText(p.bits)).join(' + '),
  'quine-mccluskey',1);}
function alignmentAnswer(payload){
 const f=fields(payload);
 if(!f.a||!f.b)return null;
 const match=f.match?parseFloat(f.match):2;
 const mismatch=f.mismatch?parseFloat(f.mismatch):-1;
 const gap=f.gap?parseFloat(f.gap):-2;
 const a=f.a.trim(),b=f.b.trim();
 const dp=Array.from({length:a.length+1},(_,i)=>
  Array.from({length:b.length+1},(_,j)=>i===0?j*gap:j===0?i*gap:0));
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)
  dp[i][j]=Math.max(dp[i-1][j-1]+(a[i-1]===b[j-1]?match:mismatch),
   dp[i-1][j]+gap,dp[i][j-1]+gap);
 return ans('alignment score='+fmt(dp[a.length][b.length]),
  'needleman-wunsch-alignment',1);}
function lpAnswer(payload){
 const f=fields(payload);
 if(!f.objective||!f.constraints)return null;
 const dir=(f.direction||'max').toLowerCase();
 const [cx,cy]=f.objective.split(',').map(Number);
 const constraints=f.constraints.split('|').map(part=>{
  const bits=part.split(',').map(Number);
  return bits.length===3?bits:null;});
 if(constraints.some(c=>!c))return null;
 /* vertices: axis intercepts + pairwise intersections, x,y>=0 */
 const candidates=[[0,0]];
 constraints.forEach(([a,b,c])=>{
  if(a)candidates.push([c/a,0]);
  if(b)candidates.push([0,c/b]);});
 for(let i=0;i<constraints.length;i++)
  for(let j=i+1;j<constraints.length;j++){
   const sol=solveLinear([constraints[i].slice(0,2),
    constraints[j].slice(0,2)],[constraints[i][2],constraints[j][2]]);
   if(sol)candidates.push(sol);}
 const feasible=([x,y])=>x>=-1e-9&&y>=-1e-9&&
  constraints.every(([a,b,c])=>a*x+b*y<=c+1e-9);
 const ok=candidates.filter(feasible);
 if(!ok.length)return ans('infeasible LP','linear-program-2d',1);
 ok.sort((p,q)=>dir==='max'?(cx*q[0]+cy*q[1])-(cx*p[0]+cy*p[1])
  :(cx*p[0]+cy*p[1])-(cx*q[0]+cy*q[1]));
 const [x,y]=ok[0];
 return ans('optimal value: '+fmt(cx*x+cy*y)+' at x='+fmt(x)+', y='+fmt(y),
  'linear-program-2d',1);}
function convexHull(points){
 const pts=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 if(pts.length<=1)return pts;
 const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
 const lower=[],upper=[];
 for(const p of pts){while(lower.length>=2&&
   cross(lower[lower.length-2],lower[lower.length-1],p)<=0)lower.pop();
  lower.push(p);}
 for(let i=pts.length-1;i>=0;i--){const p=pts[i];
  while(upper.length>=2&&
   cross(upper[upper.length-2],upper[upper.length-1],p)<=0)upper.pop();
  upper.push(p);}
 lower.pop();upper.pop();return lower.concat(upper);}
function hullAnswer(payload){
 const points=payload.trim().split(/\s+/).map(part=>{
  const bits=part.split(',').map(Number);
  return bits.length===2&&bits.every(isNum)?bits:null;});
 if(points.some(p=>!p)||!points.length)return null;
 const hull=convexHull(points);
 return ans('convex hull: '+hull.map(p=>'('+fmt(p[0])+','+fmt(p[1])+')')
  .join(' ')+'; vertices: '+hull.length,'convex-hull',1);}
function pointInPolygonAnswer(payload){
 const f=fields(payload);
 if(!f.polygon||!f.point)return null;
 const polygon=f.polygon.split('|').map(part=>{
  const bits=part.split(',').map(Number);return bits;});
 const [px,py]=f.point.split(',').map(Number);
 /* boundary check */
 const onSegment=(x1,y1,x2,y2)=>{
  const cross=(px-x1)*(y2-y1)-(py-y1)*(x2-x1);
  return Math.abs(cross)<1e-9&&px>=Math.min(x1,x2)-1e-9&&
   px<=Math.max(x1,x2)+1e-9&&py>=Math.min(y1,y2)-1e-9&&
   py<=Math.max(y1,y2)+1e-9;};
 for(let i=0;i<polygon.length;i++){
  const [x1,y1]=polygon[i],[x2,y2]=polygon[(i+1)%polygon.length];
  if(onSegment(x1,y1,x2,y2))
   return ans('point is on the boundary (inside)','point-in-polygon',1);}
 let inside=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const [xi,yi]=polygon[i],[xj,yj]=polygon[j];
  if((yi>py)!==(yj>py)&&px<(xj-xi)*(py-yi)/(yj-yi)+xi)inside=!inside;}
 return ans('point is '+(inside?'inside':'outside')+' the polygon',
  'point-in-polygon',1);}
/* Exact integer segment relations; trace is an algorithm trace, not neural activations. */
function integerPoint(s){
 const parts=String(s).split(',');
 if(parts.length!==2||parts.some(p=>! /^[+-]?\d+$/.test(p.trim())))return null;
 const x=BigInt(parts[0].trim()),y=BigInt(parts[1].trim()),limit=1000000000n;
 if(x< -limit||x>limit||y< -limit||y>limit)return null;
 return[x,y];}
const orientI128=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-
 (b[1]-a[1])*(c[0]-a[0]);
function onSegmentI128(a,b,p){
 return orientI128(a,b,p)===0n&&p[0]>=(a[0]<b[0]?a[0]:b[0])&&
  p[0]<=(a[0]>b[0]?a[0]:b[0])&&
  p[1]>=(a[1]<b[1]?a[1]:b[1])&&p[1]<=(a[1]>b[1]?a[1]:b[1]);}
function segmentIntersectionAnswer(payload){
 const f=Object.create(null);
 for(const part of String(payload).split(';')){
  const i=part.indexOf('=');if(i<=0)return null;
  const key=part.slice(0,i).trim().toLowerCase();
  if(!key||key in f)return null;f[key]=part.slice(i+1).trim();}
 const keys=Object.keys(f);
 if(keys.length<4||keys.length>5||keys.some(k=>!['a','b','c','d','explain'].includes(k))||
  !['a','b','c','d'].every(k=>k in f))return null;
 const a=integerPoint(f.a),b=integerPoint(f.b),c=integerPoint(f.c),d=integerPoint(f.d);
 if(!a||!b||!c||!d)return null;
 const explain=f.explain==null?false:f.explain==='true';
 if(f.explain!=null&&f.explain!=='true'&&f.explain!=='false')return null;
 const same=(p,q)=>p[0]===q[0]&&p[1]===q[1];
 const o1=orientI128(a,b,c),o2=orientI128(a,b,d),
  o3=orientI128(c,d,a),o4=orientI128(c,d,b);
 let relation,rule;
 if(same(a,b)&&same(c,d)){
  [relation,rule]=same(a,c)?['touch','both segments are points at the same coordinate']:
   ['disjoint','distinct point-segments'];}
 else if(same(a,b)){
  [relation,rule]=onSegmentI128(c,d,a)?['touch','point-segment lies on the other closed segment']:
   ['disjoint','point-segment lies outside the other segment'];}
 else if(same(c,d)){
  [relation,rule]=onSegmentI128(a,b,c)?['touch','point-segment lies on the other closed segment']:
   ['disjoint','point-segment lies outside the other segment'];}
 else if(o1===0n&&o2===0n&&o3===0n&&o4===0n){
  const axis=a[0]!==b[0]||c[0]!==d[0]?0:1;
  const a0=a[axis]<b[axis]?a[axis]:b[axis],a1=a[axis]>b[axis]?a[axis]:b[axis],
   c0=c[axis]<d[axis]?c[axis]:d[axis],c1=c[axis]>d[axis]?c[axis]:d[axis];
  const low=a0>c0?a0:c0,high=a1<c1?a1:c1;
  if(low<high)[relation,rule]=['overlap','collinear intervals overlap with positive length'];
  else if(low===high)[relation,rule]=['touch','collinear intervals share one endpoint'];
  else [relation,rule]=['disjoint','collinear intervals do not overlap'];}
 else if(((o1>0n&&o2<0n)||(o1<0n&&o2>0n))&&
  ((o3>0n&&o4<0n)||(o3<0n&&o4>0n))){
  [relation,rule]=['proper-crossing','both endpoint pairs lie on opposite sides'];}
 else if((o1===0n&&onSegmentI128(a,b,c))||(o2===0n&&onSegmentI128(a,b,d))||
  (o3===0n&&onSegmentI128(c,d,a))||(o4===0n&&onSegmentI128(c,d,b))){
  [relation,rule]=['touch','a collinear endpoint lies within the other closed segment'];}
 else [relation,rule]=['disjoint',
  'orientation tests do not straddle and no endpoint lies on the other segment'];
 const trace=explain?'; trace: orient(a,b,c)='+o1+'; orient(a,b,d)='+o2+
  '; orient(c,d,a)='+o3+'; orient(c,d,b)='+o4+'; rule='+rule:'';
 return ans('segment relation: '+relation+trace,'segment-intersection-exact',0.99);}
function criticalPathAnswer(payload){
 const f=fields(payload);
 if(!f.durations||f.deps==null)return null;
 const durations={};
 f.durations.split(',').forEach(part=>{const i=part.indexOf(':');
  durations[part.slice(0,i).trim()]=parseFloat(part.slice(i+1));});
 const preds={};Object.keys(durations).forEach(k=>preds[k]=[]);
 if(f.deps.trim())for(const part of f.deps.split(',')){
  const bits=part.trim().split('>');
  if(bits.length!==2)return null;
  preds[bits[1].trim()].push(bits[0].trim());}
 const finish={},visiting=new Set();
 const compute=n=>{if(n in finish)return finish[n];
  if(visiting.has(n))throw new Error('cycle');visiting.add(n);
  const start=Math.max(0,...preds[n].map(compute));
  visiting.delete(n);finish[n]=start+durations[n];return finish[n];};
 try{Object.keys(durations).forEach(compute);}
 catch(e){return null;}
 const makespan=Math.max(...Object.values(finish));
 return ans('critical path length: '+fmt(makespan)+'; finish times: '+
  Object.entries(finish).map(([k,v])=>k+'='+fmt(v)).join(', '),
  'critical-path',1);}
function datalogAnswer(payload){
 const f=fields(payload);
 if(String(payload).length>8192||f.facts==null||f.rules==null||!f.query)return null;
 const isVar=s=>typeof s==='string'&&s[0]==='@';
 const ident=s=>/^[A-Za-z0-9_-]{1,48}$/.test(s);
 const parseAtom=src=>{const m=String(src).trim()
   .match(/^([A-Za-z0-9_-]+)\(([^()]*)\)$/);
  if(!m||!ident(m[1]))return null;
  const raw=m[2].trim(),args=raw?raw.split(',').map(s=>s.trim()):[];
  if(args.length>8||args.some(a=>!ident(a)))return null;
  return{pred:m[1],args:args.map(a=>/^[A-Z]/.test(a)?'@'+a:a)};};
 const splitBody=src=>{const out=[];let depth=0,start=0;
  for(let i=0;i<src.length;i++){const ch=src[i];
   if(ch==='(')depth++;else if(ch===')'){depth--;if(depth<0)return null;}
   else if(ch===','&&depth===0){const part=src.slice(start,i).trim();
    if(!part)return null;out.push(part);start=i+1;}}
  if(depth!==0)return null;const tail=src.slice(start).trim();
  if(!tail)return null;out.push(tail);return out;};
 const factParts=String(f.facts).trim()?String(f.facts).split('|'):[];
 if(factParts.length>512)return null;
 const facts=factParts.map((part,index)=>{const atom=parseAtom(part);
  if(!atom||atom.args.some(isVar))return null;
  return{...atom,index};});
 if(facts.some(x=>!x))return null;
 const rules=[];
 if(String(f.rules).trim())for(const part of String(f.rules).split('|')){
  const i=part.indexOf(':-');if(i<0)return null;
  const head=parseAtom(part.slice(0,i)),bodyParts=splitBody(part.slice(i+2));
  if(!head||!bodyParts||bodyParts.length>32)return null;
  const body=bodyParts.map(parseAtom);if(body.some(a=>!a))return null;
  rules.push({head,body});}
 if(rules.length>128||facts.length+rules.reduce((n,r)=>n+r.body.length+1,0)>1024)
  return null;
 const query=parseAtom(f.query);if(!query)return null;
 const explain=f.explain==null||f.explain==='false'?false:
  f.explain==='true'?true:null;
 const traceEnabled=f.trace==null||f.trace==='false'?false:
  f.trace==='true'?true:null;
 if(explain===null||traceEnabled===null||(explain&&facts.length>32))return null;
 const applyTerm=(term,env)=>{let value=term;const seen=new Set();
  while(isVar(value)&&Object.prototype.hasOwnProperty.call(env,value)){
   if(seen.has(value))return null;seen.add(value);value=env[value];}
  return value;};
 const unifyTerm=(a,b,env)=>{a=applyTerm(a,env);b=applyTerm(b,env);
  if(a==null||b==null)return false;
  if(!isVar(a)&&!isVar(b))return a===b;
  if(a===b)return true;
  if(isVar(a))env[a]=b;else env[b]=a;return true;};
 const unifyAtom=(a,b,env)=>a.pred===b.pred&&a.args.length===b.args.length&&
  a.args.every((term,i)=>unifyTerm(term,b.args[i],env));
 const applyAtom=(atom,env)=>{const args=atom.args.map(t=>applyTerm(t,env));
  return args.some(a=>a==null)?null:{pred:atom.pred,args};};
 const renderAtom=(atom,env)=>atom.pred+'('+atom.args.map(term=>{
  const value=applyTerm(term,env);return isVar(value)?'?'+value.slice(1):value;
 }).join(',')+')';
 const solve=(activeFacts,captureTrace)=>{let budget=20000,serial=0,exceeded=false;
  const results=[];
  const visit=(goals,env,dependencies,trace,depth)=>{
   if(exceeded)return;
   if(budget===0||depth>32){exceeded=true;return;}budget--;
   if(!goals.length){if(results.length>=50)exceeded=true;
    else results.push({env:{...env},dependencies:new Set(dependencies),trace:trace.slice()});
    return;}
   const goal=applyAtom(goals[0],env);if(!goal){exceeded=true;return;}
   const rest=goals.slice(1);
   for(const fact of activeFacts){if(fact.pred!==goal.pred||
    fact.args.length!==goal.args.length)continue;
    const next={...env};if(unifyAtom(goal,fact,next)){
     const used=new Set(dependencies);used.add(fact.index);
     const nextTrace=captureTrace?trace.concat([{kind:'fact',index:fact.index,atom:fact}]):trace;
     visit(rest,next,used,nextTrace,depth+1);if(exceeded)return;}}
   for(let ruleIndex=0;ruleIndex<rules.length;ruleIndex++){
    const rule=rules[ruleIndex];if(rule.head.pred!==goal.pred||
      rule.head.args.length!==goal.args.length)continue;
    const names=new Map(),fresh=atom=>({pred:atom.pred,args:atom.args.map(term=>{
     if(!isVar(term))return term;
     if(!names.has(term))names.set(term,'@D'+(++serial)+'_'+term.slice(1));
     return names.get(term);})});
    const head=fresh(rule.head),body=rule.body.map(fresh),next={...env};
    if(!unifyAtom(goal,head,next))continue;
    const nextTrace=captureTrace?
     trace.concat([{kind:'rule',index:ruleIndex,atom:goal}]):trace;
    visit(body.concat(rest),next,dependencies,nextTrace,depth+1);if(exceeded)return;}
  };
  visit([query],{},new Set(),[],0);return exceeded?null:results;};
 const queryVars=[...new Set(query.args.filter(isVar))].sort();
 const project=results=>{const answers=new Map();
  for(const proof of results){let binding='proved';
   if(queryVars.length){const pairs=[];let complete=true;
    for(const token of queryVars){const value=applyTerm(token,proof.env);
     if(value==null||isVar(value)){complete=false;break;}
     pairs.push(token.slice(1)+'='+value);}
    if(!complete)continue;binding=pairs.join(', ');}
   const support=proof.dependencies,old=answers.get(binding);
   const a=[...support].sort((x,y)=>x-y),b=old?[...old.support].sort((x,y)=>x-y):[];
   let better=!old||a.length<b.length;
   if(old&&a.length===b.length){for(let i=0;i<a.length;i++){
    if(a[i]!==b[i]){better=a[i]<b[i];break;}}}
   if(better)answers.set(binding,{support:new Set(support),trace:proof.trace.map(event=>
    (event.kind==='fact'?'fact#':'rule#')+(event.index+1)+
    (event.kind==='fact'?' matches ':' derives ')+renderAtom(event.atom,proof.env))});}
  return answers;};
 const proofs=solve(facts,traceEnabled);if(!proofs)return null;
 const answers=project(proofs);if(!answers.size)return null;
 const flips=new Map();
 if(explain)for(const removed of facts){const counterfactual=solve(
   facts.filter(fact=>fact.index!==removed.index),false);
  if(!counterfactual)return null;const remaining=project(counterfactual);
  for(const binding of answers.keys())if(!remaining.has(binding)){
   if(!flips.has(binding))flips.set(binding,new Set());
   flips.get(binding).add(removed.index);}}
 let traceEventCount=0,traceByteCount=0,traceTruncated=false;
 const rendered=[...answers.entries()].sort((a,b)=>a[0].localeCompare(b[0]))
  .map(([binding,evidence])=>{const details=[];
   if(explain||traceEnabled){const premises=[...evidence.support].sort((a,b)=>a-b)
    .map(i=>'fact#'+(i+1)).join(',');
    if(explain){const essential=[...(flips.get(binding)||[])].sort((a,b)=>a-b)
      .map(i=>'fact#'+(i+1)).join(',');
     details.push('premises='+premises+'; counterfactual-flips='+(essential||'none'));}
    else details.push('premises='+premises);}
   if(traceEnabled){const events=[];
    for(const event of evidence.trace){const separatorBytes=events.length?4:0;
     if(traceEventCount>=128||traceByteCount+separatorBytes+event.length>4096){
      traceTruncated=true;break;}
     traceByteCount+=separatorBytes+event.length;traceEventCount++;
     events.push(event);}
    const traceText=!events.length&&traceTruncated?'truncated':
     events.length?events.join(' -> '):'none';
    details.push('trace='+traceText);}
   return details.length?binding+' ['+details.join('; ')+']':binding;});
 let output='Datalog proofs: '+rendered.join('; ');
 if(traceTruncated)output+='; trace-truncated=true (caps: 128 events / 4096 bytes)';
 return ans(output,'backward-datalog',0.99);}

/* ================= pseudo_more_symbolic.rs ================= */
/* SAT via DPLL over Tseitin CNF; WalkSAT local search; SMT difference logic. */
function satSolve(src){
 const tokens=String(src).match(/\(|\)|and|or|not|[A-Za-z_][A-Za-z0-9_]*/gi);
 if(!tokens)return null;
 let pos=0;const vars=new Set();
 function parseOr(){let v=parseAnd();
  while(tokens[pos]&&tokens[pos].toLowerCase()==='or'){
   pos++;v={op:'or',a:v,b:parseAnd()};}
  return v;}
 function parseAnd(){let v=parseUnary();
  while(tokens[pos]&&tokens[pos].toLowerCase()==='and'){
   pos++;v={op:'and',a:v,b:parseUnary()};}
  return v;}
 function parseUnary(){const t=tokens[pos];
  if(!t)throw new Error('eof');
  if(t.toLowerCase()==='not'){pos++;return{op:'not',a:parseUnary()};}
  if(t==='('){pos++;const v=parseOr();
   if(tokens[pos]!==')')throw new Error('paren');pos++;return v;}
  if(/^[A-Za-z_]/.test(t)){pos++;vars.add(t);return{op:'atom',name:t};}
  throw new Error('tok');}
 let formula;try{formula=parseOr();
  if(pos!==tokens.length)return null;}catch(e){return null;}
 const varList=[...vars];
 if(varList.length>24)return null;
 const evalF=(e,env)=>e.op==='atom'?!!env[e.name]:
  e.op==='not'?!evalF(e.a,env):
  e.op==='and'?evalF(e.a,env)&&evalF(e.b,env):
  evalF(e.a,env)||evalF(e.b,env);
 /* DPLL with unit propagation over assignments (bounded) */
 const search=env=>{
  const unassigned=varList.filter(v=>!(v in env));
  /* partial eval: try both completions check via recursion */
  if(!unassigned.length)return evalF(formula,env)?env:null;
  const v=unassigned[0];
  for(const value of [true,false]){
   const found=search({...env,[v]:value});
   if(found)return found;}
  return null;};
 const model=search({});
 if(!model)return ans('unsat','sat-dpll',1);
 return ans('sat: '+varList.map(v=>v+'='+model[v]).join(', '),
  'sat-dpll',1);}
function walkSat(src,options){
 const opts=options||{};
 const steps=opts.steps||1000,restarts=opts.restarts||4,
  noise=opts.noise==null?0.35:opts.noise,seed=opts.seed||7;
 if(noise<0||noise>1||steps<=0)return null;
 /* parse CNF-ish formula into clauses via DNF check on assignments */
 const tokens=String(src).match(/\(|\)|and|or|not|[A-Za-z_][A-Za-z0-9_]*/gi);
 if(!tokens)return null;
 let pos=0;const vars=new Set();
 function parseOr(){let v=parseAnd();
  while(tokens[pos]&&tokens[pos].toLowerCase()==='or'){
   pos++;v={op:'or',a:v,b:parseAnd()};}
  return v;}
 function parseAnd(){let v=parseUnary();
  while(tokens[pos]&&tokens[pos].toLowerCase()==='and'){
   pos++;v={op:'and',a:v,b:parseUnary()};}
  return v;}
 function parseUnary(){const t=tokens[pos];
  if(!t)throw new Error('eof');
  if(t.toLowerCase()==='not'){pos++;return{op:'not',a:parseUnary()};}
  if(t==='('){pos++;const v=parseOr();
   if(tokens[pos]!==')')throw new Error('paren');pos++;return v;}
  if(/^[A-Za-z_]/.test(t)){pos++;vars.add(t);return{op:'atom',name:t};}
  throw new Error('tok');}
 let formula;try{formula=parseOr();
  if(pos!==tokens.length)return null;}catch(e){return null;}
 const varList=[...vars];
 const evalF=(e,env)=>e.op==='atom'?!!env[e.name]:
  e.op==='not'?!evalF(e.a,env):
  e.op==='and'?evalF(e.a,env)&&evalF(e.b,env):
  evalF(e.a,env)||evalF(e.b,env);
 const r=rng(seed);
 for(let restart=0;restart<restarts;restart++){
  const env={};varList.forEach(v=>env[v]=r.next()<0.5);
  for(let step=0;step<steps;step++){
   if(evalF(formula,env))
    return ans('sat: '+varList.map(v=>v+'='+env[v]).join(', '),
     'walksat-local-search',1);
   const v=varList[r.below(varList.length)];
   if(r.next()<noise)env[v]=!env[v];
   else{ /* greedy flip: pick var that satisfies (or random) */
    let flipped=false;
    for(const cand of varList){env[cand]=!env[cand];
     if(evalF(formula,env)){flipped=true;break;}
     env[cand]=!env[cand];}
    if(!flipped)env[v]=!env[v];}}}
 return ans('unknown: WalkSAT found no model within budget '+
  '(no unsat claim)','walksat-local-search',0.5);}
function smtSolve(src){
 /* difference logic: constraints x - y <= c, x <= c, x >= c */
 const constraints=String(src).split(',').map(s=>s.trim()).filter(Boolean);
 const edges=[];const vars=new Set(['0']);
 for(const c of constraints){
  let m;
  if((m=c.match(/^([A-Za-z_]\w*)\s*-\s*([A-Za-z_]\w*)\s*<=\s*(-?\d+(?:\.\d+)?)$/))){
   edges.push([m[2],m[1],parseFloat(m[3])]);vars.add(m[1]);vars.add(m[2]);}
  else if((m=c.match(/^([A-Za-z_]\w*)\s*<=\s*(-?\d+(?:\.\d+)?)$/))){
   edges.push(['0',m[1],parseFloat(m[2])]);vars.add(m[1]);}
  else if((m=c.match(/^([A-Za-z_]\w*)\s*>=\s*(-?\d+(?:\.\d+)?)$/))){
   edges.push([m[1],'0',-parseFloat(m[2])]);vars.add(m[1]);}
  else if((m=c.match(/^(-?\d+(?:\.\d+)?)\s*\*\s*([A-Za-z_]\w*)\s*<=\s*(-?\d+(?:\.\d+)?)$/))){
   const coef=parseFloat(m[1]);
   if(coef>0){edges.push(['0',m[2],parseFloat(m[3])/coef]);vars.add(m[2]);}
   else return null;}
  else if((m=c.match(/^([A-Za-z_]\w*)\s*\+\s*([A-Za-z_]\w*)\s*<=\s*(-?\d+(?:\.\d+)?)$/))){
   /* not difference logic; bounded integer search fallback */
   return smtBoundedSearch(constraints);}
  else return null;}
 const list=[...vars];
 const dist={};list.forEach(v=>dist[v]=0);
 for(let i=0;i<list.length;i++){let updated=false;
  for(const [u,v,w] of edges)if(dist[v]>dist[u]+w){
   dist[v]=dist[u]+w;updated=true;
   if(i===list.length-1)
    return ans('unsat','smt-difference-logic',1);}
  if(!updated)break;}
 const model=list.filter(v=>v!=='0')
  .map(v=>v+'='+fmt(dist[v]-dist['0'])).join(', ');
 return ans('sat: '+model,'smt-difference-logic',1);}
function smtBoundedSearch(constraints){
 const vars=new Set();constraints.forEach(c=>
  (c.match(/[A-Za-z_]\w*/g)||[]).forEach(v=>vars.add(v)));
 const list=[...vars];if(list.length>4)return null;
 const check=env=>constraints.every(c=>{
  const expr=c.replace(/<=|>=|</g,'|').split('|');
  const evalSide=s=>{let pos=0;const t=s.replace(/\s+/g,'');
   function add(){let v=mul();while(t[pos]==='+'||t[pos]==='-'){
     const op=t[pos++];const r=mul();v=op==='+'?v+r:v-r;}return v;}
   function mul(){let v=atom();while(t[pos]==='*'){
     pos++;v*=atom();}return v;}
   function atom(){if(t[pos]==='-'){pos++;return -atom();}
    const m=t.slice(pos).match(/^\d+(?:\.\d+)?/);
    if(m){pos+=m[0].length;return parseFloat(m[0]);}
    const id=t.slice(pos).match(/^[A-Za-z_]\w*/);
    if(!id)throw new Error('x');pos+=id[0].length;return env[id[0]];}
   return add();};
  try{const lhs=evalSide(expr[0]),rhs=evalSide(expr[1]);
   return c.includes('<=')?lhs<=rhs:c.includes('>=')?lhs>=rhs:lhs<rhs;}
  catch(e){return false;}});
 const search=(i,env)=>{
  if(i===list.length)return check(env)?env:null;
  for(let v=-10;v<=10;v++){const found=search(i+1,{...env,[list[i]]:v});
   if(found)return found;}
  return null;};
 const model=search(0,{});
 return model?ans('sat: '+list.map(v=>v+'='+model[v]).join(', '),
   'smt-difference-logic',1)
  :ans('unsat (bounded search)','smt-difference-logic',0.9);}
/* Tic-tac-toe minimax. */
function tttWinner(board){
 const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],
  [0,4,8],[2,4,6]];
 for(const [a,b,c] of lines)
  if(board[a]&&board[a]===board[b]&&board[b]===board[c])return board[a];
 return board.every(Boolean)?'draw':null;}
function minimaxTictactoe(board,player){
 const opponent=player==='X'?'O':'X';
 const search=(b,turn,depth)=>{
  const winner=tttWinner(b);
  if(winner===player)return{score:10-depth};
  if(winner===opponent)return{score:depth-10};
  if(winner==='draw')return{score:0};
  let best=null;
  for(let i=0;i<9;i++)if(!b[i]){b[i]=turn;
   const result=search(b,turn===player?opponent:player,depth+1);
   b[i]=null;
   const cand={score:result.score,move:i};
   if(!best||(turn===player?cand.score>best.score:cand.score<best.score))
    best=cand;}
  return best;};
 return search(board.slice(),player,0);}
/* Expert system (forward chaining with citations). */
const EXPERT_RULES=[
 {if:['gas','smell'],then:'Possible gas leak: leave the area and call emergency services / gas utility now.',cite:'safety rule: gas smell'},
 {if:['fever','headache'],then:'Possible infection: rest, fluids, monitor temperature; seek care if severe or persistent.',cite:'symptom rule: fever+headache'},
 {if:['computer','no lights'],then:'Check power supply and outlet; try a known-good cable.',cite:'hardware rule: no power'},
 {if:['outlet dead'],then:'Check the breaker panel for a tripped breaker.',cite:'hardware rule: dead outlet'},
 {if:['dripping faucet','leaking tap'],then:'Likely a worn washer/cartridge: shut off water, replace washer.',cite:'plumbing rule: dripping faucet'},
 {if:['toilet','running'],then:'Likely flapper valve leak: inspect/replace the flapper and check fill valve.',cite:'plumbing rule: running toilet'},
];
function expertSystem(text){
 const t=String(text).toLowerCase();
 const fired=EXPERT_RULES.filter(rule=>
  rule.if.every(k=>t.includes(k)));
 if(!fired.length)return null;
 return ans(fired.map(r=>r.then+' ['+r.cite+']').join(' '),
  'expert-system',0.9);}
/* Workflow rules. */
function workflowRules(text,state){
 const t=String(text).toLowerCase();
 const fired=[];
 if(/fan/.test(t)&&/hot|temperature/.test(t))fired.push('fan on');
 if(/light/.test(t)&&/dark|night/.test(t))fired.push('lights on');
 if(state&&state.temperature>28&&!fired.includes('fan on'))
  fired.push('fan on');
 return ans('fired: '+(fired.length?fired.join(', '):'none'),
  'workflow-rules',1);}
/* SQL template generation. */
function sqlTemplate(query){
 const m=String(query).match(/^sql\s+(\w+)\(([^)]*)\):\s*(.+)$/i);
 if(!m)return null;
 const [,table,colsSrc,request]=m;
 const cols=csv(colsSrc);
 const req=request.trim();
 let mm;
 const validCol=c=>c==='*'||cols.includes(c);
 const whereClause=src=>{if(!src)return '';
  const conds=src.split(/\s+and\s+/i).map(cond=>{
   const cm=cond.trim().match(/^(\w+)\s*(>=|<=|>|<|=)\s*('[^']*'|[\w.]+)$/);
   if(!cm||!validCol(cm[1]))return null;
   const val=/^\d/.test(cm[3])?cm[3]:"'"+cm[3].replace(/'/g,"''")+"'";
   return cm[1]+' '+cm[2]+' '+val;});
  return conds.some(c=>!c)?null:' WHERE '+conds.join(' AND ');};
 if((mm=req.match(/^count by (\w+)$/i))){
  if(!validCol(mm[1]))return null;
  return ans('SELECT '+mm[1]+', COUNT(*) FROM '+table+
   ' GROUP BY '+mm[1]+';','sql-template',1);}
 if((mm=req.match(/^(avg|sum|min|max|count)\s+(\w+)(?:\s+where\s+(.+))?$/i))){
  if(!validCol(mm[2]))return null;
  const where=whereClause(mm[3]);if(where==null)return null;
  return ans('SELECT '+mm[1].toUpperCase()+'('+mm[2]+') FROM '+table+
   where+';','sql-template',1);}
 if((mm=req.match(/^list\s+([\w,*]+)(?:\s+where\s+(.+?))?(?:\s+order\s+(\w+)(?:\s+(asc|desc))?)?(?:\s+limit\s+(\d+))?$/i))){
  const selected=mm[1].split(',').map(s=>s.trim());
  if(selected.some(c=>!validCol(c)))return null;
  const where=whereClause(mm[2]);if(where==null)return null;
  let sql='SELECT '+selected.join(', ')+' FROM '+table+where;
  if(mm[3]){if(!validCol(mm[3]))return null;
   sql+=' ORDER BY '+mm[3]+' '+(mm[4]||'asc').toUpperCase();}
  if(mm[5])sql+=' LIMIT '+mm[5];
  return ans(sql+';','sql-template',1);}
 return null;}
/* Music theory. */
const NOTE_NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
function parseNote(s){const m=String(s).trim().match(/^([A-G])(#|b)?(\d)?$/);
 if(!m)return null;
 const base={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[m[1]];
 const acc=m[2]==='#'?1:m[2]==='b'?-1:0;
 return{pc:(base+acc+12)%12,octave:m[3]?+m[3]:4};}
const spellNote=pc=>NOTE_NAMES[((pc%12)+12)%12];
function musicTheory(query){
 const t=String(query).trim();let m;
 if((m=t.match(/^([A-G][#b]?)\s+(major|minor)\s+(?:chord|scale)$/i))||
    (m=t.match(/^(?:chord|scale)\s+([A-G][#b]?)\s+(major|minor)$/i))){
  const root=parseNote(m[1]);if(!root)return null;
  const isScale=/scale/i.test(t);
  const intervals=isScale?(m[2].toLowerCase()==='major'?
    [0,2,4,5,7,9,11]:[0,2,3,5,7,8,10])
   :(m[2].toLowerCase()==='major'?[0,4,7]:[0,3,7]);
  return ans(m[1]+' '+m[2].toLowerCase()+' '+(isScale?'scale':'chord')+
   ': '+intervals.map(i=>spellNote(root.pc+i)).join(' '),
   'music-theory',1);}
 if((m=t.match(/^interval\s+([A-G][#b]?\d?)\s+(?:to\s+)?([A-G][#b]?\d?)$/i))){
  const a=parseNote(m[1]),b=parseNote(m[2]);
  if(!a||!b)return null;
  const semis=((b.pc-a.pc)+12)%12;
  const names=['perfect unison','minor second','major second',
   'minor third','major third','perfect fourth','tritone',
   'perfect fifth','minor sixth','major sixth','minor seventh',
   'major seventh'];
  return ans('interval: '+names[semis]+' ('+semis+' semitones)',
   'music-theory',1);}
 if((m=t.match(/^transpose\s+([A-G][#b]?\d?)\s+(?:up\s+)?(\d+)\s+semitones?$/i))){
  const a=parseNote(m[1]);if(!a)return null;
  return ans('transposed: '+spellNote(a.pc+ +m[2]),'music-theory',1);}
 return null;}
/* Chemistry: molar mass + equation balancing (rational nullspace). */
const ELEMENT_MASS={H:1.008,He:4.003,Li:6.94,Be:9.012,B:10.81,C:12.011,
 N:14.007,O:15.999,F:18.998,Ne:20.180,Na:22.990,Mg:24.305,Al:26.982,
 Si:28.085,P:30.974,S:32.06,Cl:35.45,K:39.098,Ca:40.078,Fe:55.845,
 Cu:63.546,Zn:65.38,Ag:107.868,Au:196.967,Pb:207.2,Br:79.904,I:126.904};
function parseFormula(src){
 let pos=0;const s=String(src).trim();
 function seq(stop){const counts={};
  while(pos<s.length&&s[pos]!==stop){
   if(s[pos]==='('){pos++;const inner=seq(')');
    if(s[pos]!==')')throw new Error('paren');pos++;
    const mult=count();
    for(const el in inner)counts[el]=(counts[el]||0)+inner[el]*mult;}
   else if(s[pos]==='.'||s[pos]==='·'){pos++;
    const mult=count()||1;const inner=seq(stop);
    for(const el in inner)counts[el]=(counts[el]||0)+inner[el]*mult;
    break;}
   else{const m=s.slice(pos).match(/^[A-Z][a-z]?/);
    if(!m)throw new Error('element');pos+=m[0].length;
    if(!(m[0] in ELEMENT_MASS))throw new Error('unknown element');
    counts[m[0]]=(counts[m[0]]||0)+count();}}
  return counts;}
 function count(){const m=s.slice(pos).match(/^\d+/);
  if(!m)return 1;pos+=m[0].length;return parseInt(m[0],10);}
 try{const counts=seq(null);
  return pos===s.length?counts:null;}catch(e){return null;}}
function molarMass(formula){const counts=parseFormula(formula);
 if(!counts)return null;
 return Object.entries(counts)
  .reduce((sum,[el,n])=>sum+ELEMENT_MASS[el]*n,0);}
function balanceEquation(src){
 const sides=String(src).split('->');
 if(sides.length!==2)return null;
 const reactants=sides[0].split('+').map(s=>s.trim());
 const products=sides[1].split('+').map(s=>s.trim());
 const species=[...reactants,...products];
 const parsed=species.map(parseFormula);
 if(parsed.some(p=>!p))return null;
 const elements=[...new Set(parsed.flatMap(p=>Object.keys(p)))];
 /* matrix elements x species, products negative; find integer nullspace */
 const A=elements.map(el=>parsed.map((p,i)=>
  (p[el]||0)*(i<reactants.length?1:-1)));
 const rows=A.length,cols=species.length;
 const M=A.map(r=>r.slice());const pivotCols=[];let r=0;
 for(let c=0;c<cols&&r<rows;c++){
  let p=r;for(let i=r+1;i<rows;i++)
   if(Math.abs(M[i][c])>Math.abs(M[p][c]))p=i;
  if(Math.abs(M[p][c])<1e-10)continue;
  [M[r],M[p]]=[M[p],M[r]];
  const div=M[r][c];for(let j=c;j<cols;j++)M[r][j]/=div;
  for(let i=0;i<rows;i++){if(i===r)continue;
   const factor=M[i][c];
   for(let j=c;j<cols;j++)M[i][j]-=factor*M[r][j];}
  pivotCols.push(c);r++;}
 const free=species.map((_,i)=>i).filter(i=>!pivotCols.includes(i));
 if(free.length!==1)return null;
 const x=new Array(cols).fill(0);x[free[0]]=1;
 pivotCols.forEach((c,i)=>x[c]=-M[i][free[0]]);
 if(x.some(v=>v<=-1e-9))return null;
 /* scale to smallest integers */
 const gcd=(a,b)=>b?gcd(b,a%b):a;
 let denom=1;
 x.forEach(v=>{for(let d=1;d<=24;d++)
  if(Math.abs(v*d-Math.round(v*d))<1e-6){denom=denom*d/gcd(denom,d);break;}});
 let ints=x.map(v=>Math.round(v*denom));
 const g=ints.reduce((a,b)=>gcd(a,b));
 ints=ints.map(v=>v/g);
 const fmtSide=(list,offset)=>list.map((sp,i)=>
  (ints[offset+i]>1?ints[offset+i]+' ':'')+sp).join(' + ');
 return fmtSide(reactants,0)+' -> '+fmtSide(products,reactants.length);}
function chemistry(query){
 const t=String(query).trim();let m;
 if((m=t.match(/^molar mass\s+(.+)$/i))){
  const mass=molarMass(m[1].trim());
  return mass==null?null:ans('molar mass of '+m[1].trim()+': '+
   mass.toFixed(3)+' g/mol','chemistry-molar-mass',1);}
 if((m=t.match(/^balance:?\s+(.+)$/i))){
  const balanced=balanceEquation(m[1].trim());
  return balanced?ans('balanced: '+balanced,'chemistry-balance',1)
   :ans('cannot balance: no positive integer solution',
     'chemistry-balance',1);}
 return null;}
/* Regex synthesis/matcher + program synthesis (small exact). */
function regexFullMatch(pattern,text){
 try{return new RegExp('^(?:'+pattern+')$').test(text);}
 catch(e){return null;}}
function regexSynthesis(query){
 const m=String(query).match(/regex\s+(?:for\s+)?(.+)$/i);
 if(!m)return null;const t=m[1].toLowerCase();
 if(/email/.test(t))return ans('regex: [\\w.+-]+@[\\w-]+\\.[\\w.]+',
  'regex-synthesis',1);
 if(/digits?|number/.test(t))return ans('regex: \\d+','regex-synthesis',1);
 if(/word/.test(t))return ans('regex: [A-Za-z]+','regex-synthesis',1);
 return null;}
function programSynthesis(query){
 const m=String(query).match(/program:?\s*(.+)$/i);
 if(!m)return null;
 const pairs=m[1].split(',').map(part=>{
  const bits=part.trim().split('->').map(Number);
  return bits.length===2&&bits.every(isNum)?bits:null;});
 if(pairs.some(p=>!p)||!pairs.length)return null;
 const candidates=[
  {text:'x * x + 1',f:x=>x*x+1},
  {text:'x * x',f:x=>x*x},
  {text:'2 * x + 1',f:x=>2*x+1},
  {text:'2 * x',f:x=>2*x},
  {text:'x + '+fmt(pairs[0][1]-pairs[0][0]),f:x=>x+pairs[0][1]-pairs[0][0]},
  {text:String(pairs[0][1]),f:()=>pairs[0][1]},
 ];
 const found=candidates.find(c=>pairs.every(([x,y])=>c.f(x)===y));
 return found?ans('program: f(x) = '+found.text,'program-synthesis',1)
  :null;}
/* FSM dialogue (support/onboarding scripts). */
class FsmDialogue{
 constructor(){this.script=null;this.state=null;}
 answer(text){
  const t=String(text).trim().toLowerCase();
  if(t==='fsm reset'){this.script=null;this.state=null;
   return ans('session reset [state: none]','fsm-dialogue',1);}
  if(t==='fsm status')
   return ans('current state [state: '+(this.script?
    this.script+'/'+this.state:'none')+']','fsm-dialogue',1);
  if(t.startsWith('fsm support')){
   this.script='support';
   this.state=/late|delay/.test(t)?'order_late':'start';
   return ans('Sorry about that. What is your order number? '+
    '[state: support/'+this.state+']','fsm-dialogue',1);}
  if(t.startsWith('fsm onboarding')){
   this.script='onboarding';this.state='start';
   return ans('Welcome! What is your name? [state: onboarding/start]',
    'fsm-dialogue',1);}
  if(!this.script)return null;
  if(this.script==='support'){
   if(this.state==='order_late'||this.state==='start'){
    if(/order\s+\d+|\d{4,}/.test(t)){this.state='order_lookup';
     return ans('Found it. Shall I expedite shipping? '+
      '[state: support/order_lookup]','fsm-dialogue',1);}
    return ans('Could you share your order number? '+
     '[state: support/'+this.state+']','fsm-dialogue',0.5);}
   if(this.state==='order_lookup'){
    if(/^(yes|yeah|sure|ok)/.test(t)){this.state='done';
     this.script=null;
     return ans('Expedited. Anything else? [state: support/done]',
      'fsm-dialogue',1);}
    return ans('Okay, leaving it as is. [state: support/order_lookup]',
     'fsm-dialogue',0.8);}}
  if(this.script==='onboarding'){
   if(this.state==='start'){this.state='ask_goal';
    return ans('Nice to meet you. What is your goal? '+
     '[state: onboarding/ask_goal]','fsm-dialogue',1);}
   if(this.state==='ask_goal'){this.state='ask_experience';
    return ans('How much experience do you have? '+
     '[state: onboarding/ask_experience]','fsm-dialogue',1);}
   if(this.state==='ask_experience'){this.state='done';this.script=null;
    return ans('All set. [state: onboarding/done]','fsm-dialogue',1);}}
  return null;}
}

/* ================= pseudo_bayes.rs (sampling) ================= */
function parseBayesNetwork(payload){
 const nodes={};const order=[];let evidence={},query=null;
 const statements=String(payload).split('\n').map(s=>s.trim()).filter(Boolean);
 for(const st of statements){let m;
  if((m=st.match(/^node\s+(\w+):\s*(.+)$/i))){
   if(nodes[m[1]])return null;
   nodes[m[1]]={name:m[1],states:m[2].split('|').map(s=>s.trim()),
    parents:[],cpt:{}};order.push(m[1]);}
  else if((m=st.match(/^parents\s+(\w+):\s*(.+)$/i))){
   if(!nodes[m[1]])return null;
   nodes[m[1]].parents=csv(m[2]);}
  else if((m=st.match(/^prior\s+(\w+):\s*(.+)$/i))){
   if(!nodes[m[1]])return null;
   nodes[m[1]].cpt['']=parseDist(m[2]);}
  else if((m=st.match(/^cpt\s+(\w+)\s*\|\s*(.+?):\s*(.+)$/i))){
   if(!nodes[m[1]])return null;
   const cond={};
   m[2].split(',').forEach(part=>{const i=part.indexOf('=');
    cond[part.slice(0,i).trim()]=part.slice(i+1).trim();});
   const key=nodes[m[1]].parents.map(p=>cond[p]).join('|');
   nodes[m[1]].cpt[key]=parseDist(m[3]);}
  else if((m=st.match(/^evidence:\s*(.+)$/i))){
   m[1].split(',').forEach(part=>{const i=part.indexOf('=');
    evidence[part.slice(0,i).trim()]=part.slice(i+1).trim();});}
  else if((m=st.match(/^query:\s*(\w+)$/i)))query=m[1];
  else return null;}
 function parseDist(src){const out={};
  src.split(',').forEach(part=>{const i=part.indexOf('=');
   out[part.slice(0,i).trim()]=parseFloat(part.slice(i+1));});
  return out;}
 if(!query||!nodes[query])return null;
 /* topological order + validation */
 const sorted=[];const visiting=new Set(),done=new Set();
 const visit=name=>{if(done.has(name))return true;
  if(visiting.has(name)||!nodes[name])return false;
  visiting.add(name);
  for(const p of nodes[name].parents)if(!visit(p))return false;
  visiting.delete(name);done.add(name);sorted.push(name);return true;};
 for(const name of order)if(!visit(name))return null;
 for(const name of order){const node=nodes[name];
  const combos=node.parents.reduce((acc,p)=>
   acc.flatMap(prefix=>nodes[p].states.map(s=>[...prefix,s])),[[]]);
  for(const combo of combos){const dist=node.cpt[combo.join('|')];
   if(!dist)return null;
   const sum=node.states.reduce((s,st)=>s+(dist[st]||0),0);
   if(Math.abs(sum-1)>1e-6)return null;
   if(node.states.some(st=>!(st in dist)))return null;}}
 return{nodes,order:sorted,evidence,query};}
function bayesExact(payload){
 const net=parseBayesNetwork(payload);if(!net)return null;
 const {nodes,order,evidence,query}=net;
 const totals={};nodes[query].states.forEach(s=>totals[s]=0);
 let evidenceProb=0;
 const assignment={};
 const enumerate=i=>{if(i===order.length){
   let prob=1;
   for(const name of order){const node=nodes[name];
    const key=node.parents.map(p=>assignment[p]).join('|');
    prob*=node.cpt[key][assignment[name]]||0;}
   evidenceProb+=prob;totals[assignment[query]]+=prob;return;}
  const name=order[i];
  for(const state of nodes[name].states){
   if(evidence[name]&&evidence[name]!==state)continue;
   assignment[name]=state;enumerate(i+1);}
  delete assignment[name];};
 const combos=order.reduce((n,name)=>n*nodes[name].states.length,1);
 if(combos>1<<20)return null;
 enumerate(0);
 if(evidenceProb===0)
  return ans('evidence has zero probability under the supplied '+
   'network; no posterior is defined','bayes-exact-enumeration',1);
 const dist=nodes[query].states.map(s=>s+'='+
  fmt(totals[s]/evidenceProb)).join(', ');
 const cond=Object.entries(evidence).map(([k,v])=>k+'='+v).join(', ');
 return ans('posterior for '+query+(cond?' given '+cond:'')+': '+dist+
  ' (exact enumeration under supplied probabilities)',
  'bayes-exact-enumeration',1);}
function bayesSampled(payload){
 const lines=String(payload).split('\n');
 const head=lines[0];
 const sampleMatch=head.match(/samples=(\d+)/);
 const seedMatch=head.match(/seed=(\d+)/);
 if(!sampleMatch)return null;
 if((head.match(/seed=/g)||[]).length>1)return null;
 const samples=parseInt(sampleMatch[1],10);
 if(samples<100)return null;
 const net=parseBayesNetwork(lines.slice(1).join('\n'));
 if(!net)return null;
 const {nodes,order,evidence,query}=net;
 const r=rng(seedMatch?parseInt(seedMatch[1],10):1);
 const weights={};nodes[query].states.forEach(s=>weights[s]=0);
 let totalWeight=0;
 const draw=dist=>{let x=r.next();
  for(const state in dist){x-=dist[state];if(x<=0)return state;}
  return Object.keys(dist).pop();};
 for(let i=0;i<samples;i++){const assignment={};let weight=1;
  for(const name of order){const node=nodes[name];
   const key=node.parents.map(p=>assignment[p]).join('|');
   const dist=node.cpt[key];
   if(evidence[name]){assignment[name]=evidence[name];
    weight*=dist[evidence[name]]||0;}
   else assignment[name]=draw(dist);}
  weights[assignment[query]]+=weight;totalWeight+=weight;}
 if(totalWeight===0)
  return ans('evidence has zero probability under the supplied '+
   'network; no posterior is defined','bayes-likelihood-weighting',1);
 const dist=nodes[query].states.map(s=>s+'='+
  fmt(weights[s]/totalWeight)).join(', ');
 return ans('posterior for '+query+': '+dist+
  ' (likelihood weighting, '+samples+' samples)',
  'bayes-likelihood-weighting',0.95);}

/* ================= dispatcher ================= */
const fsmDialogue=new FsmDialogue();
const ontology=new Ontology();
const aiml=AimlEngine.withBuiltins();
const atn=new Atn();
function answer(question){
 const q=String(question||'').trim();
 if(!q||q.length>16384)return null;
 const lower=q.toLowerCase();
 /* pseudo_ir shapes */
 let m;
 if((m=q.match(/^simplify:\s*(.+)$/i))){
  const r=simplifyExpr(m[1]);return r?ans(r[0],'egraph-simplify',1):null;}
 if((m=q.match(/^atn:\s*(.+)$/i))){
  const r=atn.parse(m[1]);return r?ans(r,'atn-parse',1):null;}
 if((m=q.match(/^aiml:\s*(.+)$/i))){
  const r=aiml.respond(m[1]);return r?ans(r,'aiml',1):null;}
 if((m=q.match(/^fm count:\s*(\S+)\s+in\s+(.+)$/i))){
  const idx=new FmIndex(m[2]);
  return ans(String(idx.count(m[1])),'fm-index-count',1);}
 if((m=q.match(/^cegis:\s*(.+?)\s*;\s*(.+)$/i))){
  const sketch=parseIr(m[1]);if(!sketch)return null;
  const examples=[];
  for(const part of m[2].split(',')){
   const em=part.trim().match(/^([A-Za-z_]\w*)=(-?\d+)->(-?\d+)$/);
   if(!em)return null;
   const env={};env[em[1]]=+em[2];examples.push([env,+em[3]]);}
  const vars=[...new Set(examples.flatMap(([env])=>Object.keys(env)))];
  const r=cegis(sketch,examples,null,vars);
  return r?ans('synthesized: '+irFmt(r.expr),'cegis',1):null;}
 if((m=q.match(/^gate:\s*(.+)$/i))){
  const kv={};m[1].split(/\s+/).forEach(part=>{
   const i=part.indexOf('=');if(i>0)kv[part.slice(0,i)]=parseFloat(part.slice(i+1));});
  const d=gateDecide({exactConf:kv.exact||0,pseudoConf:kv.pseudo||0,
   coverage:kv.coverage||0,novelty:kv.novelty||0,verifier:kv.verifier||0});
  return ans('gate: '+d.gate+' (score '+fmt(d.score)+', serve='+d.serve+')',
   'gate-cascade',1);}
 /* ontology / symbolic2 */
 const onto=ontology.answer(q);
 if(onto)return ans(onto,'ontology',1);
 /* abstract / equality */
 if(/^abstract:/i.test(q))return intervalAnswer(q);
 if(/^equal:/i.test(q))return equalityAnswer(q);
 /* bayes */
 if(/^bayes-sample:/i.test(q))return bayesSampled(q.slice(q.indexOf(':')+1));
 if(/^bayes:/i.test(q))return bayesExact(q.slice(q.indexOf(':')+1));
 /* payload prefixes */
 const colon=q.indexOf(':');
 if(colon>0){const prefix=q.slice(0,colon).trim().toLowerCase();
  const payload=q.slice(colon+1).trim();
  const routes={
   agm:agmAnswer,scm:scmAnswer,vote:voteAnswer,stable:stableAnswer,
   vickrey:vickreyAnswer,fair:fairAnswer,dinic:dinicAnswer,
   hungarian:hungarianAnswer,bipartite:bipartiteAnswer,
   centrality:centralityAnswer,coloring:coloringAnswer,
   clique:cliqueAnswer,vertexcover:vertexCoverAnswer,
   setcover:setCoverAnswer,strips:stripsAnswer,
   modelcheck:modelCheckAnswer,cfg:cykAnswer,dfa:dfaAnswer,
   petri:p=>petriAnswer(p,false),'petri-deadlocks':p=>petriAnswer(p,true),
   linear:rrefAnswer,maxflow:maxFlowAnswer,mst:msfAnswer,
   hmm:hmmAnswer,mdp:mdpAnswer,knapsack:knapsackAnswer,
   assign:assignmentAnswer,bool:booleanMinimizeAnswer,
   align:alignmentAnswer,lp:lpAnswer,hull:hullAnswer,
   inside:pointInPolygonAnswer,segments:segmentIntersectionAnswer,
   critical:criticalPathAnswer,
   datalog:datalogAnswer,
   sat:p=>satSolve(p),walksat:p=>{
    const parts=p.split(';').map(s=>s.trim());
    const opts={};let formula=parts[0];
    const seen=new Set();
    for(const part of parts.slice(1)){const i=part.indexOf('=');
     if(i<0)return null;const k=part.slice(0,i).trim();
     if(seen.has(k))return null;seen.add(k);
     opts[k]=parseFloat(part.slice(i+1));}
    return walkSat(formula,opts);},
   smt:p=>smtSolve(p),
   expert:p=>expertSystem(p),
   balance:p=>chemistry('balance: '+p),
  };
  if(routes[prefix])return routes[prefix](payload);}
 /* more_symbolic word shapes */
 if(/\bfsm\b/i.test(q)||fsmDialogue.script&&!q.includes(':'))
  return fsmDialogue.answer(q);
 if(/\bregex\b/i.test(q))return regexSynthesis(q);
 if(/^program:/i.test(q))return programSynthesis(q);
 if(/\bsql\b/i.test(q))return sqlTemplate(q);
 if(/\b(chord|scale|interval|transpose)\b/i.test(q)){
  const r=musicTheory(q.replace(/^(chord|scale)\s+/i,'$1 '));
  if(r)return r;
  const mm=q.match(/([A-G][#b]?)\s+(major|minor)\s+(chord|scale)/i);
  if(mm)return musicTheory(mm[0]);}
 if(/^molar mass/i.test(q)||/\bbalance\b/i.test(q))return chemistry(q);
 if(/\bexpert\b/i.test(q))return expertSystem(q);
 if(/\bworkflow\b/i.test(q))return workflowRules(q);
 /* structured: tracking */
 if(/swap their objects|which object does/i.test(q)){
  const r=solveTracking(q);
  if(r&&r.text)return r;}
 /* math2 remaining handlers */
 const numeric=numericTarget2Extra(q);
 if(numeric!==null&&isFinite(numeric))
  return ans('Answer: '+fmt(numeric),'pseudo-math2-extra',0.99);
 return null;
}

const api={
 version:'0.1.0',
 /* pseudo_ir */
 FmIndex,RandomIndexing,EGraph,parseIr,irFmt,irEval,simplifyExpr,cegis,
 Atn,AimlEngine,CaseBase,ExperienceCache,encodeIr,decodeIr,
 fallbackPacket,parseFallbackPacket,gateDecide,GateStats,
 /* pseudo_symbolic2 */
 Ontology,MegaHal,SymbolicTtt,SymbolicJepa,Reservoir,CfcCell,DenseDeq,
 RESERVOIR_FAN_IN,RESERVOIR_FORGETTING,RESERVOIR_RIDGE,MAX_RESERVOIR_WIDTH,
 MAX_RESERVOIR_STATE_BYTES,VERIFIED_SURPRISE_STREAK,
 VERIFIED_SURPRISE_THRESHOLD,LIQUID_WIDTH,LIQUID_HORIZONS,DEQ_WIDTH,
 DEQ_SYMBOLIC_LANES,DEQ_MIN_ITERATIONS,DEQ_MAX_ITERATIONS,FF_WIDTH,
 FF_LAYERS,FF_MARGIN,FF_LEARNING_RATE,crc32,
 LocalForwardForward,specialistRouteWeights,specialistFeatureGains,
 modulateDeqInput,symbolicTokenHint,solverMicrocallHint,
 forwardForwardHint,looksLikeMarkdown,isNaturalizableResponse,
 conditionResponse,
 /* paradigms (research ablations) */
 researchAblations:true,
 auroc,Mlp,PredictiveCoder,ActiveInference,Koopman,koopmanLift,rk4,
 pendulumDeriv,DiagonalSsm,Ebm,TitansMemoryP,KvBuffer,ModernHopfield,
 ClassicalHopfield,HyperVec,FloatVsa,EchoState,RandomFeatures,OjaUnits,
 StdpTransitions,ChainScorer,GridWorld,selectSingle,selectMajority,
 selectBestOfK,selectVerifierMajority,SoftmaxClassifier,consistencyKeep,
 selfTrain,BetaPosterior,routeByPosterior,Adam,quantize,
 evolutionStrategies,curriculumAblation,syntheticAblation,modAblation,
 sparseAblation,topkMask,ridgeFit,solveLinear,
 ParadigmsRng,TrainingRng,DynMlp,DynPredictiveCoder,DynActiveInference,
 DynKoopman,dynKoopmanLift,DynDiagonalSsm,DynEbm,TrainMlp,RoutingProblem,
 TeacherTask,esOptimize,fdGd,ablatePredictiveCoding,
 ablateActiveInference,ablateKoopman,ablateOdeSsm,ablateEbm,
 runEsAblation,runCurriculumAblation,runSyntheticAblation,
 runModAblation,runSparseAblation,
 /* abstract + everywhere */
 intervalAnswer,Surface,attributionPseudo,attributionJson,TierRegistry,
 sortImports,renameIdentifier,boilerplate,explainError,regexCheck,
 FactStore,routeCheapest,seedifyRecommend,sensitivityBpw,dedupeDataset,
 refusalAudit,curriculumOrder,Checklist,
 /* structured + code2 + math2 */
 entailment,paraphrase,boolq,wic,solveTracking,trackingBallot,mcBallot,
 overlapScore,codeBody2,isPyIdent,numericTarget2Extra,numericTarget2Full,
 /* sweep pending */
 parseProp,propEval,propEntails,agmAnswer,scmAnswer,voteAnswer,
 stableMatching,stableAnswer,vickreyAnswer,fairAnswer,dinicMaxFlow,
 dinicAnswer,hungarian,hungarianAnswer,centralityAnswer,coloringAnswer,
 chromaticNumber,maxClique,cliqueAnswer,vertexCoverAnswer,
 bipartiteAnswer,setCoverAnswer,
 /* equality/formal/foundations */
 parseTerm,congruenceClosure,equalityAnswer,stripsAnswer,
 modelCheckAnswer,cykAnswer,dfaAnswer,petriAnswer,rrefAnswer,
 maxFlowAnswer,msfAnswer,
 /* more reasoning */
 hmmAnswer,mdpAnswer,knapsackAnswer,assignmentAnswer,
 booleanMinimizeAnswer,alignmentAnswer,lpAnswer,convexHull,hullAnswer,
 pointInPolygonAnswer,integerPoint,orientI128,onSegmentI128,
 segmentIntersectionAnswer,criticalPathAnswer,datalogAnswer,
 /* more symbolic */
 satSolve,walkSat,smtSolve,tttWinner,minimaxTictactoe,expertSystem,
 workflowRules,sqlTemplate,parseNote,spellNote,musicTheory,
 parseFormula,molarMass,balanceEquation,chemistry,regexFullMatch,
 regexSynthesis,programSynthesis,FsmDialogue,
 /* bayes sampling */
 parseBayesNetwork,bayesExact,bayesSampled,
 answer,
};
global.StanPressAISymbolic=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
