// Перетворює content/book.md (дослівне джерело) на content/content.json.
// Текст не змінюється: лише розбивається на блоки. Запуск: npm run content
import { readFileSync, writeFileSync } from 'node:fs';

const md = readFileSync(new URL('../content/book.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const lines = md.split('\n');

const IDS = {
  'Як займатися': 'howto',
  'Основи': 'basics',
  'Курс: 10 уроків': 'course',
  'Рудименти та ритми': 'rhythms',
  'Мої пісні': 'songs',
  'Мої матеріали': 'materials',
  'Щоденник занять': 'diary',
  'Джерела': 'sources',
};

const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

const doc = { title: '', byline: '', sections: [] };
let sec = null;
let i = 0;
const push = (b) => sec && sec.blocks.push(b);

while (i < lines.length) {
  const l = lines[i];
  if (l.startsWith('# ')) { doc.title = l.slice(2).trim(); i++; continue; }
  if (l.startsWith('## ')) {
    const title = l.slice(3).trim();
    sec = { id: IDS[title], title, blocks: [] };
    doc.sections.push(sec); i++; continue;
  }
  if (l.startsWith('### ')) {
    const title = l.slice(4).trim();
    if (IDS[title]) { sec = { id: IDS[title], title, blocks: [] }; doc.sections.push(sec); }
    else push({ type: 'h3', text: title });
    i++; continue;
  }
  if (l.startsWith('```')) {
    const code = []; i++;
    while (!lines[i].startsWith('```')) code.push(lines[i++]);
    i++; push({ type: 'code', lines: code }); continue;
  }
  if (l.startsWith('|')) {
    const rows = [];
    while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
    push({ type: 'table', head: cells(rows[0]), rows: rows.slice(2).map(cells) }); continue;
  }
  if (l.startsWith('- ')) {
    const items = [];
    while (i < lines.length && lines[i].startsWith('- ')) items.push(lines[i++].slice(2));
    push({ type: 'ul', items }); continue;
  }
  if (l.startsWith('* [ ] ')) { push({ type: 'done', text: l.slice(6) }); i++; continue; }
  if (l.trim() === '') { i++; continue; }
  if (!sec) { doc.byline = l.trim(); i++; continue; }
  push({ type: 'p', text: l }); i++;
}

writeFileSync(new URL('../content/content.json', import.meta.url), JSON.stringify(doc, null, 2) + '\n');
