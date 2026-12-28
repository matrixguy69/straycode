# Stream overlay

A camera frame and a goal bar for your stream, and screens for "starting soon", "be right back" and the end.

## In OBS

1. Add a source "Browser".
2. Tick "Local file" and choose `index.html` of this folder.
3. Width 1920, height 1080.
4. Put your camera under this source, inside the frame.

OBS shows the values in `knobs.js`. After a change, click "Refresh" in the source's settings.

To have one scene for each screen: keys 1 to 4 (right-click the source, "Interact") change what is shown until the source is refreshed.

`knobs.js` holds what the app's knobs change, `overlay.js` the drawing, `style.css` the see-through background.
