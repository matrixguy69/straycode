---
id: telegram
name: Telegram bot with Python
does: a bot that answers in Telegram
words: telegram, botfather
needs: python 3.10
files:
---
requirements.txt: python-telegram-bot and python-dotenv, one per line.
create $ python -m venv .venv
create $ .venv/Scripts/python.exe -m pip install -r requirements.txt
main.py: load_dotenv(); app = ApplicationBuilder().token(os.environ["TELEGRAM_TOKEN"]).build(); app.add_handler(CommandHandler("start", start)); app.run_polling(). Handlers are async def start(update, context) and use await update.message.reply_text("Hi").
The token never goes into code or chat: ask_for_key with name TELEGRAM_TOKEN, before the start. .gitignore names .venv.
check $ .venv/Scripts/python.exe -m py_compile main.py
check file main.py
start $ .venv/Scripts/python.exe main.py
It answers only while this PC and the program run.
if "InvalidToken": the token is wrong. ask_for_key again with replace true; BotFather's /token makes a new one.
if "Conflict": the bot runs twice. Stop one.
if "KeyError: 'TELEGRAM_TOKEN'": it is missing: ask_for_key.
if "was never awaited": await is missing.
if "NetworkError": no internet, or Telegram is blocked here.
person: In Telegram open @BotFather, send /newbot, choose a name ending in "bot", keep the token private. Telegram's terms and age rules apply.
