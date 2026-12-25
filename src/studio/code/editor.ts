/** Обгортка CodeMirror 6 (MIT) для редактора коду Strudel. Вантажиться ліниво. */
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export interface Editor {
  getValue: () => string;
  /** Замінює текст без виклику onChange. */
  setValue: (text: string) => void;
  hasFocus: () => boolean;
  setErrorLine: (line: number | null) => void;
  focus: () => void;
}

const setErr = StateEffect.define<number | null>();
const errField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setErr)) continue;
      deco = Decoration.none;
      if (e.value && e.value >= 1 && e.value <= tr.state.doc.lines) {
        deco = Decoration.set([Decoration.line({ class: 'cm-errline' }).range(tr.state.doc.line(e.value).from)]);
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const theme = EditorView.theme({
  '&': { fontSize: '14px', backgroundColor: 'var(--bg)', color: 'var(--fg)', maxHeight: '100%' },
  '.cm-scroller': { fontFamily: 'ui-monospace, Menlo, Consolas, monospace', lineHeight: '1.5', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--cy)', padding: '6px 0' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--mut)', border: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--cy)' },
  '&.cm-focused': { outline: '2px solid var(--cy)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: '#22d3ee44' },
  '.cm-errline': { backgroundColor: '#ff9aa233' },
}, { dark: true });

const hl = HighlightStyle.define([
  { tag: t.comment, color: '#7d8bab', fontStyle: 'italic' },
  { tag: [t.string, t.special(t.string)], color: '#86efac' },
  { tag: t.number, color: '#fbbf24' },
  { tag: [t.keyword, t.operator], color: '#c4b5fd' },
  { tag: [t.function(t.variableName), t.propertyName], color: '#7dd3fc' },
]);

export function createEditor(parent: HTMLElement, text: string, hooks: { onChange: () => void; onRun: () => void }): Editor {
  let silent = false;
  const ext: Extension[] = [
    lineNumbers(), history(), drawSelection(), bracketMatching(), javascript(), syntaxHighlighting(hl), errField, theme,
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ 'aria-label': 'Код Strudel', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
    keymap.of([{ key: 'Mod-Enter', run: () => { hooks.onRun(); return true; } }, ...defaultKeymap, ...historyKeymap]),
    EditorView.updateListener.of((u) => { if (u.docChanged && !silent) hooks.onChange(); }),
  ];
  const view = new EditorView({ doc: text, extensions: ext, parent });
  return {
    getValue: () => view.state.doc.toString(),
    setValue: (v) => {
      if (v === view.state.doc.toString()) return;
      silent = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v }, effects: setErr.of(null) });
      silent = false;
    },
    hasFocus: () => view.hasFocus,
    setErrorLine: (l) => view.dispatch({ effects: setErr.of(l) }),
    focus: () => view.focus(),
  };
}
