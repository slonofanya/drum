import raw from '../content/content.json';

export type Block =
  | { type: 'p'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'code'; lines: string[] }
  | { type: 'done'; text: string };

export interface Section {
  id: string;
  title: string;
  blocks: Block[];
}

export interface Book {
  title: string;
  byline: string;
  sections: Section[];
}

export const book = raw as Book;

export function section(id: string): Section {
  const s = book.sections.find((x) => x.id === id);
  if (!s) throw new Error(`Немає розділу ${id}`);
  return s;
}
