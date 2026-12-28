---
id: pygame
name: 2D game with Pygame
does: a small 2D game in Python
words: pygame
needs: python 3.11
files:
---
Use pygame-ce (import pygame), in the project's own .venv. requirements.txt holds the line pygame-ce.
create $ python -m venv .venv
create $ .venv/Scripts/python.exe -m pip install -r requirements.txt
main.py: pygame.init(), display.set_mode, a loop that handles QUIT, updates, draws, display.flip(), clock.tick(60). Draw shapes first, pictures later. Move by speed times dt.
Add a test run: if "--test" in sys.argv, set os.environ["SDL_VIDEODRIVER"] = "dummy" and SDL_AUDIODRIVER the same before pygame.init(), and leave the loop after 120 frames.
check $ .venv/Scripts/python.exe main.py --test
check file main.py
Play:
start $ .venv/Scripts/python.exe main.py
if "No module named 'pygame'": install into .venv and run with its python.
if "video system not initialized": call pygame.init() first, and stop drawing after quit.
if "No file": build paths from os.path.dirname(__file__).
if "font not initialized": call pygame.init() before making a Font.
if "Microsoft Visual C++": no ready package for this Python yet. Make .venv with an older Python.
person: Install Python if missing (winget id Python.Python.3.13). Play it and say what feels wrong.
