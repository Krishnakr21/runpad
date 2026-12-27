// Runs inside a Web Worker in the sandboxed frame. See ../runner.ts.
const base = 'https://cdn.jsdelivr.net/npm/php-wasm@0.2.0/';

// This build is meant for pages, and looks for these two while it starts.
self.window = self;
self.document = {};

const php = import(`${base}PhpBase.mjs`).then(async ({ PhpBase }) => {
  const php = new PhpBase(import(`${base}php8.4-web.mjs`), { version: '8.4' });
  await php.binary;
  return php;
});

php.then(
  () => postMessage({ type: 'ready' }),
  (error) => postMessage({ type: 'broken', text: `PHP could not be loaded: ${error.message}` }),
);

self.onmessage = async ({ data: { code, input } }) => {
  const runtime = await php;
  const write = ({ detail }) =>
    postMessage({ type: 'output', text: [detail].flat().join('').replaceAll('php-wasm run script', 'main.php') });
  runtime.addEventListener('output', write);
  runtime.addEventListener('error', write);
  runtime.inputString(input);
  try {
    await runtime.run("<?php define('STDIN', fopen('php://stdin', 'r'));");
    const status = await runtime.run(code);
    runtime.flush();
    postMessage({ type: 'done', ok: status === 0 });
  } catch (error) {
    postMessage({ type: 'output', text: `${error?.message ?? error}\n` });
    postMessage({ type: 'done', ok: false });
  }
};
