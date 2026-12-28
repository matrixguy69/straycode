# React site

A landing page with a working focus timer, made with Vite, React and TypeScript.

## What you need

Node.js 20.19 or newer (22.12 or newer on Node 22). The first `npm install` downloads the packages from the npm registry.

## Run it

```
npm install
npm run dev
```

Open the address it prints. `npm run build` checks the types and makes the finished site in `dist`; `npm run preview` shows that build.

## What to change first

- `content.ts`: the name, the headline, the round lengths and the questions
- `style.css`: the colours, at the top
- `Timer.tsx`: the timer. A sound at the end is a good first feature
- `App.tsx`: the sections of the page
