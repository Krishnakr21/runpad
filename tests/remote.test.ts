import { afterEach, expect, it, vi } from 'vitest';
import { LANGUAGES } from '../src/languages.ts';
import { runRemotely } from '../src/remote.ts';

afterEach(() => vi.unstubAllGlobals());

const lines = (...text: string[]) => text.map((line) => ({ text: line }));
async function runWith(answer: object, code = '', language: 'java' | 'cpp' = 'java', status = 200) {
  const fetch = vi.fn(async (_url: string, _options: { body: string }) => new Response(JSON.stringify(answer), { status }));
  vi.stubGlobal('fetch', fetch);
  const result = await runRemotely(LANGUAGES[language], code, '1 2', new AbortController().signal);
  return { result, sent: JSON.parse(fetch.mock.calls[0]![1].body) };
}

it('returns the output and running time', async () => {
  const { result, sent } = await runWith({ code: 0, stdout: lines('a', 'b'), stderr: lines('c'), execTime: 26, buildResult: { code: 0, stderr: lines('a warning') } });
  expect(result).toEqual({ text: 'a\nb\nc\n', outcome: 'ok', ms: 26 });
  expect(sent.options.executeParameters.stdin).toBe('1 2');
});

it('accepts a public Java class with any name, on the same line numbers', async () => {
  const code = 'import java.util.*;\n\npublic final class Solution {\n  public static void main(String[] a) {}\n}\nclass Other { public int x; String s = "public class"; }';
  const { sent } = await runWith({ code: 0 }, code);
  expect(sent.source).toBe(code.replace('public final', 'final'));
});

it('shows compile errors with the right file name and without color codes', async () => {
  const { result } = await runWith({ code: -1, didExecute: false, buildResult: { code: 1, stderr: lines('\x1b[01m\x1b[K<source>:1:2:\x1b[m\x1b[K error: no') } }, '', 'cpp');
  expect(result).toEqual({ text: 'main.cpp:1:2: error: no\n', outcome: 'error', ms: undefined });
});

it('reports crashes, time limits, floods and outages', async () => {
  expect((await runWith({ code: 139 })).result.outcome).toBe('error');
  expect((await runWith({ code: 143, timedOut: true })).result.outcome).toBe('timeout');
  expect((await runWith({ code: 0, truncated: true })).result.outcome).toBe('too-much-output');
  await expect(runWith({}, '', 'java', 503)).rejects.toThrow('error 503');
});
