// Runs inside a Web Worker in the sandboxed frame. See ../runner.ts.
const base = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

const python = import(`${base}pyodide.mjs`).then(({ loadPyodide }) => loadPyodide({ indexURL: base }));

python.then(
  () => postMessage({ type: 'ready' }),
  (error) => postMessage({ type: 'broken', text: `Python could not be loaded: ${error.message}` }),
);

self.onmessage = async ({ data: { code, input } }) => {
  const pyodide = await python;
  const lines = input === '' ? [] : input.split('\n');
  const decoder = new TextDecoder();
  const write = (bytes) => {
    postMessage({ type: 'output', text: decoder.decode(bytes, { stream: true }) });
    return bytes.length;
  };
  pyodide.setStdin({ stdin: () => lines.shift() ?? null });
  pyodide.setStdout({ write, isatty: false });
  pyodide.setStderr({ write, isatty: false });
  try {
    await pyodide.runPythonAsync(code, { filename: 'main.py' });
    pyodide.runPython('import sys; sys.stdout.flush(); sys.stderr.flush()');
    postMessage({ type: 'done', ok: true });
  } catch (error) {
    pyodide.runPython('import sys; sys.stdout.flush(); sys.stderr.flush()');
    // Leave out the lines about Pyodide itself, which only confuse people.
    const [, own] = error.message.split(/(?=  File "main\.py")/);
    const at = error.message.indexOf('  File "main.py"');
    const text = own && at > 0 ? `Traceback (most recent call last):\n${error.message.slice(at)}` : error.message;
    postMessage({ type: 'output', text });
    postMessage({ type: 'done', ok: false });
  }
};
