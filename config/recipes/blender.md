---
id: blender
name: 3D models and pictures with Blender
does: make a 3D model, render a picture or export glb or fbx with a script
words: blender, bpy, glb, fbx
needs: blender 4
files: *.blend
---
Blender runs without a window and does what make.py says, using bpy. No clicking needed. Start the script by emptying the scene:
bpy.ops.wm.read_factory_settings(use_empty=True)
Add meshes with bpy.ops.mesh.primitive_..._add, give materials (Principled BSDF), add a camera and a light or the picture is black. Make paths with os.path.join(os.path.dirname(os.path.abspath(__file__)), "out.png").
Render on the processor, small first: scene.render.engine = "CYCLES", scene.cycles.samples = 32, then bpy.ops.render.render(write_still=True).
For a game: bpy.ops.export_scene.gltf(filepath=path). Also save: bpy.ops.wm.save_as_mainfile(filepath=path).
check $ blender --background --factory-startup --python-exit-code 1 --python make.py
check file out.png
Change file out.png here to what make.py writes. Look at the picture if you can, else ask the person.
if "Traceback": read its last line.
if "AttributeError": names differ between Blender versions; look up the version that is installed.
if "context is incorrect": use bpy.data in place of that bpy.ops call.
if "no camera": set scene.camera.
person: Install Blender (winget id BlenderFoundation.Blender); it is free. Open the .blend file to look around.
