# RunPad

A shared code pad. Open a link, write code together, and run it in 11 languages.

![Two people in a RunPad, with Python output on the right](public/screenshot.png)

## Features

- **Live editing.** Everyone sees each other's edits and cursors. People can type at the same moment, or while offline, and nothing is lost.
- **Run code** in Python, Java, JavaScript, TypeScript, C++, C, C#, Go, Rust, PHP and Ruby, with an input box, running time and readable errors. Everyone in the pad sees the output.
- **Accounts.** Sign up with email and password, or with Google. No account is needed to write, run or share.
- **Your files.** Name your pads and keep them in one list, where you can open, share and delete them.
- **Starter code** for each language. Switching languages keeps the code of both.

## Run it

You need Node.js 24 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, usually http://localhost:5173. Without a database, pads and accounts are kept in memory. To keep them, copy `.env.example` to `.env` and fill in `DATABASE_URL`. The tables are created on first start.

```sh
npm test        # server and API tests, on an in-memory PostgreSQL
npm run build   # type check and production build
npm start       # serves everything on PORT (default 3000)
```

## How it works

```
Browser                                    Server
CodeMirror editor <-> Yjs document <-----> room per pad ----> PostgreSQL
      |                           WebSocket                      ^
      |                                    accounts and files ---+
      |                              HTTP
      +--> sandboxed iframe > worker       Python, JavaScript, TypeScript, PHP
      +--> Compiler Explorer (godbolt.org) Java, C, C++, C#, Go, Rust, Ruby
```

**Editing** uses [Yjs](https://yjs.dev), a CRDT: edits can be merged in any order and give the same result everywhere, so the server never has to pick a winner. The server keeps one room per open pad, passes edits on, and saves at most every two seconds. A room is removed from memory once the last person has left and the pad is saved. If saving fails, the room stays and tries again.

**Running** never happens on this server. The code in a pad may be someone else's, so browser languages run in a worker inside a sandboxed iframe with its own empty origin. It can't read the page, its storage, or other pads. Stop removes the iframe, which ends even an endless loop. Python is [Pyodide](https://pyodide.org) and PHP is [php-wasm](https://github.com/seanmorris/php-wasm), both compiled to WebAssembly. Languages that need a real compiler are sent to [Compiler Explorer](https://godbolt.org), and the pad says so.

**Accounts** store passwords as scrypt hashes. A login is a random token in an HttpOnly cookie, and the database only holds its hash. Ten wrong passwords for one email block it for 15 minutes. Google login uses the authorization code flow with state and PKCE.

| File | What it does |
| --- | --- |
| `server/index.ts` | HTTP and WebSocket server, dead connection checks, clean shutdown |
| `server/rooms.ts` | Syncing, saving and limits for each pad |
| `server/api.ts` | Routes for accounts and files |
| `server/accounts.ts`, `server/google.ts` | Passwords, sessions and Google login |
| `server/store.ts`, `server/database.ts` | SQL queries and tables |
| `src/pad.ts` | The shared document in the browser |
| `src/runner.ts`, `src/remote.ts` | The sandbox and the Compiler Explorer client |
| `src/languages.ts` | The languages, their starter code and compiler versions |

## Limits

- Anyone with a pad's link can read and edit it. Don't put secrets in one. Only its owner can delete it.
- Browser languages stop after 10 seconds, the others after about 20. Output stops at 100,000 characters, or less on Compiler Explorer. The last 20,000 are shared.
- Compiler Explorer is a free service without guarantees. If it is down, its seven languages can't run.
- TypeScript types are removed, not checked.
- JavaScript and TypeScript run in a browser, not in Node.js: use `readline()` for input. Code in the sandbox can still use the internet.
- Email addresses are not verified, and there is no password reset yet.
- A pad holds up to 20 people and 1 MB, including its edit history.
- Rooms live in one server's memory, so run a single instance.

## Deploy

RunPad needs a host that keeps a Node.js process running and supports WebSockets. Serverless hosts won't work.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Krishnakr21/runpad)

The button sets everything up from [render.yaml](render.yaml) and asks for `DATABASE_URL`, the connection string of a PostgreSQL database. On Render's free plan the app sleeps after 15 minutes without visitors, and the next visit takes about a minute to load.

On another host, use:

- Build: `npm install --include=dev && npm run build`
- Start: `npm start`
- Health check: `/healthz`
- Environment: `DATABASE_URL`, and optionally the Google settings in `.env.example`

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to start.

## License

[MIT](LICENSE)
