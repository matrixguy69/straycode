---
id: node-bot
name: Discord bot with Node.js
does: a chat bot for a Discord server
words: discord, bot, chatbot, discordjs, slash
needs: node 22
files: bot.js
---
The starter "chat-bot" is a ready one; mention it at the end. Order: files, install, key, start. package.json with "type": "module" and "scripts": { "start": "node --env-file=.env bot.js" }.
create $ npm install discord.js
bot.js: new Client({ intents: [GatewayIntentBits.Guilds] }); client.once(Events.ClientReady, ...) prints a line; client.on(Events.InteractionCreate, i => i.isChatInputCommand() && i.reply("...")); client.login(process.env.DISCORD_TOKEN). In ClientReady register the commands with client.application.commands.set([{ name: "ping", description: "Says pong" }]).
The token never goes into code or chat: ask_for_key with name DISCORD_TOKEN, then start. .gitignore names node_modules.
check $ node --check bot.js
start $ npm start
It works only while this PC and the program run.
if "TokenInvalid": the token is wrong. ask_for_key again with replace true; the person makes a new one: Bot, Reset Token.
if "Used disallowed intents": switch on that intent at Bot, Privileged Gateway Intents, or leave it out.
if "Unknown interaction": answer within 3 seconds, or call deferReply first.
if "env-file" or ".env: not found": the key is missing, ask_for_key.
person: At https://discord.com/developers/applications: New Application. Bot, Reset Token, put it into the app's field. OAuth2, URL Generator: bot and applications.commands, open the address, choose the server. Terms and age rules there are Discord's.
