---
id: roblox
name: Game in Roblox Studio
does: a Roblox game (experience), built in Roblox Studio
words: roblox, luau, robux, rbxl
needs: roblox
files: *.rbxl, *.rbxlx, default.project.json
---
The game lives in Roblox Studio, not in this folder. Work through the connected tools of Roblox Studio (find_tools "roblox studio"). Without them, write the scripts as files and say where each one belongs.
Order: list_roblox_studios, is the right place open? search_game_tree before changing. Small steps with multi_edit or execute_luau. Then start_stop_play, get_console_output, screen_capture, stop again.
Where things belong: server scripts (Script) in ServerScriptService; the player's scripts (LocalScript) in StarterPlayer/StarterPlayerScripts or StarterGui; shared ModuleScripts and RemoteEvents in ReplicatedStorage; parts in Workspace, Anchored = true.
Know: use task.wait, not wait. Points: a Folder "leaderstats" in the player, made on the server. Never trust what a RemoteEvent brings: check it on the server. Obby: checkpoints are SpawnLocations or saved in an attribute, kill parts use Touched and look for a Humanoid. Saving needs DataStoreService inside pcall.
Free models may hold hidden scripts: search them for require( and getfenv before keeping them.
save_place saves for real, publishing is the person's own step. Never ask for a password, cookie or .ROBLOSECURITY.
if "attempt to index nil": something is not there yet. Use WaitForChild.
if "Infinite yield possible": the name in WaitForChild is wrong.
if "API access": the person allows it in File, Game Settings, Security.
person: Studio with their own account, the place opened. Publishing and age rules are Roblox's.
