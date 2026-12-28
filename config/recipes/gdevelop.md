---
id: gdevelop
name: Game with GDevelop
does: a game without code, built from events in GDevelop
words: gdevelop, gdjs
needs: gdevelop 5.6.286
files: game.json
---
A GDevelop game is one large JSON file, usually game.json. Do not write its events by hand: one wrong field and it does not open. Work through the connected tools of GDevelop (find_tools "gdevelop"), which act in the open editor.
Order: ask what is open, look at scenes and objects, then change in small steps, run a gameplay test, look at a picture, save. Changes stay in the editor until the project is saved. Opening another project ends the work on this one.
Know: use ready behaviors in place of long events: Platformer character and Platform, Top-down movement, Draggable, Destroy when outside of the screen. Collisions need a condition, and Trigger once for sounds. Layers hold the score. Delta time: use TimeDelta() for movement.
Without the connection you can still explain, step by step, what to click.
Say it if writing events or finding assets needs the person's GDevelop account.
if "401": the access key is wrong or was reset. The person copies it again.
if "could not be reached": GDevelop is closed, or the switch is off.
person: In GDevelop 5.6.286 or newer: File, Preferences, Ask AI, switch on "Let AI agents connect to the editor and edit the opened project". Then Set up, Other, and copy the access key into Straycode's field for it, never into the chat. Keep a copy of the project.
