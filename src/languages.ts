interface BaseLanguage {
  label: string;
  /** Starter code for a new pad. If it changes, `templateId` has to change too. */
  template: string;
  templateId: number;
  /** Explains common errors, matched against the output. */
  hints?: [RegExp, string][];
}
interface BrowserLanguage extends BaseLanguage {
  runsIn: 'python' | 'javascript' | 'php';
}
interface RemoteLanguage extends BaseLanguage {
  runsIn: 'compiler-explorer';
  /** Ids on https://godbolt.org */
  compiler: string;
  compilerLanguage: string;
  file: string;
  flags?: string;
}

const MORE_INPUT = 'The program asked for more input than there is in the Input box.';

export const LANGUAGES = {
  python: {
    label: 'Python',
    runsIn: 'python',
    template: 'print("Hello, World!")\n',
    templateId: 1,
    hints: [[/EOFError: /, MORE_INPUT]],
  },
  java: {
    label: 'Java',
    runsIn: 'compiler-explorer',
    compiler: 'java2200',
    compilerLanguage: 'java',
    file: 'Main.java',
    template: `import java.util.*;

public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}
`,
    templateId: 2,
    hints: [
      [/InputMismatchException/, 'The program expected a number, but the Input box has something else.'],
      [/NoSuchElementException/, MORE_INPUT],
    ],
  },
  javascript: {
    label: 'JavaScript',
    runsIn: 'javascript',
    template: 'console.log("Hello, World!");\n\n// readline() reads a line from the Input box\n',
    templateId: 3,
  },
  typescript: {
    label: 'TypeScript',
    runsIn: 'javascript',
    template: 'const name: string = "World";\nconsole.log(`Hello, ${name}!`);\n',
    templateId: 4,
  },
  cpp: {
    label: 'C++',
    runsIn: 'compiler-explorer',
    compiler: 'g142',
    compilerLanguage: 'c++',
    file: 'main.cpp',
    flags: '-std=c++20',
    template: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello, World!" << endl;
}
`,
    templateId: 5,
  },
  c: {
    label: 'C',
    runsIn: 'compiler-explorer',
    compiler: 'cg142',
    compilerLanguage: 'c',
    file: 'main.c',
    flags: '-lm',
    template: `#include <stdio.h>

int main(void) {
    printf("Hello, World!\\n");
    return 0;
}
`,
    templateId: 6,
  },
  csharp: {
    label: 'C#',
    runsIn: 'compiler-explorer',
    compiler: 'dotnet90csharpcoreclr',
    compilerLanguage: 'csharp',
    file: 'Program.cs',
    template: `using System;

class Program {
    static void Main() {
        Console.WriteLine("Hello, World!");
    }
}
`,
    templateId: 7,
  },
  go: {
    label: 'Go',
    runsIn: 'compiler-explorer',
    compiler: 'gl1260',
    compilerLanguage: 'go',
    file: 'main.go',
    template: `package main

import "fmt"

func main() {
	fmt.Println("Hello, World!")
}
`,
    templateId: 8,
  },
  rust: {
    label: 'Rust',
    runsIn: 'compiler-explorer',
    compiler: 'r1990',
    compilerLanguage: 'rust',
    file: 'main.rs',
    flags: '--edition=2021',
    template: `fn main() {
    println!("Hello, World!");
}
`,
    templateId: 9,
  },
  php: {
    label: 'PHP',
    runsIn: 'php',
    template: '<?php\necho "Hello, World!\\n";\n',
    templateId: 10,
  },
  ruby: {
    label: 'Ruby',
    runsIn: 'compiler-explorer',
    compiler: 'ruby4010',
    compilerLanguage: 'ruby',
    file: 'main.rb',
    template: 'puts "Hello, World!"\n',
    templateId: 11,
  },
} satisfies Record<string, BrowserLanguage | RemoteLanguage>;

export type Language = keyof typeof LANGUAGES;
export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
export const languageInfo = (language: Language): BrowserLanguage | RemoteLanguage => LANGUAGES[language];
