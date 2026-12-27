import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor } from './editor.tsx';
import { newPadId, usePad, type Status } from './pad.ts';
import { LANGUAGES, prepare, run, type Language, type Outcome } from './runner.ts';
import './styles.css';

const STATUS: Record<Status, string> = {
  connecting: 'Connecting… your edits are kept and will sync',
  connected: 'Live',
  full: 'This pad is full. Try again later.',
  'too-large': 'This pad is over the size limit. Copy your work, then reload.',
};
const OUTCOME: Record<Outcome, string> = {
  ok: 'Finished',
  error: 'Failed',
  stopped: 'Stopped',
  timeout: 'Stopped after 10 seconds',
  'too-much-output': 'Stopped: too much output',
};
const SHARED_OUTPUT_LIMIT = 20_000;

function currentPadId(): string {
  const existing = /^\/p\/([a-z0-9]{16})$/.exec(location.pathname)?.[1];
  if (existing) return existing;
  const id = newPadId();
  history.replaceState(null, '', `/p/${id}`);
  return id;
}
const padId = currentPadId();

function App() {
  const pad = usePad(padId);
  const [name, setName] = useState(() => localStorage.getItem('name') ?? `Guest ${100 + Math.floor(Math.random() * 900)}`);
  const [input, setInput] = useState('');
  const [output, setOutput] = useState<string | null>(null); // Only while running
  const [copied, setCopied] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const language = pad?.language;

  useEffect(() => {
    pad?.setName(name.trim() || 'Guest');
    localStorage.setItem('name', name);
  }, [pad, name]);
  useEffect(() => {
    if (language) prepare(language);
  }, [language]);

  if (!pad || !language) return null;

  const handleRun = async () => {
    if (stop.current) return;
    let text = '';
    setOutput('');
    const running = run(language, pad.code.toString(), input, (chunk) => {
      text += chunk;
      setOutput(text);
    });
    stop.current = running.stop;
    const outcome = await running.finished;
    stop.current = null;
    pad.lastRun = { text: text.slice(-SHARED_OUTPUT_LIMIT), outcome, by: name.trim() || 'Guest' };
    setOutput(null);
  };
  const handleShare = async () => {
    await navigator.clipboard.writeText(location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const running = output !== null;
  const last = pad.lastRun;
  return (
    <div className="app">
      <header>
        <a className="logo" href="/">RunPad</a>
        <select aria-label="Language" value={language} onChange={(e) => (pad.language = e.target.value as Language)}>
          {Object.entries(LANGUAGES).map(([id, { label }]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
        <span className={`status ${pad.status}`} role="status">{STATUS[pad.status]}</span>
        <ul className="people" aria-label="People here">
          {pad.people.map((person) => (
            <li key={person.id} style={{ background: person.color }} title={person.name}>
              {person.name.slice(0, 1).toUpperCase()}
            </li>
          ))}
        </ul>
        <input aria-label="Your name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        <button onClick={handleShare}>{copied ? 'Link copied' : 'Share'}</button>
        {running ? (
          <button className="stop" onClick={() => stop.current?.()}>Stop</button>
        ) : (
          <button className="run" onClick={handleRun} title="Cmd or Ctrl + Enter">Run</button>
        )}
      </header>
      <main>
        <Editor pad={pad} language={language} onRun={handleRun} />
        <aside>
          <label htmlFor="input">Input</label>
          <textarea id="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="One line per read" spellCheck={false} />
          <h2>Output</h2>
          <pre aria-live="polite">{running ? output || 'Running…' : last?.text || (last ? '(no output)' : 'Run the code to see its output. Everyone in the pad sees it too.')}</pre>
          {!running && last && (
            <p className={`outcome ${last.outcome}`}>{OUTCOME[last.outcome]} · run by {last.by}</p>
          )}
        </aside>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
