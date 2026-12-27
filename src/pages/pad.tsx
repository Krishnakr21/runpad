import { useEffect, useRef, useState } from 'react';
import { api, padUrl, useMe } from '../api.ts';
import { Editor } from '../editor.tsx';
import { LANGUAGES, isLanguage, languageInfo, type Language } from '../languages.ts';
import { usePad, type Status } from '../pad.ts';
import { prepare, run, type Outcome } from '../runner.ts';
import { copyLink, useToast } from '../ui.tsx';

const STATUS: Record<Status, string> = {
  connecting: 'Connecting… your edits are kept and will sync',
  connected: 'Live',
  full: 'This pad is full. Try again later.',
  'too-large': 'This pad is over the size limit. Copy your work, then reload.',
  deleted: 'This pad was deleted. Copy anything you still need.',
};
const OUTCOME: Record<Outcome, string> = {
  ok: 'Finished',
  error: 'Failed',
  stopped: 'Stopped',
  timeout: 'Stopped: it ran for too long',
  'too-much-output': 'Stopped: too much output',
};
const SHARED_OUTPUT_LIMIT = 20_000;

const guestName = () => `Guest ${100 + Math.floor(Math.random() * 900)}`;

export function PadPage({ id }: { id: string }) {
  const me = useMe();
  const pad = usePad(id);
  const { toast, show } = useToast();
  const [person, setPerson] = useState(() => localStorage.getItem('name') ?? guestName());
  const [input, setInput] = useState('');
  const [output, setOutput] = useState<string | null>(null); // Only while running
  const [yours, setYours] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const language = pad?.language;
  const name = pad?.name;

  useEffect(() => {
    pad?.setName(person.trim() || 'Guest');
    localStorage.setItem('name', person);
  }, [pad, person]);
  useEffect(() => {
    if (language) prepare(language);
  }, [language]);
  useEffect(() => {
    document.title = `${name || 'Untitled'} · RunPad`;
  }, [name]);

  const keep = async () => {
    try {
      const result = await api.keep(id);
      setYours(result.yours);
      show(result.yours ? 'Saved to your files' : 'This pad is in someone else’s files. Your changes are still saved.');
    } catch (error) {
      show((error as Error).message);
    }
  };
  useEffect(() => {
    if (!me?.email) return;
    // Back from logging in after pressing Save.
    if (new URLSearchParams(location.search).has('save')) {
      history.replaceState(null, '', `/p/${id}`);
      void keep();
    } else {
      api.files().then((files) => files.some((file) => file.id === id) && setYours(true), () => {});
    }
  }, [me, id]);

  if (!pad || !language) return null;

  const handleSave = () => {
    // Leaving this page now would lose edits that have not been sent yet.
    if (pad.status !== 'connected') return show('You are not connected. Try again in a moment.');
    if (me?.email) return void keep();
    location.assign(`/login?next=${encodeURIComponent(`/p/${id}?save`)}`);
  };
  const handleRun = async () => {
    if (stop.current) return;
    let text = '';
    setOutput('');
    const running = run(language, pad.code.toString(), input, (chunk) => {
      text += chunk;
      setOutput(text);
    });
    stop.current = running.stop;
    const result = await running.finished;
    stop.current = null;
    pad.lastRun = { text: text.slice(-SHARED_OUTPUT_LIMIT), by: person.trim() || 'Guest', ...result };
    setOutput(null);
  };

  const running = output !== null;
  const last = pad.lastRun;
  const remote = languageInfo(language).runsIn === 'compiler-explorer';
  return (
    <div className="app">
      <header>
        <a className="logo" href="/">RunPad</a>
        <input
          className="file-name"
          aria-label="File name"
          value={pad.name}
          maxLength={80}
          placeholder="Untitled"
          onChange={(event) => (pad.name = event.target.value)}
        />
        <select
          aria-label="Language"
          value={language}
          onChange={({ target }) => isLanguage(target.value) && (pad.language = target.value)}
        >
          {(Object.keys(LANGUAGES) as Language[]).map((key) => (
            <option key={key} value={key}>{LANGUAGES[key].label}</option>
          ))}
        </select>
        <span className={`status ${pad.status}`} role="status">{STATUS[pad.status]}</span>
        <ul className="people" aria-label="People here">
          {pad.people.map((someone) => (
            <li key={someone.id} style={{ backgroundColor: someone.color }} title={someone.name}>
              {someone.name.slice(0, 1).toUpperCase()}
            </li>
          ))}
        </ul>
        <input aria-label="Your name" value={person} maxLength={30} onChange={(event) => setPerson(event.target.value)} />
        {me?.email && <a className="button" href="/files">Files</a>}
        <button onClick={handleSave} title="Cmd or Ctrl + S">{yours ? 'Saved' : 'Save'}</button>
        <button onClick={() => copyLink(padUrl(id), show)}>Share</button>
        {running ? (
          <button className="stop" onClick={() => stop.current?.()}>Stop</button>
        ) : (
          <button className="primary" onClick={handleRun} title="Cmd or Ctrl + Enter">Run</button>
        )}
      </header>
      <main>
        <Editor pad={pad} language={language} onRun={handleRun} onSave={handleSave} />
        <aside>
          <label htmlFor="input">Input</label>
          <textarea id="input" value={input} onChange={(event) => setInput(event.target.value)} placeholder="One line per read" spellCheck={false} />
          <h2>Output</h2>
          <pre aria-live="polite">
            {running
              ? output || 'Running…'
              : last?.text || (last ? '(no output)' : 'Run the code to see its output. Everyone in the pad sees it too.')}
          </pre>
          {!running && last && (
            <p className={`outcome ${last.outcome}`}>
              {OUTCOME[last.outcome]}
              {last.ms !== undefined && ` in ${last.ms} ms`} · run by {last.by}
            </p>
          )}
          {remote && <p className="note">{LANGUAGES[language].label} code is sent to godbolt.org to run.</p>}
        </aside>
      </main>
      {toast}
    </div>
  );
}
