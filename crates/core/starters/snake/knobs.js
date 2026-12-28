// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "speed": 2, "stones": 0, "walls": false },
  "normal": { "speed": 4, "stones": 0, "walls": true },
  "insane": { "speed": 9, "stones": 8, "walls": true }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "speed": { "name": "Speed", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 4 },
  "hero": { "name": "Who you are", "kind": "choice", "options": [["snake", "Snake"], ["cat", "Long cat"], ["train", "Train"]], "value": "snake" },
  "colour": { "name": "Colour", "kind": "colour", "value": "#63c176" },
  "snack": { "name": "What you eat", "kind": "choice", "options": [["apple", "Apples"], ["fish", "Fish"], ["donut", "Donuts"]], "value": "apple" },
  "place": { "name": "Where", "kind": "choice", "options": [["garden", "Garden"], ["space", "Space"], ["beach", "Beach"]], "value": "garden" },
  "size": { "name": "Squares", "kind": "choice", "options": [["8", "Few"], ["11", "Normal"], ["16", "Many"]], "value": "11" },
  "stones": { "name": "Stones in the way", "kind": "range", "min": 0, "max": 12, "step": 1, "value": 0 },
  "walls": { "name": "Hard walls", "kind": "switch", "value": true },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
