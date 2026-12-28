---
id: unreal
name: Game with Unreal Engine
does: a 3D game in Unreal Engine, set up with its Python
words: unreal, ue5, uproject, blueprint
needs: unreal 5
files: *.uproject
---
Heavy: it needs a strong PC and over 100 GB. On a weak one, suggest Godot. Blueprints and maps are binary: never write them as text. C++ needs Visual Studio's compiler, so prefer Python in the editor.
The person creates the project from a template (Third Person) and closes the editor. In the .uproject add to "Plugins": { "Name": "PythonScriptPlugin", "Enabled": true }.
make.py uses "import unreal": make or place assets and actors, load the level first, save it at the end. Give full paths, written with /. Example for a project in C:/Games/My:
create $ unrealeditor-cmd C:/Games/My/My.uproject -run=pythonscript -script=C:/Games/My/make.py
check.py loads each thing make.py made and raises if one is missing:
check $ unrealeditor-cmd C:/Games/My/My.uproject -run=pythonscript -script=C:/Games/My/check.py
check file make.py
No line may say "LogPython: Error".
if "LogPython: Error": read the traceback below it.
if "looked like a commandlet": the Python plugin is off in the .uproject.
if "modules are missing or built with a different engine": the project is from another version or needs C++ building.
person: Install the Epic Games Launcher (winget id EpicGames.EpicGamesLauncher), sign in, install the engine, accept Epic's licence (royalties apply to large earners). Press Play in the editor to try it.
