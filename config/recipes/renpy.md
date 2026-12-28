---
id: renpy
name: Visual novel with Ren'Py
does: a story game with characters, choices and pictures
words: renpy, rpy, novel
needs: renpy 8
files: script.rpy, options.rpy
---
The person makes the project once in the Ren'Py launcher (Create New Project): it brings the menus. Then you write game/script.rpy. Indent with 4 spaces, never tabs.
define e = Character("Eve")
default points = 0
label start:
    scene bg room
    show eve happy
    e "Hello."
    menu:
        "Wave":
            $ points += 1
    jump chapter2
Pictures go in game/images, named like the statement: "bg room.png", "eve happy.png". Missing ones show as a grey placeholder. Use only pictures and music the person may use.
Checking and playing is done in the launcher: the person clicks "Check Script (Lint)", then "Launch Project", and sends you the text of an error.
check file game/script.rpy
if "expected statement": the line is indented wrong or a colon is missing.
if "is not loadable": the file name or its folder is wrong.
if "is not defined": define or default it before start.
if "is defined twice": rename one.
if "could not find label": a jump or call names a label that is not there.
person: Download the free SDK from https://www.renpy.org/latest.html (no winget) and unpack it. Building the game for others: Build Distributions in the launcher.
