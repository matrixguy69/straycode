---
id: api
name: Small REST API with SQLite
does: a server that stores and returns data as JSON
words: api, rest, endpoint, sqlite, backend, crud
needs: node 22.13
files:
---
No packages needed: node:http and node:sqlite. Straycode also has the starter "small-api" (tell the user).
server.js: const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync("data.db"); db.exec("CREATE TABLE IF NOT EXISTS ..."). Values only through db.prepare("... VALUES (?)").run(value), never glued into SQL. Check every input; answer 400, 404, 201 as fits; limit the body size. Listen on "127.0.0.1", port 3000. Export the server and listen only if require.main === module, so tests can use port 0.
server.test.js uses node:test and fetch: add, read, delete, one bad input. Give it its own database (":memory:" via an environment variable).
check $ node --test
check file server.js
start $ node server.js
if "EADDRINUSE": it runs already. Use check_programs.
if "no such table": CREATE TABLE did not run, or another file is open.
if "constraint failed": a value is missing or twice; answer 400.
if "ERR_UNKNOWN_BUILTIN_MODULE": Node is too old.
if "Unexpected token": the body was no JSON; catch it.
person: It runs only on this PC and has no sign-in. Before it goes online it needs one, and an account at a host.
