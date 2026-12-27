import type { languageInfo } from './languages.ts';

type RemoteLanguage = Extract<ReturnType<typeof languageInfo>, { runsIn: 'compiler-explorer' }>;
interface Lines {
  code: number;
  stdout?: { text: string }[];
  stderr?: { text: string }[];
}
interface Result extends Lines {
  didExecute?: boolean;
  timedOut?: boolean;
  truncated?: boolean;
  execTime?: number;
  buildResult?: Lines;
}

const join = (...parts: Lines['stdout'][]) =>
  parts.flatMap((lines) => lines ?? []).map(({ text }) => `${text}\n`).join('');

/** Compiles and runs code on Compiler Explorer, a free public service. */
export async function runRemotely(language: RemoteLanguage, code: string, input: string, signal: AbortSignal) {
  let source = code;
  // The service saves the code under its own file name, and Java only allows a
  // public class in a file of the same name.
  if (language.compilerLanguage === 'java') {
    source = code.replace(/^(\s*)public\s+(?=(?:(?:abstract|final|sealed|strictfp)\s+)*(?:class|interface|enum|record)\b)/gm, '$1');
  }
  const response = await fetch(`https://godbolt.org/api/compiler/${language.compiler}/compile`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      source,
      lang: language.compilerLanguage,
      allowStoreCodeDebug: false,
      options: {
        userArguments: language.flags ?? '',
        compilerOptions: { executorRequest: true },
        executeParameters: { args: [], stdin: input },
        filters: { execute: true },
      },
    }),
    signal,
  }).catch((error: Error) => {
    if (signal.aborted) throw error;
    throw new Error('Could not reach Compiler Explorer, which runs this language.');
  });
  if (!response.ok) throw new Error(`Compiler Explorer, which runs this language, answered with error ${response.status}.`);

  const result = (await response.json()) as Result;
  const built = !result.buildResult || result.buildResult.code === 0;
  const lines = built ? result : result.buildResult!;
  const text = join(lines.stdout, lines.stderr)
    .replaceAll(/\x1b\[[0-9;]*[A-Za-z]/g, '') // Terminal colors
    .replaceAll('<source>', language.file);
  return {
    text,
    ms: built ? result.execTime : undefined,
    outcome: result.timedOut ? 'timeout' : result.truncated ? 'too-much-output' : built && result.code === 0 ? 'ok' : 'error',
  } as const;
}
