---
id: gamemaker
name: Game with GameMaker
does: a 2D game in GameMaker, scripted in GML
words: gamemaker, gml, yyp
needs: gamemaker 2024
files: *.yyp
---
The person creates the project in GameMaker and, in the editor, every new sprite, object, room and event: the .yy and .yyp files list them, so do not invent them. You fill the .gml files that exist, such as objects/obj_player/Step_0.gml.
Know: Create sets variables, Step moves, Draw draws. var is local to one event. keyboard_check(vk_left), place_meeting(x + hsp, y, obj_wall), instance_create_layer(x, y, "Instances", obj_coin). Multiply nothing by delta unless asked: speeds are per frame.
No free build from a command line without their licence file, so write check.py: for every .gml, strip strings and comments, then fail if (), [] or {} do not match.
check $ python check.py
check file check.py
Then the person presses Run (F5) and sends you the error text.
if "not set before reading it": set the variable in Create.
if "unable to find any instance for object index": check instance_exists first.
person: Install GameMaker (winget id YoYoGames.GameMaker.Studio.2) and sign in with their own account. It is free for non-commercial use; before selling, read GameMaker's current licence page, the rules change in 2027.
