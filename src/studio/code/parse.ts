import { clampBpm, emptyTracks, type TrackId, type Tracks } from '../presets';
import { clampGain, MAX_CUSTOM, nextId, SOUND_RE, type CustomTrack } from './custom';

export interface ParseError { line: number; col: number; msg: string }
export type ParseResult =
  | { ok: true; tracks: Tracks; custom: CustomTrack[]; bpm?: number; hints: string[] }
  | { ok: false; errors: ParseError[] };

export const MAX_CODE = 20 * 1024;

class Fail extends Error {
  constructor(public line: number, public col: number, msg: string) { super(msg); }
}

// ---------- Токени ----------
type Tok = { k: 'id' | 'num' | 'str' | 'p'; v: string; line: number; col: number; end: number };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, line = 1, ls = 0;
  const at = (): [number, number] => [line, i - ls + 1];
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { i++; line++; ls = i; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const [l, co] = at();
      const e = src.indexOf('*/', i + 2);
      if (e < 0) throw new Fail(l, co, 'Незакритий коментар /* */');
      for (let j = i; j < e; j++) if (src[j] === '\n') { line++; ls = j + 1; }
      i = e + 2;
      continue;
    }
    const [l, co] = at();
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) { if (src[j] === '\n' && c !== '`') break; if (src[j] === '\n') { line++; ls = j + 1; } j++; }
      if (src[j] !== c) throw new Fail(l, co, 'Нескінчений рядок: немає закритої лапки');
      out.push({ k: 'str', v: src.slice(i + 1, j), line: l, col: co, end: j });
      i = j + 1;
      continue;
    }
    const prev = out[out.length - 1];
    const afterValue = !!prev && (prev.k !== 'p' || prev.v === ')');
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? '') && !afterValue)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i))!;
      out.push({ k: 'num', v: m[0], line: l, col: co, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
      out.push({ k: 'id', v: src.slice(i, j), line: l, col: co, end: j });
      i = j;
      continue;
    }
    if ('(),.;:+-*/'.includes(c)) { out.push({ k: 'p', v: c, line: l, col: co, end: i + 1 }); i++; continue; }
    throw new Fail(l, co, `Неочікуваний символ «${c}»`);
  }
  return out;
}

// ---------- Міні-нотація ----------
interface Hap { s: string; n?: number; b: number; e: number }
type Node =
  | { t: 'atom'; s: string; n?: number }
  | { t: 'rest' }
  | { t: 'seq'; steps: { node: Node; w: number }[] }
  | { t: 'alt'; nodes: Node[] }
  | { t: 'fast'; node: Node; k: number }
  | { t: 'euclid'; node: Node; k: number; n: number; r: number };

type MiniFail = (off: number, msg: string) => never;

function bjorklund(k: number, n: number): boolean[] {
  if (n <= 0) return [];
  k = Math.max(0, Math.min(k, n));
  let a: number[][] = Array.from({ length: k }, () => [1]);
  let b: number[][] = Array.from({ length: n - k }, () => [0]);
  while (b.length > 1 && a.length > 0) {
    const m = Math.min(a.length, b.length);
    const na = Array.from({ length: m }, (_, i) => [...a[i], ...b[i]]);
    const rest = a.length > b.length ? a.slice(m) : b.slice(m);
    a = na;
    b = rest;
  }
  return [...a, ...b].flat().map((x) => x === 1);
}

class Mini {
  i = 0;
  hasAlt = false;
  constructor(private s: string, private fail: MiniFail) {}
  private ws(): void { while (/\s/.test(this.s[this.i] ?? '')) this.i++; }
  private num(): number {
    const m = /^\d+/.exec(this.s.slice(this.i));
    if (!m) this.fail(this.i, 'Очікується ціле число');
    this.i += m![0].length;
    return Number(m![0]);
  }
  /** Верхній рівень: послідовність до кінця рядка. */
  parseRoot(): { node: Node; count: number } {
    const node = this.seq('');
    if (this.i < this.s.length) this.fail(this.i, `Неочікуваний символ «${this.s[this.i]}»`);
    return { node, count: node.t === 'seq' ? node.steps.reduce((a, x) => a + x.w, 0) : 1 };
  }
  private seq(close: string): Node & { t: 'seq' } {
    const steps: { node: Node; w: number }[] = [];
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === undefined || c === close) break;
      if (c === ']' || c === '>') this.fail(this.i, `Зайва дужка «${c}»`);
      if (c === ',' || c === '|') this.fail(this.i, `«${c}» (паралельні шари) не підтримується: використайте stack()`);
      if (c === '_') { // продовження попередньої події
        this.i++;
        if (!steps.length) this.fail(this.i - 1, '«_» без попередньої події');
        steps[steps.length - 1].w++;
        continue;
      }
      const t = this.term();
      for (let r = 0; r < t.rep; r++) steps.push({ node: t.node, w: t.w });
    }
    return { t: 'seq', steps };
  }
  private term(): { node: Node; w: number; rep: number } {
    let node = this.base();
    let w = 1, rep = 1;
    for (;;) {
      const c = this.s[this.i];
      if (c === '*') {
        this.i++;
        if (this.s[this.i] === '<' || this.s[this.i] === '[') this.fail(this.i, '«*» підтримує лише ціле число');
        node = { t: 'fast', node, k: this.num() };
      } else if (c === '!') {
        this.i++;
        rep = /\d/.test(this.s[this.i] ?? '') ? this.num() : rep + 1;
        if (rep > 64) this.fail(this.i, '«!» занадто велике');
      } else if (c === '@') { this.i++; w = this.num(); if (w < 1 || w > 64) this.fail(this.i, '«@» має бути 1…64'); }
      else if (c === '(') {
        this.i++;
        const args: number[] = [];
        for (;;) {
          this.ws();
          args.push(this.num());
          this.ws();
          if (this.s[this.i] === ',') { this.i++; continue; }
          if (this.s[this.i] === ')') { this.i++; break; }
          this.fail(this.i, 'Евклід: очікується «,» або «)»');
        }
        if (args.length < 2 || args.length > 3) this.fail(this.i, 'Евклід: потрібно (k,n) або (k,n,зсув)');
        if (args[1] < 1 || args[1] > 64) this.fail(this.i, 'Евклід: n має бути 1…64');
        node = { t: 'euclid', node, k: args[0], n: args[1], r: args[2] ?? 0 };
      } else if (c === '/' ) this.fail(this.i, 'Оператор «/» не підтримується (використайте .slow())');
      else if (c === '?') this.fail(this.i, 'Випадковість «?» не підтримується');
      else break;
    }
    return { node, w, rep };
  }
  private base(): Node {
    const c = this.s[this.i];
    if (c === '~' || c === '-') { this.i++; return { t: 'rest' }; }
    if (c === '[') {
      this.i++;
      const n = this.seq(']');
      if (this.s[this.i] !== ']') this.fail(this.i, 'Немає закритої «]»');
      this.i++;
      return n;
    }
    if (c === '<') {
      this.i++;
      this.hasAlt = true;
      const inner = this.seq('>');
      if (this.s[this.i] !== '>') this.fail(this.i, 'Немає закритої «>»');
      this.i++;
      return { t: 'alt', nodes: inner.steps.map((x) => x.node) };
    }
    const m = /^[A-Za-z0-9_#]+(?::\d+)?/.exec(this.s.slice(this.i));
    if (!m) this.fail(this.i, `Неочікуваний символ «${c ?? 'кінець рядка'}»`);
    const word = m![0];
    const start = this.i;
    this.i += word.length;
    const [name, v] = word.split(':');
    if (!SOUND_RE.test(name)) this.fail(start, `Недопустима назва звуку «${name}» (a-z, 0-9, _; з літери)`);
    return { t: 'atom', s: name, ...(v ? { n: Number(v) } : {}) };
  }
}

type Query = (c: number, seen: Set<string>) => Hap[];

function queryNode(node: Node, c: number, seen: Set<string>): Hap[] {
  switch (node.t) {
    case 'atom': seen.add(node.n ? `${node.s}:${node.n}` : node.s); return [{ s: node.s, n: node.n, b: 0, e: 1 }];
    case 'rest': return [];
    case 'seq': {
      const total = node.steps.reduce((a, x) => a + x.w, 0);
      const out: Hap[] = [];
      let acc = 0;
      for (const st of node.steps) {
        const b0 = acc / total, e0 = (acc + st.w) / total;
        acc += st.w;
        for (const h of queryNode(st.node, c, seen)) out.push({ ...h, b: b0 + h.b * (e0 - b0), e: b0 + h.e * (e0 - b0) });
      }
      return out;
    }
    case 'alt': {
      if (!node.nodes.length) return [];
      const n = node.nodes.length;
      return queryNode(node.nodes[((c % n) + n) % n], Math.floor(c / n), seen);
    }
    case 'fast': {
      if (node.k === 0) { queryNode(node.node, c, seen); return []; } // звук згадано, подій немає
      const out: Hap[] = [];
      for (let j = 0; j < node.k; j++) for (const h of queryNode(node.node, c * node.k + j, seen)) out.push({ ...h, b: (j + h.b) / node.k, e: (j + h.e) / node.k });
      return out;
    }
    case 'euclid': {
      const pat = bjorklund(node.k, node.n);
      const rot = ((node.r % node.n) + node.n) % node.n;
      const steps = pat.map((_, i) => pat[(i + rot) % node.n]).map((on) => ({ node: on ? node.node : ({ t: 'rest' } as Node), w: 1 }));
      return queryNode({ t: 'seq', steps }, c, seen);
    }
  }
}

// ---------- Обчислення виразів ----------
interface Layer { q: Query; seen: Set<string>; gain: number; line: number; col: number; multi: boolean }
type Val = { k: 'num'; v: number } | { k: 'str'; v: string; tok: Tok } | { k: 'pat'; layers: Layer[] };

const TOP = ['setcps', 'setcpm', 'cpm', 'stack', 's', 'sound'];

class Evaluator {
  p = 0;
  layers: Layer[] = [];
  bpm: number | undefined;
  hints: string[] = [];
  constructor(private toks: Tok[]) {}

  private peek(): Tok | undefined { return this.toks[this.p]; }
  private isP(v: string): boolean { const t = this.peek(); return !!t && t.k === 'p' && t.v === v; }
  private last(): Tok { return this.toks[Math.min(this.p, this.toks.length - 1)] ?? { line: 1, col: 1 } as Tok; }
  private expectP(v: string): Tok {
    const t = this.peek();
    if (!t || t.k !== 'p' || t.v !== v) { const l = t ?? this.toks[this.toks.length - 1]; throw new Fail(l?.line ?? 1, l?.col ?? 1, `Очікується «${v}»${t ? `, знайдено «${t.v}»` : ' (код обірвано)'}`); }
    this.p++;
    return t;
  }
  private hint(m: string): void { if (!this.hints.includes(m)) this.hints.push(m); }

  run(): void {
    while (this.p < this.toks.length) {
      if (this.isP(';')) { this.p++; continue; }
      const t = this.peek()!;
      // мітка `$:` / `name:` перед виразом
      const nx = this.toks[this.p + 1];
      if (t.k === 'id' && nx && nx.k === 'p' && nx.v === ':') { this.p += 2; continue; }
      if (t.k !== 'id') throw new Fail(t.line, t.col, `Очікується функція (stack, s, setcps), знайдено «${t.v}»`);
      if (!TOP.includes(t.v)) throw new Fail(t.line, t.col, `Невідома функція «${t.v}». Підтримуються: stack, s, sound, setcps, cpm`);
      const v = this.expr();
      if (v.k === 'pat') this.layers.push(...v.layers);
      else if (v.k === 'str') throw new Fail(v.tok.line, v.tok.col, 'Рядок без s("…") нічого не робить');
    }
  }

  private expr(): Val {
    let l = this.mul();
    while (this.isP('+') || this.isP('-')) {
      const op = this.toks[this.p++];
      const r = this.mul();
      l = this.arith(l, r, op);
    }
    return l;
  }
  private mul(): Val {
    let l = this.post();
    while (this.isP('*') || this.isP('/')) {
      const op = this.toks[this.p++];
      const r = this.post();
      l = this.arith(l, r, op);
    }
    return l;
  }
  private arith(l: Val, r: Val, op: Tok): Val {
    if (l.k !== 'num' || r.k !== 'num') throw new Fail(op.line, op.col, `Оператор «${op.v}» працює лише з числами`);
    const v = op.v === '+' ? l.v + r.v : op.v === '-' ? l.v - r.v : op.v === '*' ? l.v * r.v : l.v / r.v;
    if (!Number.isFinite(v)) throw new Fail(op.line, op.col, 'Некоректне число');
    return { k: 'num', v };
  }
  private post(): Val {
    let v = this.prim();
    while (this.isP('.')) {
      this.p++;
      const name = this.peek();
      if (!name || name.k !== 'id') throw new Fail((name ?? this.last()).line, (name ?? this.last()).col, 'Після «.» очікується назва методу');
      this.p++;
      v = this.method(v, name);
    }
    return v;
  }
  private prim(): Val {
    const t = this.peek();
    if (!t) { const l = this.toks[this.toks.length - 1]; throw new Fail(l?.line ?? 1, l?.col ?? 1, 'Код обірвано: очікується вираз'); }
    if (t.k === 'num') { this.p++; return { k: 'num', v: Number(t.v) }; }
    if (t.k === 'str') { this.p++; return { k: 'str', v: t.v, tok: t }; }
    if (t.k === 'p' && t.v === '-') { this.p++; const v = this.prim(); if (v.k !== 'num') throw new Fail(t.line, t.col, 'Мінус лише перед числом'); return { k: 'num', v: -v.v }; }
    if (t.k === 'p' && t.v === '(') { this.p++; const v = this.expr(); this.expectP(')'); return v; }
    if (t.k === 'id') {
      this.p++;
      if (!this.isP('(')) throw new Fail(t.line, t.col, `Невідомий ідентифікатор «${t.v}»`);
      return this.call(t);
    }
    throw new Fail(t.line, t.col, `Неочікуваний «${t.v}»`);
  }
  private args(): Val[] {
    this.expectP('(');
    const out: Val[] = [];
    if (this.isP(')')) { this.p++; return out; }
    for (;;) {
      out.push(this.expr());
      if (this.isP(',')) { this.p++; if (this.isP(')')) { this.p++; return out; } continue; }
      this.expectP(')');
      return out;
    }
  }
  private skipArgs(): void {
    this.expectP('(');
    let d = 1;
    while (d > 0) {
      const t = this.toks[this.p++];
      if (!t) throw new Fail(this.last().line, this.last().col, 'Немає закритої «)»');
      if (t.k === 'p' && t.v === '(') d++;
      else if (t.k === 'p' && t.v === ')') d--;
    }
  }
  private num(a: Val | undefined, t: Tok, what: string): number {
    if (!a || a.k !== 'num') throw new Fail(t.line, t.col, `${what}: очікується число`);
    return a.v;
  }

  private call(t: Tok): Val {
    const a = this.args();
    switch (t.v) {
      case 'setcps': case 'setcpm': case 'cpm': {
        const v = this.num(a[0], t, t.v);
        const bpm = t.v === 'setcps' ? v * 240 : v * 4;
        if (!(bpm > 0)) throw new Fail(t.line, t.col, `${t.v}: значення має бути > 0`);
        this.bpm = clampBpm(Math.round(bpm));
        if (this.bpm !== Math.round(bpm)) this.hint(`BPM обмежено до ${this.bpm} (допустимо 60–190)`);
        return { k: 'num', v: 0 };
      }
      case 'stack': {
        const layers: Layer[] = [];
        for (const x of a) {
          if (x.k !== 'pat') throw new Fail(t.line, t.col, 'stack(): аргументи мають бути патернами s("…")');
          layers.push(...x.layers);
        }
        return { k: 'pat', layers };
      }
      case 's': case 'sound': {
        const x = a[0];
        if (!x || x.k !== 'str') throw new Fail(t.line, t.col, `${t.v}(): очікується рядок у лапках`);
        return { k: 'pat', layers: [this.mini(x.v, x.tok, t)] };
      }
      default:
        throw new Fail(t.line, t.col, `Невідома функція «${t.v}»`);
    }
  }

  private mini(text: string, tok: Tok, fn: Tok): Layer {
    const fail: MiniFail = (off, msg) => {
      // позиція всередині однорядкового рядка
      const before = text.slice(0, off);
      const nl = before.split('\n').length - 1;
      throw new Fail(tok.line + nl, nl ? before.length - before.lastIndexOf('\n') : tok.col + 1 + off, msg);
    };
    const m = new Mini(text, fail);
    const { node, count } = m.parseRoot();
    if (count > 1 && 16 % count !== 0) throw new Fail(tok.line, tok.col, `${count} кроків не ділить 16 (допустимо 1, 2, 4, 8, 16)`);
    if (m.hasAlt) this.hint('<a b>: показано лише перший цикл');
    return { q: (c, seen) => queryNode(node, c, seen), seen: new Set(), gain: 1, line: fn.line, col: fn.col, multi: m.hasAlt };
  }

  private method(v: Val, t: Tok): Val {
    if (v.k !== 'pat') {
      this.skipArgs();
      throw new Fail(t.line, t.col, `Метод .${t.v}() можна викликати лише на патерні`);
    }
    switch (t.v) {
      case 'gain': {
        const a = this.args();
        const g = this.num(a[0], t, 'gain');
        if (g < 0) throw new Fail(t.line, t.col, 'gain: значення не може бути від\'ємним');
        for (const l of v.layers) l.gain = clampGain(g);
        return v;
      }
      case 'fast': case 'slow': {
        const a = this.args();
        const k = this.num(a[0], t, t.v);
        if (!Number.isInteger(k) || k < 1 || k > 64) throw new Fail(t.line, t.col, `${t.v}: потрібне ціле число 1…64`);
        for (const l of v.layers) {
          const q = l.q;
          l.q = t.v === 'fast'
            ? (c, seen) => { const out: Hap[] = []; for (let j = 0; j < k; j++) for (const h of q(c * k + j, seen)) out.push({ ...h, b: (j + h.b) / k, e: (j + h.e) / k }); return out; }
            : (c, seen) => {
              const o = c % k, co = Math.floor(c / k);
              return q(co, seen).filter((h) => h.b >= o / k - 1e-9 && h.b < (o + 1) / k - 1e-9).map((h) => ({ ...h, b: h.b * k - o, e: h.e * k - o }));
            };
          if (t.v === 'slow' && k > 1) this.hint('.slow(): показано лише перший цикл');
        }
        return v;
      }
      default:
        this.skipArgs();
        this.hint(`модифікатор .${t.v}() ігнорується`);
        return v;
    }
  }
}

// ---------- Збірка треків ----------
const OUR: Record<string, TrackId> = { bd: 'kick', sd: 'snare', hh: 'hat', oh: 'ride' };

/** Рівень 1/2/3 з gain для нашої доріжки (див. LEVEL_GAIN у serialize.ts). */
function levelOf(t: TrackId, g: number): number {
  if (t === 'ghost') return g >= 0.4 ? 2 : g <= 0.27 ? 3 : 1;
  if (g >= 1.15) return 2;
  if (t === 'snare') return g < 0.85 ? 3 : 1;
  return g <= 0.5 ? 3 : 1;
}

export function parse(code: string, prev: CustomTrack[] = []): ParseResult {
  if (code.length > MAX_CODE) return { ok: false, errors: [{ line: 1, col: 1, msg: 'Код більший за 20 КБ' }] };
  try {
    const ev = new Evaluator(tokenize(code));
    ev.run();
    const tracks = emptyTracks();
    const lines: { sound: string; variant?: number; gain: number; steps: number[]; line: number }[] = [];
    for (const l of ev.layers) {
      const seen = l.seen;
      const haps = l.q(0, seen);
      const by = new Map<string, { sound: string; variant?: number; steps: number[]; variants: Set<number> }>();
      const get = (sound: string) => { let x = by.get(sound); if (!x) { x = { sound, steps: Array(16).fill(0), variants: new Set() }; by.set(sound, x); } return x; };
      for (const h of haps) {
        const p = h.b * 16;
        const r = Math.round(p);
        if (Math.abs(p - r) > 1e-6) throw new Fail(l.line, l.col, 'Занадто дрібна поділка: події мають потрапляти на сітку 1/16');
        if (r < 0 || r > 15) continue;
        const x = get(h.s);
        x.steps[r] = 1;
        if (h.n) x.variants.add(h.n);
      }
      for (const key of seen) get(key.split(':')[0]);
      for (const x of by.values()) {
        const v = [...x.variants][0];
        if (x.variants.size > 1) ev.hints.push(`${x.sound}: різні варіанти в одному рядку, взято :${v}`);
        lines.push({ sound: x.sound, variant: v, gain: l.gain, steps: x.steps, line: l.line });
      }
    }
    // Зливання: наші доріжки — за рівнем, кастомні — за (звук, gain).
    const custom: CustomTrack[] = [];
    const taken = new Set<string>();
    const occ = new Map<string, number>();
    const used = [...prev.map((c) => c.id)];
    for (const ln of lines) {
      const our = OUR[ln.sound];
      if (our) {
        const t: TrackId = our === 'snare' && ln.gain <= 0.5 ? 'ghost' : our;
        const lvl = levelOf(t, ln.gain);
        ln.steps.forEach((on, i) => { if (on) tracks[t][i] = lvl; });
        continue;
      }
      const same = custom.find((c) => c.sound === ln.sound && c.gain === clampGain(ln.gain));
      if (same) { ln.steps.forEach((on, i) => { if (on) same.steps[i] = 1; }); continue; }
      if (custom.length >= MAX_CUSTOM) throw new Fail(ln.line, 1, `Максимум ${MAX_CUSTOM} кастомних треків (рядок ${ln.line})`);
      const k = (occ.get(ln.sound) ?? 0) + 1;
      occ.set(ln.sound, k);
      const old = prev.filter((c) => c.sound === ln.sound)[k - 1];
      let id = old && !taken.has(old.id) ? old.id : '';
      if (!id) { id = nextId([...used, ...taken]); }
      taken.add(id);
      used.push(id);
      custom.push({ id, sound: ln.sound, ...(ln.variant ? { variant: ln.variant } : {}), gain: clampGain(ln.gain), steps: [...ln.steps] });
    }
    return { ok: true, tracks, custom, bpm: ev.bpm, hints: ev.hints };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, errors: [{ line: e.line, col: e.col, msg: e.message }] };
    return { ok: false, errors: [{ line: 1, col: 1, msg: 'Не вдалося розібрати код' }] };
  }
}
