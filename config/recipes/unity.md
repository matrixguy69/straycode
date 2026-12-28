---
id: unity
name: Game with Unity
does: a 2D or 3D game in Unity, scripted in C#
words: unity, csharp, monobehaviour, urp
needs: unity 6
files: ProjectVersion.txt
---
The person makes the project in Unity Hub (Universal 2D or 3D) and gives you its folder. You write C# in Assets; never edit .meta, Library or scene files by hand. Build objects from code: [RuntimeInitializeOnLoadMethod] in a static class runs on Play, so nothing has to be dragged in.
Know: new projects use the Input System: Keyboard.current, not Input.GetKey. Move bodies in FixedUpdate with linearVelocity. A class derived from MonoBehaviour has the file's name.
Close the editor first, then compile (the first time takes long):
check $ unity -batchmode -nographics -quit -projectPath . -logFile -
No line may say "error CS".
check file ProjectSettings/ProjectVersion.txt
if "error CS": fix the file and line it names.
if "another Unity instance": the project is open. The person closes it.
if "No valid Unity Editor license": the person signs in to Unity Hub.
if "InvalidOperationException: You are trying to read Input": use the Input System calls.
if "NullReferenceException": a reference was never set. Use GetComponent or AddComponent in Awake.
person: Install Unity Hub (winget id Unity.UnityHub), sign in with their own Unity account, install a Unity 6 editor, create the project. Press Play to try it. Unity Personal is free only below US$200,000 revenue and funding a year; Unity's terms apply.
