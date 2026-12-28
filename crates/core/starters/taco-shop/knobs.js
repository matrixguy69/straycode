// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "patience": 9, "rush": 2 },
  "normal": { "patience": 5, "rush": 4 },
  "insane": { "patience": 2, "rush": 8 }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "name": { "name": "Name of the shop", "kind": "text", "max": 18, "value": "Taco shop" },
  "theme": { "name": "What you sell", "kind": "choice", "options": [["taco", "Tacos"], ["ice", "Ice cream"], ["cake", "Cakes"], ["magic", "Magic potions"]], "value": "taco" },
  "patience": { "name": "How long guests wait", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 5 },
  "price": { "name": "Prices", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 3 },
  "rush": { "name": "How busy it is", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 4 },
  "colour": { "name": "Colour of the awning", "kind": "colour", "value": "#e2574f" },
  "cook": { "name": "Who cooks", "kind": "choice", "options": [["ginger", "Ginger cat"], ["night", "Night cat"], ["grey", "Grey cat"], ["cream", "Cream cat"]], "value": "ginger" },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
