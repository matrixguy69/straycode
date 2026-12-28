---
id: datapack
name: Minecraft datapack
does: commands, recipes and rules for Minecraft Java, without a mod
words: minecraft, datapack, mcfunction
needs:
files: pack.mcmeta
---
Plain text files, Java Edition only. Ask which game version. For 26.4:
pack.mcmeta: { "pack": { "description": "My pack", "min_format": 129, "max_format": 129 } }
Other versions have other numbers: see minecraft.wiki, Pack format.
Folders, all singular: data/<name>/function/hello.mcfunction, data/<name>/recipe, data/<name>/advancement. To run at loading: data/minecraft/tags/function/load.json with { "values": ["<name>:load"] }; tick.json the same, each game tick.
A function has one command per line, without the /. Names are lowercase, digits, _ . -
check.py reads pack.mcmeta and every .json with json.load and fails on a bad one.
check $ python check.py
check file pack.mcmeta
In the game: /reload, then /function <name>:hello
if "made for an older version": the format number does not fit.
if "Unknown function": the path or namespace is wrong, or the pack did not load.
if "Failed to load function": the log names the line with a wrong command.
if "Unknown or incomplete command": the syntax is from another version.
person: Copy this folder into saves/<world>/datapacks (Singleplayer, Edit, Open World Folder). Their own copy of Minecraft is needed.
