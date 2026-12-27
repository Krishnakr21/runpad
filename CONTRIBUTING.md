# Contributing to RunPad

Bug reports, ideas and pull requests are welcome.

## Report a bug

Open an issue and say what you did, what you expected and what happened instead. For a problem with running code, add the language and the shortest program that shows it.

If you find a security problem, please don't open a public issue. Use "Report a vulnerability" on the repository's Security tab.

## Change the code

1. Fork the repository and create a branch.
2. Run `npm install`, then `npm run dev`. You don't need a database or any keys.
3. Make one change per pull request. For anything large, open an issue first so we can agree on it.
4. Add a test if you change how something behaves. The tests are in `tests/`.
5. Run `npm test` and `npm run build` before you open the pull request. GitHub runs both again.

The table in the README shows what each file does.

## Good places to start

- Password reset by email. There is none yet.
- Another language. Those that need a compiler are listed in `src/languages.ts` and run through Compiler Explorer.
- A button that downloads the code as a file.

By contributing, you agree that your work is shared under the [MIT license](LICENSE).
