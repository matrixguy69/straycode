# Changelog

Written for people who use the app. Versions follow [Semantic Versioning](https://semver.org).

## 0.4.0 (2026-12-28)

**Play it, change it, keep it. And with Coder on, a fuller agent.**

Security: please update

- Up to 0.3.0, what you typed into fields, keys included, was also kept in plain text on your own PC, by the Windows part that draws the app (WebView2). Now that is off, and what was kept is deleted when the app starts. If others use your Windows account, make new keys at your services
- Fixed: a project with hidden instructions could make the agent read files outside the project through certain Git commands. Such commands ask now
- Fixed: a game running in the app could take keys you typed. No page of a game is there while you type a key, and none can take over the keyboard unseen
- Fixed: short file names could get around the protection of files
- Connectors start in an empty folder of the app, not inside your project, and hidden signs in commands are refused

First start and top bar

- The app asks once how you want to start: "I'm new to this" or "I can code". Everybody is asked, also after an update
- **Beginner** or **Coder** is a switch at the top of the window, always in sight
- **My things** is a button with a little house and the number of things you made

The street and your things

- Under the street: ideas for what to ask, **Go on** with the last thing, and games to open at once
- The shop is called **Tools** now
- Walking into a house opens one large view: a list on the left, the chosen one big on the right, with a real picture
- **My things** shows your things, your best scores, when you last used them and what you have not tried yet. Chats stand below
- Opening a starter again goes back to your copy instead of making another one. **Start fresh** makes a new one

The playroom

- Every change you wished for is kept as a picture. One press goes back to it, another brings the newer one back
- **Chill**, **Normal**, **Insane** and **Surprise me** above the controls. The rest of the controls are one press away
- While you play, the panel beside the game steps back
- Sound button under the game, and games can start in full screen
- **Change the game** brings the panel back while you play

New starters

- Grade calculator, flashcards and a stream overlay for OBS (not tried in OBS yet)
- The school quiz is now called **Quiz maker**, and the tab "School" is gone
- For Coder mode: a React site, a small API, a command line tool, a browser extension and a portfolio
- Many small games and pages you ask for start on a ready base with screen, keys and sounds, so the AI writes only the game itself
- The app plays each new game itself for a moment before it says "ready"

Settings and scores

- What a game or page saves, such as best scores and ticked days, is still there after closing the app. In 0.3.0 it was lost
- Best scores stand on the cards, and can be cleared in the settings
- Settings for beginners in new groups: You, Look, Games, AI, My stuff, Keys, Notices
- Sound, volume, mood, keys, shaking and flashing, and your nickname reach the games

The AI

- The first time you ask for something new, one window offers the free AI: tick the box (18 or older), press one button. Or skip it
- When a free amount or your plan is used up, a window says what happened, what is kept and the ways on
- Three more services with your own account, all 18 or older: **Sign in with ChatGPT** (a preview), **Claude** (Anthropic API key) and **OpenCode Zen** (paid models only). None has been tried with a real account yet
- Free Auto is pickier about which free model may make a game

For Coder mode

- Commands find programs you installed while the app was open
- Installing may take 30 minutes and converting video or sound an hour before the app gives up
- Keys in a project's `.env` are hidden in what commands print and in what goes to the AI
- Connectors for **Roblox Studio**, **GDevelop**, **Godot** and **GameMaker**. Not tried with a real engine
- The agent finds the programs, recipes and connectors a wish needs, asks before it installs or connects anything, and uses them. Installing through the app has not been tried yet
- After starting a program, the agent checks that it still runs and answers before it says "done"
- When a project needs a key, such as a bot token, you type it into a field. It goes into `.env`, and the model never sees it
- A ready recipe for a Discord bot
- The agent can search the web after one yes (18 or older, or a parent said yes)
- Rename, copy and delete for the things you made. A deleted folder goes to the Recycle Bin

## 0.3.0 (2026-12-24)

**Open it and you are playing. Change it, and it's yours.**

- **A street instead of a form.** The app opens on a pixel street at night: an arcade with games, a shop with pages, and your own house. Everything you make lights a window in it
- **Play at once**, without an account, a key or the internet
- **Knobs**: change speed, colours, who you are and more beside the running game. No AI needed, so it works for everybody and on every PC
- **New starters**: Rooftop cat, Night drive, a flag quiz and a taco shop. The old ones look and play better
- **The game is the screen**: large, with full screen, "Point at something", how it looks on a phone, and earlier versions as pictures
- **Watch it being made**: the cat builds, with steps that say what really happens, until "Your game is ready"
- **Send to a friend**: one file that opens on any PC, a short clip, or the way to a link for phones
- **One honest question** about how the cat should think, only when you ask for something new. What you wrote is kept
- When two repairs did not help, it stops and offers the last version that worked
- **"I can code"** in the settings brings back files, terminal, Git, models and numbers. Nothing was taken away
- Every button, link, menu and switch answers the mouse and the keyboard better; a new cat, a new icon, sharp pixels at every Windows scaling
- Corrected: Cloudflare Workers AI is for people aged 18 or older
- Messages appear one at a time and no longer cover what you type

## 0.2.0 (2026-12-23)

**An AI you can just talk to, that also builds things.**

- It talks about anything first: homework, ideas, texts, advice. It only works on files when you ask for that
- **Chats without a folder.** The app opens on one box: write, and that's it. Such a chat can't reach any file
- "Make a snake game" in a chat: one click makes a folder in Documents, and it starts
- A look of its own: a street at night above the first screen, pixel letters for titles, one warm colour for the main button. "Grey" keeps the old look
- Every chat of every project on the left, with the ones that need you on top. Work goes on while you talk somewhere else
- **The app opens what was made and looks at it**: errors, buttons that do nothing, pages that don't fit a phone. What is wrong goes back to the agent before it may say "ready"
- Finished work is one line and a card with a picture and what was really seen, with ideas for what could come next
- **Library**: everything you made, as pictures
- **Starters**: Snake, a pet cat, a school quiz, a page about you, a habit tracker and a chat bot. Play one, then change it by talking
- **Point at something** in the preview and say what should change
- **Versions**: small pictures of how it looked after each message, one click back and forth
- **Push** to GitHub after a commit: only when you click, never by force
- Asked "how long?" in the middle, it answers at once and goes on; one line says what it does, at which step, and since when
- Slips of small models are repaired, and going round in circles is noticed sooner
- Files have a tab of their own in the side panel

## 0.1.0 (2026-12-23)

First public version. Early: keep a backup of projects that matter.

- Give tasks to an agent that uses a local model in Ollama: it reads files, changes them and runs commands
- See every change as a diff and allow or deny it, or let it edit by itself
- Let the agent plan first, without changing anything, and then carry the plan out
- Allow only parts of a change, and review everything a task changed side by side
- Let the agent start servers, see their output, open them in the browser and stop them
- Get unsaved text back after a crash
- Allow each command before it runs, or always allow one
- Undo everything a run changed, and redo it
- See what changed since the last Git commit, and commit the files you choose; nothing is uploaded
- Let Free Auto pick a free model for each task, and switch when one runs out, with the reason shown
- See how much free use is left today at each service, and how sure that number is
- Connect Cloudflare Workers AI, with a free amount every day
- The app keeps to a service's limit of requests per minute by waiting, and says why it waits
- The agent can read a web page, such as documentation, after you say yes to its address each time
- Protected commands (Settings, Agent): commands can't change anything outside the project
- Start free: sign in to your own OpenRouter account in your browser with one click, no key to copy
- A terminal of your own beside the conversation (Ctrl+`): real PowerShell in the project folder, up to four at once
- Background tasks in a tab of their own, with output, Stop and Open in browser
- Markdown and SVG files can be read as a preview or as code, and pictures open as pictures
- **Web search without an account or anything to install**: add Exa search under Connectors
- 70 connectors ready to add, 30 of them online with nothing to install: sign in to Notion, Linear, Jira, GitLab, Sentry, Supabase and more in your browser
- Skills: the agent reads short know-how for a job, such as fixing a bug or building a web page. Eight are built in, and it finds the ones you keep for other agents
- An outline button above each file, to jump to a function or heading
- The agent reads several files in one go
- A new usage page: rings for what is left today, a chart you choose by tapping a number, your year in squares, and a card for each model
- Settings in clear groups, with your own colour, a font for code, a quiet pet and more; services come first, models on this PC last
- Softer movement everywhere: pages, the side panel, lists, folds and choices glide instead of jumping
- **Start free without an account**: Kilo Gateway's free models need no key and no card (18 or older)
- Real logos for services and connectors
- Sixty services to choose from, with search and groups: four with free use, the others with your own paid account; LM Studio, llama.cpp and vLLM on your PC in one click
- The main navigation is in the middle and has names: Chat, Split, Code
- Preview, changes, live map and background tasks can go into **a window of their own**, for a second screen
- Your own commands can also run when a task starts and when it is done
- **Live preview**: the page the agent builds appears in the app by itself and follows every change, also as on a phone
- This PC, with the plan, changes, tools and connectors, is on the right from the start; a fuller first screen
- Code in changes and answers has colours
- "hi" gets a quick answer, long thoughts end after two minutes, and **Answer now** ends them at once
- Signing in to a connector opens your browser also when the address is long (it opened a folder)
- **Two chats side by side**: drag a task from the list, or press Ctrl+\ for a second one. In a small window they become two tabs
- The side panel can go to the right, the left or the bottom: drag it by its grip
- One conversation with a side panel for files, changes and the terminal, instead of three layouts
- Nothing locks while a task runs: change the model, what the agent may do, services and settings at any time
- Edits no longer ask by default, and a new **Auto** also runs ordinary commands, held inside the project
- Looking for a free model that answers is one line, and another company is tried before the same one again
- A command of your own after every change, such as a formatter; undo covers what it did
- Up to three helpers work side by side with online models
- **Several tasks at once**, up to three: a second one in the same project works in its own copy, and you decide what comes in
- Use the colours of any VS Code theme
- A side panel with tabs: Environment, Changes, Live map and your files, and a + for more
- Environment: folder, branch (switch or start one), instructions, memory, what it may do, connectors, what it made, and committing, in one place (Ctrl+E)
- Context menu: what fills the model's memory, Compact now, and what is left of today's free use
- The live map is new: your project as a tree you can zoom and move
- Tasks show their state and age; Ollama is only mentioned when you use it
- Helper cats: the agent can send out a scout to find something, or a reviewer to check its work. They only look, and it asks first. Give them a small, fast model of their own in Settings
- See how each model did in your own tasks, and get a quiet hint when a task may be too much for the one you chose
- Calmer conversations: older answers show their details only when you point at them
- **It has a name: Straycode**, and a street cat with a torn ear as its mascot, logo and icon
- The pet lives on the message box: it walks, types while the agent works, says when it needs you and pounces when the tests pass
- Living backgrounds: stars, aurora, rain, embers or fireflies, or none; they rest while you use another program
- Live map (Ctrl+M): your project as a sky, with the files lighting up as the agent reads and changes them
- Replay everything a task changed, step by step
- Share what you built: a picture with the facts, copied for you to paste; nothing is sent
- New code is written line by line, and passed tests get a little celebration
- A new first screen: a greeting, your pet on the message box, what is still open, and larger ways to begin
- One "+" button for files, pictures, commands and connectors; the message box glides to its place when a task starts
- Search inside tasks: Ctrl+K finds words in every message and jumps there
- Web search through a connector asks in plain words and lists the pages it found
- A model that would not fit into this PC's memory is no longer started without asking, and gets less room when memory is short
- Fixed: a question of the agent could end up hidden behind the message box
- Fixed: Ctrl+Shift+Z with Caps Lock on redoes
- Change a message you already sent: what came after it is set aside, not deleted, and you choose whether file changes made since are undone or kept
- Fork a task: go on from any point in a new task, while the first one stays as it is
- The agent can change several places and files in one request, which you allow together; it saves free requests
- Add pictures to a message by pasting, dropping or picking them; models that can see get them, and the others are told they can't
- Connectors ready to add in one click: library docs, web search, browsers, Git, GitHub and more; keys they need are encrypted and given only to them
- Connectors (MCP): add a program that gives the agent more tools; it asks before each use, and you can always allow one tool
- Fixed: a new task could show an empty conversation while it waited for your OK
- Eleven themes, from Midnight and Ember to Paper and High contrast
- Pixel-art pets in the sidebar: a cat, bunny, slime or robot that thinks, works, waits for your OK, waves when a turn is done and jumps when a whole plan is done. Thank it and it is glad. Switch it off in Settings
- While the agent works, its plan stays in view above the message box with the step it is on, and one line says what it is doing now, with a timer
- A better sidebar: tasks that need you come first, then pinned ones, then by day; new results are marked until you look; find a task by its name; the bottom shows where models run and what is left today
- Model names are short and readable, with the service as a small tag and "Free" where it is
- Smoother long tasks: opening, streaming and typing no longer stutter, and streamed text flows in evenly
- The context meter warns early when a task gets full, and the model can write its own summary of a long task, next to the app's summary from facts
- Your own commands: save a message once and bring it back with /name, for one project or all. Commands in a project's .claude/commands folder work too
- Memory: the agent can keep short notes about a project, such as how to run its tests, after you say yes. They go with every later task; see, change or delete them in Settings, or type /memory
- In big projects the model gets a map of the folders and the files that may matter, so it spends fewer free requests looking around
- Smoother text in the font of Windows, softer buttons, and quiet steps folded into one line
- Connect OpenRouter (18 or older) or any service that speaks the OpenAI format, with your own key; Windows encrypts it
- Use only free models unless you allow others, or only models on this PC
- Switch to another model in the middle of a task, without losing the conversation
- Messages sent in the moment a run ends are no longer lost
- Stop at any time; continue after a problem or a restart
- See exactly what the model gets, what fills its context, and make room
- Work on long tasks: old parts are summed up from facts, and the window stays fast
- See how many tokens, how much time and how many changes your tasks took
- Tell the agent how to work, in general or for one project, and close files to it
- Name files with @, use commands with /, rename and pin tasks, copy conversations
- Choose from over 30 settings, and search them
- Open a folder as a project, or try the sample project
- Write tasks, attach files to them, and keep them for later; half-written tasks are kept too
- Choose a local model for a task; models that cannot do agent work are marked
- Switch between task, task and editor, and editor
- Search tasks, files and commands in one place
- See which lines you changed since the last save
- Browse, create, rename and delete files; deleted files go to the Recycle Bin
- Give a project one command, such as its tests, that has to pass before the agent is finished
- See the licences of everything the app is built with, under About
- Your data is copied before an update changes how it is stored
- Edit files with tabs, highlighting, find and replace
- Get a warning before another program's changes are overwritten or unsaved text is lost
- Use dark, light or Windows colours, and the keyboard for everything

Known problems: the installer is not signed, files over 2 MB do not open.
