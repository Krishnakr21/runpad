import { indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { go } from '@codemirror/lang-go';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { php } from '@codemirror/lang-php';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { StreamLanguage, indentUnit } from '@codemirror/language';
import { csharp } from '@codemirror/legacy-modes/mode/clike';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import type { Language } from './languages.ts';
import type { Pad } from './pad.ts';

const HIGHLIGHT: Record<Language, () => Extension> = {
  python,
  java,
  javascript,
  typescript: () => javascript({ typescript: true }),
  cpp,
  c: cpp,
  csharp: () => StreamLanguage.define(csharp),
  go,
  rust,
  php,
  ruby: () => StreamLanguage.define(ruby),
};
const INDENT: Partial<Record<Language, string>> = { javascript: '  ', typescript: '  ', ruby: '  ', go: '\t' };

interface Props {
  pad: Pad;
  language: Language;
  onRun: () => void;
  onSave: () => void;
}

export function Editor({ pad, language, onRun, onSave }: Props) {
  const parent = useRef<HTMLDivElement>(null);
  const actions = useRef({ onRun, onSave });
  actions.current = { onRun, onSave };

  useEffect(() => {
    const { code } = pad;
    const undoManager = new Y.UndoManager(code);
    const view = new EditorView({
      parent: parent.current!,
      state: EditorState.create({
        doc: code.toString(),
        extensions: [
          Prec.highest(
            keymap.of([
              { key: 'Mod-Enter', run: () => (actions.current.onRun(), true) },
              { key: 'Mod-s', run: () => (actions.current.onSave(), true) },
              ...yUndoManagerKeymap,
              indentWithTab,
            ]),
          ),
          basicSetup,
          oneDark,
          HIGHLIGHT[language](),
          indentUnit.of(INDENT[language] ?? '    '),
          EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
          yCollab(code, pad.provider.awareness, { undoManager }),
        ],
      }),
    });
    view.focus();
    return () => {
      view.destroy();
      undoManager.destroy();
    };
  }, [pad, language]);

  return <div className="editor" ref={parent} />;
}
