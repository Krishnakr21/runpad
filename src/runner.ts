import { languageInfo, type Language } from './languages.ts';
import { runRemotely } from './remote.ts';
import javascriptWorker from './workers/javascript.js?raw';
import phpWorker from './workers/php.js?raw';
import pythonWorker from './workers/python.js?raw';

const WORKERS = { javascript: javascriptWorker, php: phpWorker, python: pythonWorker };
type Runtime = keyof typeof WORKERS;

export type Outcome = 'ok' | 'error' | 'stopped' | 'timeout' | 'too-much-output';
export interface Result {
  outcome: Outcome;
  /** How long the program ran, if it did. */
  ms?: number;
}

const TIME_LIMIT_MS = 10_000;
const REMOTE_TIME_LIMIT_MS = 40_000; // Includes waiting and compiling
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

  constructor(runtime: Runtime) {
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
    const url = `data:text/javascript,${encodeURIComponent(WORKERS[runtime])}`;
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

// Python and PHP take a moment to load, so one sandbox is prepared ahead of time.
let spare: { runtime: Runtime; sandbox: Sandbox } | undefined;

export function prepare(language: Language) {
  const { runsIn } = languageInfo(language);
  if (runsIn === 'compiler-explorer' || spare?.runtime === runsIn) return;
  spare?.sandbox.destroy();
  spare = { runtime: runsIn, sandbox: new Sandbox(runsIn) };
}

export function run(
  language: Language,
  code: string,
  input: string,
  onOutput: (text: string) => void,
): { finished: Promise<Result>; stop: () => void } {
  const info = languageInfo(language);
  const cleanup: (() => void)[] = [];
  let startedAt: number | undefined;
  let done = false;
  let finish: (outcome: Outcome, ms?: number) => void = () => {};
  const finished = new Promise<Result>((resolve) => {
    finish = (outcome, ms = startedAt && Math.round(performance.now() - startedAt)) => {
      if (done) return;
      done = true;
      cleanup.forEach((step) => step());
      resolve({ outcome, ms });
    };
  });

  let printed = '';
  const print = (text: string) => {
    if (done) return;
    const visible = text.slice(0, OUTPUT_LIMIT - printed.length);
    printed += visible;
    onOutput(visible);
    if (printed.length >= OUTPUT_LIMIT) finish('too-much-output');
  };
  const fail = (error: Error) => {
    print(`${error.message}\n`);
    finish('error');
  };
  const explain = () => {
    const hint = info.hints?.find(([pattern]) => pattern.test(printed))?.[1];
    if (hint) print(`\nHint: ${hint}\n`);
  };
  const limitTime = (ms: number) => {
    const timer = setTimeout(() => finish('timeout'), ms);
    cleanup.push(() => clearTimeout(timer));
  };

  if (info.runsIn === 'compiler-explorer') {
    const request = new AbortController();
    cleanup.push(() => request.abort());
    limitTime(REMOTE_TIME_LIMIT_MS);
    runRemotely(info, code, input, request.signal).then(({ text, outcome, ms }) => {
      print(text);
      if (outcome === 'error') explain();
      finish(outcome, ms);
    }, fail);
    return { finished, stop: () => finish('stopped') };
  }

  prepare(language);
  const { sandbox } = spare!;
  spare = undefined;
  cleanup.push(() => {
    sandbox.destroy();
    prepare(language);
  });
  sandbox.onMessage = ({ type, text, ok }) => {
    if (type === 'output') return print(String(text));
    if (!ok) explain();
    finish(ok ? 'ok' : 'error');
  };
  const source = language === 'typescript' ? removeTypes(code) : Promise.resolve(code);
  Promise.all([source, sandbox.ready]).then(([script]) => {
    if (done) return;
    limitTime(TIME_LIMIT_MS);
    startedAt = performance.now();
    sandbox.start(script, input);
  }, fail);
  return { finished, stop: () => finish('stopped') };
}

/** Turns TypeScript into JavaScript. Types are removed, not checked. */
async function removeTypes(code: string) {
  const { transform } = await import('sucrase');
  return transform(code, { transforms: ['typescript'], disableESTransforms: true }).code;
}
