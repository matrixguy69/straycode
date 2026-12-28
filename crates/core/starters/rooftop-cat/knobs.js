// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "speed": 2, "gaps": 2, "things": 1, "lives": 6 },
  "normal": { "speed": 4, "gaps": 4, "things": 3, "lives": 3 },
  "insane": { "speed": 8, "gaps": 7, "things": 7, "lives": 2 }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "speed": { "name": "Speed", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 4 },
  "gaps": { "name": "Gaps between roofs", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 4 },
  "jump": { "name": "Jump height", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 5 },
  "things": { "name": "Things in the way", "kind": "range", "min": 0, "max": 10, "step": 1, "value": 3 },
  "lives": { "name": "Lives", "kind": "range", "min": 1, "max": 9, "step": 1, "value": 3 },
  "hero": { "name": "Who runs", "kind": "choice", "options": [["ginger", "Ginger cat"], ["night", "Night cat"], ["cream", "Cream cat"], ["dog", "Dog"], ["frog", "Frog"]], "value": "ginger" },
  "weather": { "name": "Weather", "kind": "choice", "options": [["clear", "Clear night"], ["rain", "Rain"], ["snow", "Snow"], ["wind", "Leaves"]], "value": "clear" },
  "roofs": { "name": "Colour of the roofs", "kind": "colour", "value": "#7a5cc4" },
  "twice": { "name": "Jump again in the air", "kind": "switch", "value": true },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
