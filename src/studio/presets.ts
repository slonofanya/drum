import type { CustomTrack } from './code/custom';

export const TRACKS = ['ride', 'hat', 'snare', 'ghost', 'kick'] as const;
export type TrackId = (typeof TRACKS)[number];
export type Tracks = Record<TrackId, number[]>;
export type Level = 'beginner' | 'intermediate' | 'advanced';

export interface Preset {
  id: string;
  name: string;
  category: string;
  level: Level | null;
  style: string;
  bpm: number;
  tags: string[];
  sticking?: string;
  hint?: string;
  tracks: Tracks;
  /** Кастомні Strudel-треки (опційно). */
  custom?: CustomTrack[];
  /** Метадані імпорту з треку (лише числа; аудіо й ім'я файлу не зберігаються). */
  import?: ImportMeta;
}

export interface ImportMeta {
  /** `demucs` зарезервовано, поки не використовується; `ai` — відкладено. */
  method: 'dsp' | 'ai' | 'demucs';
  bpm: number;
  /** 0..1 */
  confidence: number;
  /** Запропонований swing, 0..100 (не застосовується автоматично). */
  swing: number;
  bars: number;
  bar: number;
  skipped: number;
}

export const LEVEL_LABEL: Record<Level, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const TRACK_LABEL: Record<TrackId, string> = {
  ride: 'Ride / Open Hat', hat: 'Closed Hi-Hat', snare: 'Snare (Main)', ghost: 'Snare (Ghost)', kick: 'Kick',
};
export const STEP_LABELS = ['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'];
export const USER_CATEGORY = 'Мої пресети';
export const IMPORT_CATEGORY = 'Імпорт';

const row = (s: string): number[] => Array.from({ length: 16 }, (_, i) => (s[i] === 'x' ? 1 : 0));
type Rows = [string, string, string, string, string];
const tr = (r: Rows): Tracks => ({ ride: row(r[0]), hat: row(r[1]), snare: row(r[2]), ghost: row(r[3]), kick: row(r[4]) });
const E8 = 'x.x.x.x.x.x.x.x.';
const E16 = 'xxxxxxxxxxxxxxxx';
const NONE = '................';
const BS = '....x.......x...';

function P(id: string, name: string, category: string, style: string, bpm: number, tags: string, r: Rows, extra: Partial<Preset> = {}): Preset {
  return { id, name, category, level: null, style, bpm, tags: tags.split(',').map((t) => t.trim()).filter(Boolean), tracks: tr(r), ...extra };
}

/** Прокладає sticking (R → snare, L → hat) по 16 кроках циклічно. */
function stick(seq: string): Rows {
  const s = seq.replace(/\s/g, '');
  let sn = '', hh = '';
  for (let i = 0; i < 16; i++) { const c = s[i % s.length]; sn += c === 'R' ? 'x' : '.'; hh += c === 'L' ? 'x' : '.'; }
  return [NONE, hh, sn, NONE, 'x.......x.......'];
}

const C2 = 'Classic 2-Step (Standard DnB)';
const CA = 'Amen Break Variations';
const CF = 'Classic Funk Breaks';
const CL = 'Liquid & Atmospheric DnB';
const CN = 'Neurofunk & Techstep';
const CJ = 'Jungle & Oldschool 90s';
export const CR = 'Rudiments & Warm-Ups';

export const BUILTIN: Preset[] = [
  P('2s-ghost', '2-Step + Ghost Notes (Standard)', C2, 'DnB', 174, '2-step,ghost,standard,dnb', [NONE, E8, BS, '......x.......x.', 'x.........x.....']),
  P('2s-pure', 'Pure 2-Step', C2, 'DnB', 174, '2-step,minimal,dnb', [NONE, E8, BS, NONE, 'x.........x.....']),
  P('2s-double', 'Double Kick', C2, 'DnB', 174, 'kick,double,dnb', [NONE, E8, BS, NONE, 'x.x.......x.....']),
  P('2s-16th', '16th Hi-Hats', C2, 'DnB', 174, 'hats,16th,dnb', [NONE, E16, BS, NONE, 'x.........x.....']),
  P('2s-late', 'Late Kick (3a)', C2, 'DnB', 174, 'kick,syncopation,3a', [NONE, E8, BS, NONE, 'x..........x....']),
  P('2s-rolling', 'Rolling 2-Step', C2, 'DnB', 174, 'rolling,16th,ghost', [NONE, E16, BS, '.......x.......x', 'x.....x...x.....']),

  P('am-classic', 'Classic Amen', CA, 'Breakbeat', 136, 'amen,break,classic', ['x.x.x.x.x.x.x.x.', NONE, BS, '.......x.x.....x', 'x.x.......xx....']),
  P('am-jungle', 'Jungle Chop', CA, 'Jungle', 160, 'amen,chop,jungle', ['x.x.x.x.x.x.x.x.', NONE, '....x..x....x...', '.......x.x.....x', 'x.....x...x.x...']),
  P('am-fill', 'Snare Roll Fill', CA, 'Fill', 160, 'amen,fill,roll,snare', [NONE, E8, '....x.......xxxx', '..x...x.x.x.....', 'x.x.......x.....']),
  P('am-half', 'Half-Time Feel', CA, 'Half-time', 87, 'amen,half-time', ['x.x.x.x.x.x.x.x.', NONE, '........x.......', '..x....x..x....x', 'x.......x.x.....']),
  P('am-triple', 'Heavy Triple Kick', CA, 'Breakbeat', 160, 'amen,kick,triple,heavy', ['x.x.x.x.x.x.x.x.', NONE, BS, '.......x.x.....x', 'x.x.x.....x.x...']),

  P('fk-think', 'Think Break', CF, 'Funk', 100, 'funk,think,break', [NONE, E8, BS, '.x.....x.x....x.', 'x.x.......x.x...']),
  P('fk-apache', 'Apache Break', CF, 'Funk', 112, 'funk,apache,break', [NONE, E8, '....x..x....x...', '..x.....x.....x.', 'x.x.....x.x.....']),
  P('fk-hotpants', 'Hot Pants', CF, 'Funk', 108, 'funk,hot pants,james brown', [NONE, E16, BS, '..x....x.x.....x', 'x.....x...x.....']),
  P('fk-drummer', 'Funky Drummer', CF, 'Funk', 100, 'funk,funky drummer,16th,ghost', [NONE, E16, BS, '.x.x...x.x.x.x..', 'x.....x...x.....']),
  P('fk-tighten', 'Tighten Up', CF, 'Funk', 96, 'funk,tighten up,soul', [NONE, E8, BS, '.......x......x.', 'x.x.......x.x...']),

  P('lq-roller', 'Liquid Roller', CL, 'Liquid', 174, 'liquid,roller,rolling', [NONE, E16, BS, '.......x.......x', 'x.........x.....']),
  P('lq-shuffle', 'Shuffle Hat', CL, 'Liquid', 172, 'liquid,shuffle,swing', [NONE, 'x.xxx.xxx.xxx.xx', BS, '......x.......x.', 'x.........x.....']),
  P('lq-ride', 'Jazzy Ride', CL, 'Liquid', 170, 'liquid,jazz,ride', ['x.x.xxx.x.x.xxx.', NONE, BS, '..x....x..x....x', 'x.........x.....']),
  P('lq-deep', 'Deep Minimal', CL, 'Atmospheric', 172, 'deep,minimal,atmospheric', [NONE, 'x...x...x...x...', BS, NONE, 'x.........x.....']),

  P('nf-stomp', 'Neuro Stomp', CN, 'Neurofunk', 174, 'neuro,stomp,heavy', [NONE, E8, BS, NONE, 'x.x.....x.x.x...']),
  P('nf-gallop', 'Techstep Gallop', CN, 'Techstep', 174, 'techstep,gallop,kick', [NONE, E8, BS, '.......x.......x', 'x..x..x...x.x...']),
  P('nf-machine', 'Machine Gun Snare Roll', CN, 'Neurofunk', 174, 'neuro,snare,roll,fill', [NONE, E8, '....x.......x.x.', '.....x.x.....xxx', 'x.........x.....']),
  P('nf-displaced', 'Displaced Snare', CN, 'Techstep', 174, 'techstep,displaced,snare', [NONE, E8, '....x.........x.', '......x.......x.', 'x.......x.x.....']),

  P('jg-ragga', 'Ragga Jungle 94', CJ, 'Jungle', 160, 'ragga,jungle,94,oldschool', ['x.x.x.x.x.x.x.x.', NONE, '....x..x....x...', '..x.....x.x....x', 'x.....x..x......']),
  P('jg-dub', 'Dubwise Stepper', CJ, 'Jungle', 150, 'dub,stepper,oldschool', [NONE, 'x...x...x...x...', BS, '..............x.', 'x.......x.x.....']),
  P('jg-rush', 'Chopped Jungle Rush', CJ, 'Jungle', 165, 'jungle,chop,rush', ['x.x.x.x.x.x.x.x.', NONE, '....x.x.....x.x.', '.x.....x.x.....x', 'x.x...x...x.x...']),

  P('ru-found', 'Foundation Kick & Snare (110 BPM)', CR, 'Rock', 110, 'foundation,timing,quarter,eighth,kick,snare', [NONE, E8, BS, NONE, 'x.......x.......'],
    { level: 'beginner', hint: 'Стабільність чвертей і восьмих: 80–120 BPM.' }),
  P('ru-single', 'Single Stroke Roll (R L R L)', CR, 'Rudiment', 100, 'single stroke,R L R L,hands,16th,RLRL', [NONE, NONE, E8, '.x.x.x.x.x.x.x.x', NONE],
    { level: 'beginner', sticking: 'R L R L', hint: 'Рівне чергування рук шістнадцятими: 80–120 BPM. Права звучить гучніше, ліва тихіше.' }),
  P('ru-ghostdyn', 'Ghost Note Dynamics (2a & 3e)', CR, 'Rudiment', 90, 'ghost,dynamics,accent,2a,3e,tap', [NONE, E8, BS, '.......x.x......', 'x.......x.......'],
    { level: 'beginner', sticking: 'R L R L', hint: 'Контроль акценту й тихого удару (2a і 3e): 70–100 BPM.' }),
  P('ru-double', 'Double Stroke Roll (R R L L)', CR, 'Rudiment', 80, 'double stroke,R R L L,RRLL,bounce,rebound', [NONE, NONE, 'x...x...x...x...', '.xxx.xxx.xxx.xxx', NONE],
    { level: 'intermediate', sticking: 'R R L L', hint: 'Відскок і контроль: 60–100 BPM. Акцент на початку кожної четвірки.' }),
  P('ru-para', 'Single Paradiddle (R L R R L R L L)', CR, 'Rudiment', 90, 'paradiddle,RLRR LRLL,single paradiddle,hands', stick('RLRRLRLL'),
    { level: 'intermediate', sticking: 'R L R R L R L L', hint: 'R → малий, L → хет. Перенесіть на кіт у русі: 70–110 BPM.' }),
  P('ru-dpara', 'Double Paradiddle (R L R L R R)', CR, 'Rudiment', 80, 'double paradiddle,RLRLRR LRLRLL,triplet,syncopation', stick('RLRLRRLRLRLL'),
    { level: 'intermediate', sticking: 'R L R L R R  L R L R L L', hint: 'Група з шести нот; тривалий цикл 12 кроків. Підготовка до тріольного відчуття: 60–90 BPM.' }),
  P('ru-pdd', 'Paradiddle-Diddle (R L R R L L)', CR, 'Rudiment', 80, 'paradiddle-diddle,RLRRLL,polyrhythm,6-note', stick('RLRRLL'),
    { level: 'advanced', sticking: 'R L R R L L', hint: 'Група з шести нот поверх 4/4: 60–120 BPM.' }),
  P('ru-flam', 'Flam Accent & Drag Simulation', CR, 'Rudiment', 90, 'flam,drag,grace notes,lR,rL,llR', [NONE, E8, BS, '..x.....x.x.x...', 'x.......x.......'],
    { level: 'advanced', sticking: 'lR rL llR', hint: 'Тихі форшлаги перед основним ударом малого: 70–110 BPM.' }),
  P('ru-linear', 'Linear DnB Independence', CR, 'DnB', 150, 'linear,independence,limbs,dnb', [NONE, '..x...x.x.....x.', BS, '.......x.......x', 'x.........x.....'],
    { level: 'advanced', hint: 'Жодні дві кінцівки не б\'ють на одному кроці: 90–174 BPM.' }),
];

export const BPM_MIN = 60;
export const BPM_MAX = 190;
export const clampBpm = (n: number): number => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));

export const emptyTracks = (): Tracks => tr([NONE, NONE, NONE, NONE, NONE]);
export const cloneTracks = (t: Tracks): Tracks => ({
  ride: [...t.ride], hat: [...t.hat], snare: [...t.snare], ghost: [...t.ghost], kick: [...t.kick],
});

/** Нормалізація для пошуку: регістр і діакритика ігноруються. */
export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Збіг запиту з пресетом: назва, категорія, стиль, теги, sticking; число порівнюється з BPM (±5). */
export function matches(p: Preset, query: string): boolean {
  const q = fold(query).trim();
  if (!q) return true;
  const hay = fold([p.name, p.category, p.style, p.level ?? '', p.sticking ?? '', ...p.tags].join(' '));
  const compact = hay.replace(/\s+/g, '');
  return q.split(/\s+/).every((w) => {
    if (/^\d{2,3}$/.test(w)) return Math.abs(p.bpm - Number(w)) <= 5 || hay.includes(w);
    return hay.includes(w) || compact.includes(w);
  });
}

export interface TreeNode { key: string; label: string; presets: Preset[]; children: TreeNode[] }

/** Дерево: категорії → (для рудиментів підгрупи за рівнем) → пресети. */
export function buildTree(all: Preset[], query: string): TreeNode[] {
  const out: TreeNode[] = [];
  for (const p of all) {
    if (!matches(p, query)) continue;
    let cat = out.find((n) => n.label === p.category);
    if (!cat) { cat = { key: p.category, label: p.category, presets: [], children: [] }; out.push(cat); }
    if (p.level) {
      const key = `${p.category}/${p.level}`;
      let sub = cat.children.find((n) => n.key === key);
      if (!sub) { sub = { key, label: LEVEL_LABEL[p.level], presets: [], children: [] }; cat.children.push(sub); }
      sub.presets.push(p);
    } else cat.presets.push(p);
  }
  return out;
}
export const countNode = (n: TreeNode): number => n.presets.length + n.children.reduce((a, c) => a + countNode(c), 0);
/** Порядок обходу дерева (без фільтра). */
export function flatOrder(all: Preset[]): Preset[] {
  const walk = (n: TreeNode): Preset[] => [...n.presets, ...n.children.flatMap(walk)];
  return buildTree(all, '').flatMap(walk);
}
