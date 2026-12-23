// What can be changed beside the page. The app writes the values here.
window.KNOBS = {
  "title": { "name": "Title", "kind": "text", "max": 30, "value": "My week" },
  "helper": { "name": "What grows with you", "kind": "choice", "options": [["plant", "A plant"], ["cat", "A cat on stairs"], ["rocket", "A rocket"]], "value": "plant" },
  "goal": { "name": "Days a week to reach", "kind": "range", "min": 1, "max": 7, "step": 1, "value": 5 },
  "colour": { "name": "Colour", "kind": "colour", "value": "#ffc774" },
  "party": { "name": "Sparks when you tick", "kind": "switch", "value": true },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
