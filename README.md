# RunPad

A shared code pad. Open a link, write Python or JavaScript together, and run it in the browser.

![Two people in a RunPad, with Python output on the right](docs/screenshot.png)

## Features

- **Live editing.** Everyone sees each other's edits and cursors. People can type at the same moment, or while offline, and nothing is lost.
- **Run code.** Python 3.14 and JavaScript, with an input box. Everyone in the pad sees the output and who ran it.
- **No sign-up.** Each pad has its own link. Pads are saved in PostgreSQL.

## Run it

You need Node.js 24 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, usually http://localhost:5173. Pads are kept in memory until you set a database: copy `.env.example` to `.env` and fill in `DATABASE_URL`. The table is created on first start.

```sh
npm test        # server tests, over real WebSocket connections
npm run build   # type check and production build
npm start       # serves the app and WebSockets on PORT (default 3000)
```

## How it works

```
Browser                                   Server
CodeMirror editor <-> Yjs document <----> room per pad ----> PostgreSQL
      |                          WebSocket
      v
sandboxed iframe > worker (Pyodide or JavaScript)
```

**Editing** uses [Yjs](https://yjs.dev), a CRDT: every edit can be merged in any order and gives the same result everywhere, so the server never has to pick a winner. The server keeps one room per open pad, passes edits on, and saves at most every two seconds. A room is removed from memory once the last person has left and the pad is saved. If saving fails, the room stays and tries again.

**Running** happens on your own computer, never on the server. The code in a pad may be someone else's, so it runs in a worker inside a sandboxed iframe with its own empty origin. It can't read the page, its storage, or other pads. Python is [Pyodide](https://pyodide.org), which is CPython compiled to WebAssembly. Stop removes the iframe, which ends even an endless loop.

| File | What it does |
| --- | --- |
| `server/index.ts` | HTTP and WebSocket server, dead connection checks, clean shutdown |
| `server/rooms.ts` | Syncing, saving and limits for each pad |
| `server/store.ts` | PostgreSQL and in-memory storage |
| `src/pad.ts` | The shared document in the browser |
| `src/runner.ts` | The code sandbox, time limit and output limit |

## Limits

- Anyone with a pad's link can read and edit it. Don't put secrets in one.
- Code in the sandbox can still use the internet.
- A run stops after 10 seconds or 100,000 characters of output. The last 20,000 characters are shared.
- A pad holds up to 20 people and 1 MB, including its edit history.
- Rooms live in one server's memory, so run a single instance.
- Python is downloaded from the jsDelivr CDN on first use.

## Deploy

RunPad needs a host that keeps a Node.js process running and supports WebSockets. Serverless hosts won't work.

- Build: `npm install --include=dev && npm run build`
- Start: `npm start`
- Health check: `/healthz`
- Environment: `DATABASE_URL`
