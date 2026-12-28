// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "time": 0, "way": "flip" },
  "normal": { "time": 0, "way": "choose" },
  "insane": { "time": 15, "way": "type" }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "cards": { "name": "Questions", "kind": "list", "columns": ["Question", "Answer", "Wrong answers"], "max": 60, "value": [
    ["What do plants take in from the air?", "Carbon dioxide", "Oxygen, Sunlight, Sugar"],
    ["What is the capital of Japan?", "Tokyo", "Seoul, Beijing, Bangkok"],
    ["How many sides does a hexagon have?", "Six", "Five, Eight, Four"],
    ["Who wrote Romeo and Juliet?", "William Shakespeare", "Charles Dickens, Jane Austen, Mark Twain"],
    ["Which planet is closest to the sun?", "Mercury", "Venus, Mars, Jupiter"],
    ["What is 7 x 8?", "56", "54, 63, 48"],
    ["Which animal is the largest on Earth?", "Blue whale", "Elephant, Giraffe, Great white shark"],
    ["What is H2O?", "Water", "Salt, Air, Sugar"]
  ] },
  "title": { "name": "Name of the quiz", "kind": "text", "max": 24, "value": "School quiz" },
  "way": { "name": "How you answer", "kind": "choice", "options": [["choose", "Choose one"], ["type", "Type it"], ["flip", "Flip cards"]], "value": "choose" },
  "time": { "name": "Seconds to answer (0: no hurry)", "kind": "range", "min": 0, "max": 60, "step": 5, "value": 0 },
  "again": { "name": "Ask wrong ones again", "kind": "switch", "value": true },
  "coat": { "name": "Your cat", "kind": "choice", "options": [["ginger", "Ginger"], ["night", "Night"], ["grey", "Grey"], ["cream", "Cream"]], "value": "ginger" },
  "colour": { "name": "Colour", "kind": "colour", "value": "#4a8f8c" },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
