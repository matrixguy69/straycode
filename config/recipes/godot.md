---
id: godot
name: Game with Godot
does: a 2D or 3D game in the Godot engine
words: godot, gdscript, tscn
needs: godot 4
files: project.godot
---
A Godot project is text files you can write: project.godot, scenes (.tscn), scripts (.gd). Read project.godot first: config/features names the version. Use Godot 4 words, not 3: CharacterBody2D, move_and_slide() without arguments, @export, @onready, await, signal.connect(function).
New: project.godot with config_version=5, [application] config/name="..." and run/main_scene="res://main.tscn". Smallest scene: [gd_scene load_steps=2 format=3], [ext_resource type="Script" path="res://main.gd" id="1"], [node name="Main" type="Node2D"], script = ExtResource("1"). Build most nodes in _ready(): fewer mistakes than long scenes. Leave uid and .import files alone.
After new files, once:
create $ godot --headless --path . --import
Each script, then the game for 120 steps:
check $ godot --headless --path . --check-only --script res://main.gd
check $ godot --headless --path . --quit-after 120
Exit code 0 is not enough: no line may say ERROR or SCRIPT ERROR.
Play:
start $ godot --path .
if "Parse Error": look at the line it names; indent with tabs only.
if "Identifier": a name is misspelt, from Godot 3, or an autoload that --check-only cannot see.
if "Invalid access to property": the node was not found: check the path after $, and use @onready.
if "Failed loading resource": run --import once, check res:// and capitals.
person: Export needs export templates once: Editor, Manage Export Templates.
