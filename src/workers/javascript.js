// Runs inside a Web Worker in the sandboxed frame. See ../runner.ts.
const format = (value) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack ?? String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};

self.onmessage = async ({ data: { code, input } }) => {
  const lines = input === '' ? [] : input.split('\n');
  const print = (...values) =>
    postMessage({ type: 'output', text: `${values.map(format).join(' ')}\n` });
  self.console = { log: print, info: print, debug: print, warn: print, error: print };
  self.readline = () => lines.shift() ?? null;
  try {
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction(code)();
    postMessage({ type: 'done', ok: true });
  } catch (error) {
    postMessage({ type: 'output', text: `${error?.name ?? 'Error'}: ${error?.message ?? error}\n` });
    postMessage({ type: 'done', ok: false });
  }
};
postMessage({ type: 'ready' });
