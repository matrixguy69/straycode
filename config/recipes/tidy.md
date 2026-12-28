---
id: tidy
name: Tidy files with Python
does: rename, sort, find duplicates or back up files on Windows
words: organize, organise, duplicates, tidy
needs: python 3.10
files:
---
Work only inside the project folder; the person copies the files there, as a copy. Standard library: pathlib, shutil, hashlib, datetime.
tidy.py first only lists what it would do; it changes files only with --do. Rules: never delete (move duplicates to a folder "duplicates"), never overwrite (if the target exists, add " (2)"), skip tidy.py and hidden files, write every move as old and new name into log.csv, and --undo reads it back. Same content means same SHA-256, not same name.
Make test files in a folder "sample" and try there first:
check $ python tidy.py sample
check file tidy.py
Show the person the list and wait for their yes, then:
create $ python tidy.py files --do
(files stands for their folder.)
if "PermissionError": the file is open in another program.
if "FileExistsError": add a number instead of replacing.
if "UnicodeEncodeError": add sys.stdout.reconfigure(encoding="utf-8").
if "path too long" or "WinError 206": use shorter folder names.
if "Microsoft Store": Python is not installed; this is Windows' placeholder.
person: Put a copy of the files into the project folder, and look at the list before saying yes.
