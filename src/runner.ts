import javascriptWorker from './workers/javascript.js?raw';
import pythonWorker from './workers/python.js?raw';

export const LANGUAGES = {
  python: { label: 'Python', worker: pythonWorker },
  javascript: { label: 'JavaScript', worker: javascriptWorker },
} as const;
export type Language = keyof typeof LANGUAGES;

export type Outcome = 'ok' | 'error' | 'stopped' | 'timeout' | 'too-much-output';

const TIME_LIMIT_MS = 10_000;
const OUTPUT_LIMIT = 100_000;

/**
 * Code in a pad may have been written by someone else, so it never runs in the
 * page itself. It runs in a worker inside a sandboxed frame. The frame has no
 * access to this site's data, and removing it stops even an endless loop.
 */
class Sandbox {
  readonly ready: Promise<void>;
  onMessage: (message: { type: string; text?: string; ok?: boolean }) => void = () => {};
  readonly #frame = document.createElement('iframe');
  readonly #listen: (event: MessageEvent) => void;

  constructor(language: Language) {
    let started = () => {};
    let failed: (error: Error) => void = () => {};
    this.ready = new Promise((resolve, reject) => {
      started = resolve;
      failed = reject;
    });
    this.ready.catch(() => {}); // Reported when someone presses Run.

    this.#listen = ({ source, data }) => {
      if (source !== this.#frame.contentWindow) return;
      if (data.type === 'ready') started();
      else if (data.type === 'broken') failed(new Error(data.text || 'This browser could not start the code sandbox.'));
      else this.onMessage(data);
    };
    window.addEventListener('message', this.#listen);

    // Chrome refuses to start a module worker from a blob URL in a sandboxed
    // frame, and Pyodide only runs in a module worker, so this uses a data URL.
    const url = `data:text/javascript,${encodeURIComponent(LANGUAGES[language].worker)}`;
    this.#frame.setAttribute('sandbox', 'allow-scripts');
    this.#frame.title = 'Code sandbox';
    this.#frame.hidden = true;
    this.#frame.srcdoc = `<script>
      const worker = new Worker(${JSON.stringify(url)}, { type: 'module' });
      worker.onmessage = ({ data }) => parent.postMessage(data, '*');
      worker.onerror = ({ message }) => parent.postMessage({ type: 'broken', text: message }, '*');
      onmessage = ({ data }) => worker.postMessage(data);
    </script>`;
    document.body.append(this.#frame);
  }

  start(code: string, input: string) {
    this.#frame.contentWindow?.postMessage({ code, input }, '*');
  }

  destroy() {
    window.removeEventListener('message', this.#listen);
    this.#frame.remove();
  }
}

// Python takes a moment to load, so one sandbox is prepared ahead of time.
let spare: { language: Language; sandbox: Sandbox } | undefined;

export function prepare(language: Language) {
  if (spare?.language === language) return;
  spare?.sandbox.destroy();
  spare = { language, sandbox: new Sandbox(language) };
}

function takeSandbox(language: Language) {
  prepare(language);
  const { sandbox } = spare!;
  spare = undefined;
  return sandbox;
}

export function run(
  language: Language,
  code: string,
  input: string,
  onOutput: (text: string) => void,
): { finished: Promise<Outcome>; stop: () => void } {
  const sandbox = takeSandbox(language);
  let finish: (outcome: Outcome) => void = () => {};
  const finished = new Promise<Outcome>((resolve) => (finish = resolve));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let printed = 0;
  sandbox.onMessage = ({ type, text = '', ok }) => {
    if (type === 'done') return finish(ok ? 'ok' : 'error');
    onOutput(text.slice(0, OUTPUT_LIMIT - printed));
    printed += text.length;
    if (printed >= OUTPUT_LIMIT) finish('too-much-output');
  };
  sandbox.ready.then(
    () => {
      timer = setTimeout(() => finish('timeout'), TIME_LIMIT_MS);
      sandbox.start(code, input);
    },
    (error: Error) => {
      onOutput(`${error.message}\n`);
      finish('error');
    },
  );

  void finished.then(() => {
    clearTimeout(timer);
    sandbox.onMessage = () => {};
    sandbox.destroy();
    prepare(language);
  });
  return { finished, stop: () => finish('stopped') };
}
