# Chat bot

It answers to `!joke`, `!dice`, `!coin` and `!choose`. Open `index.html` to try it without Discord.

- `answers.js`: what it can do. Add your own commands here
- `index.html`, `page.js`, `style.css`: the page to try it
- `bot.js`: the same bot in Discord

## In Discord

You need a Discord account and Node 22 or newer.

1. Open https://discord.com/developers/applications and make a new application.
2. Under **Bot**, switch on **Message Content Intent** and copy the token.
3. Make a file called `.env` here with one line: `DISCORD_TOKEN=` and then the token. Never show it to anybody and never put it into a chat.
4. Under **OAuth2**, tick `bot`, then **Send Messages** and **View Channels**, and open the address it makes to add the bot to your server.
5. Run `node bot.js`.
