// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "time": 0, "level": "easy" },
  "normal": { "time": 12, "level": "normal" },
  "insane": { "time": 5, "level": "hard" }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "count": { "name": "Questions in a round", "kind": "range", "min": 3, "max": 24, "step": 1, "value": 10 },
  "time": { "name": "Seconds to answer (0: no hurry)", "kind": "range", "min": 0, "max": 30, "step": 1, "value": 12 },
  "level": { "name": "How hard", "kind": "choice", "options": [["easy", "Easy"], ["normal", "Normal"], ["hard", "Look-alikes"]], "value": "normal" },
  "way": { "name": "What is asked", "kind": "choice", "options": [["name", "See a flag, find its name"], ["flag", "Read a name, find its flag"]], "value": "name" },
  "wind": { "name": "Wind", "kind": "range", "min": 0, "max": 10, "step": 1, "value": 4 },
  "coat": { "name": "Your cat", "kind": "choice", "options": [["ginger", "Ginger"], ["night", "Night"], ["grey", "Grey"], ["cream", "Cream"]], "value": "ginger" },
  "sky": { "name": "Colour of the sky", "kind": "colour", "value": "#3c6fb5" },
  "own": { "name": "Your own questions", "kind": "list", "columns": ["Question", "Answer"], "max": 60, "value": [] },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
