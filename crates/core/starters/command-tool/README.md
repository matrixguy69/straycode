# howbig

A command line tool that says how many lines a project has, by file type. It only reads. No packages.

## What you need

Node.js 22 or newer.

## Run it

```
node cli.js
node cli.js ../some-folder --top 5
node cli.js --help
npm test
```

To type `howbig` in any folder, run `npm link` here once (`npm unlink -g howbig` takes it away again).

## What to change first

- `count.js`: the work. `SKIP` holds the folders left out
- `cli.js`: the options and how the result looks. Add `--skip <name>` as a first feature
- `package.json`: the name of the command, under `bin`
- `cli.test.js`: add a test with each option
