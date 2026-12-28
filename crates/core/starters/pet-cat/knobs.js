// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "hunger": 1 },
  "normal": { "hunger": 4 },
  "insane": { "hunger": 10 }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "name": { "name": "Its name", "kind": "text", "max": 20, "value": "Mochi" },
  "coat": { "name": "Fur", "kind": "choice", "options": [["ginger", "Ginger"], ["night", "Night"], ["grey", "Grey"], ["cream", "Cream"]], "value": "ginger" },
  "hat": { "name": "On its head", "kind": "choice", "options": [["none", "Nothing"], ["party", "Party hat"], ["crown", "Crown"], ["bow", "Bow"], ["wizard", "Wizard hat"], ["plant", "A plant"]], "value": "none" },
  "toy": { "name": "Its toy", "kind": "choice", "options": [["mouse", "Mouse"], ["yarn", "Ball of wool"], ["light", "Red light"]], "value": "mouse" },
  "window": { "name": "Outside", "kind": "choice", "options": [["night", "Night"], ["day", "Sunny day"], ["rain", "Rain"], ["space", "Space"]], "value": "night" },
  "wall": { "name": "Colour of the room", "kind": "colour", "value": "#5a3a66" },
  "hunger": { "name": "How fast it gets hungry", "kind": "range", "min": 0, "max": 10, "step": 1, "value": 4 },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
