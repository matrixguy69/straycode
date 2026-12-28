# Small API

A notes API in plain Node.js: a few routes, checks on what comes in, and tests. No packages.

## What you need

Node.js 22 or newer.

## Run it

```
npm start
npm test
```

`npm run dev` restarts it when a file changes. It listens on port 3000 (set `PORT` for another) and only this PC can reach it.

| Request | Does |
| --- | --- |
| `GET /health` | says it is running |
| `GET /notes` | all notes; `?tag=home` for one tag |
| `POST /notes` | adds `{ "text": "...", "tag": "..." }` |
| `GET /notes/1` | one note |
| `DELETE /notes/1` | removes it |

Add a note from PowerShell:

```
Invoke-RestMethod http://localhost:3000/notes -Method Post -ContentType application/json -Body '{"text":"Buy milk"}'
```

## What to change first

- `app.js`: the routes and the checks. Turn notes into what you need
- Keep the notes: they are in memory now, so write them to a file or use `node:sqlite`
- Before anybody else can reach it, add sign-in
- `app.test.js`: add a test with each route
