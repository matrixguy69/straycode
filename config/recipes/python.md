---
id: python
name: Python script
does: a script, a small tool, numbers, tables or automation
words: python, py, pip, script, scrape, automate, flask
needs: python 3.10
files: requirements.txt, pyproject.toml, main.py
---
One file main.py is enough at first, and only the standard library if it can do the job (csv, json, sqlite3, pathlib, tkinter, urllib).
Packages go into the project, never into Windows:
create $ python -m venv .venv
create $ .venv/Scripts/python.exe -m pip install -r requirements.txt
Without packages use python in place of .venv/Scripts/python.exe. Write requirements.txt first, one package on a line.
check $ .venv/Scripts/python.exe -m py_compile main.py
start $ .venv/Scripts/python.exe main.py
Commands get no typing: a script that calls input() stops with EOFError. Take words from sys.argv, or make a window with tkinter.
Open text with encoding="utf-8". Never change the user's own files in place: write a new one.
if "ModuleNotFoundError": put the package into requirements.txt and install again. cv2 is opencv-python, PIL is pillow, bs4 is beautifulsoup4.
if "EOFError": it waits for typing. Use sys.argv.
if "UnicodeEncodeError": add sys.stdout.reconfigure(encoding="utf-8").
if "Microsoft Store": Python is not installed, this is Windows' placeholder.
if "Microsoft Visual C++": no ready package for this Python version. Take another package or an older Python.
if "IndentationError": spaces and tabs are mixed.
