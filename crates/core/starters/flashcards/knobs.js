// What can be changed beside the page. The app writes the values here.
window.KNOBS = {
  "title": { "name": "Name of the deck", "kind": "text", "max": 30, "value": "Biology: the cell" },
  "cards": { "name": "Cards", "kind": "list", "columns": ["Front", "Back"], "max": 100, "value": [
    ["Nucleus", "Holds the DNA and controls the cell"],
    ["Mitochondria", "Release energy from food by respiration"],
    ["Ribosome", "Builds proteins"],
    ["Cell membrane", "Controls what goes in and out"],
    ["Chloroplast", "Where photosynthesis happens, in plants"],
    ["Cell wall", "Stiff outer layer of cellulose, in plants"],
    ["Vacuole", "A space filled with cell sap"],
    ["Cytoplasm", "The jelly where most reactions happen"]
  ] },
  "side": { "name": "Which side first", "kind": "choice", "options": [["front", "Front"], ["back", "Back"], ["mixed", "Mixed"]], "value": "front" },
  "shuffle": { "name": "Shuffle the cards", "kind": "switch", "value": true },
  "repeat": { "name": "Missed cards come back", "kind": "switch", "value": true },
  "colour": { "name": "Colour", "kind": "colour", "value": "#79aef5" },
  "coat": { "name": "The cat", "kind": "choice", "options": [["ginger", "Ginger"], ["night", "Night"], ["grey", "Grey"], ["cream", "Cream"]], "value": "ginger" },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
