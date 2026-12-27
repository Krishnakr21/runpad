import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import type { Pad } from './pad.ts';
import type { Language } from './runner.ts';

const extensions = { python: python(), javascript: javascript() };
const hints = {
  python: 'print("Hello")\n\n# input() reads from the Input box',
  javascript: 'console.log("Hello");\n\n// readline() reads from the Input box',
};
const settings = (language: Language) => [extensions[language], placeholder(hints[language])];

export function Editor({ pad, language, onRun }: { pad: Pad; language: Language; onRun: () => void }) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const slot = useRef(new Compartment());
  const latestRun = useRef(onRun);
  latestRun.current = onRun;

  useEffect(() => {
    const runKey = { key: 'Mod-Enter', run: () => (latestRun.current(), true) };
    view.current = new EditorView({
      parent: parent.current!,
      state: EditorState.create({
        doc: pad.code.toString(),
        extensions: [
          Prec.highest(keymap.of([runKey, ...yUndoManagerKeymap])),
          basicSetup,
          oneDark,
          slot.current.of(settings(pad.language)),
          EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
          yCollab(pad.code, pad.provider.awareness, { undoManager: pad.undo }),
        ],
      }),
    });
    view.current.focus();
    return () => view.current?.destroy();
  }, [pad]);

  useEffect(() => {
    view.current?.dispatch({ effects: slot.current.reconfigure(settings(language)) });
  }, [language]);

  return <div className="editor" ref={parent} />;
}
