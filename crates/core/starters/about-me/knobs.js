// The words and looks of the page. The app writes the values here.
window.KNOBS = {
  "name": { "name": "Your name", "kind": "text", "max": 24, "value": "Alex" },
  "line": { "name": "One line about you", "kind": "text", "max": 120, "value": "I make small games and drink too much hot chocolate." },
  "who": { "name": "Your picture", "kind": "choice", "options": [["cat", "Cat"], ["ghost", "Ghost"], ["robot", "Robot"], ["star", "Astronaut"], ["plant", "Plant"]], "value": "cat" },
  "look": { "name": "Style", "kind": "choice", "options": [["night", "Night"], ["day", "Day"], ["candy", "Candy"]], "value": "night" },
  "colour": { "name": "Your colour", "kind": "colour", "value": "#f4a254" },
  "air": { "name": "In the air", "kind": "choice", "options": [["stars", "Falling stars"], ["snow", "Snow"], ["hearts", "Hearts"], ["none", "Nothing"]], "value": "stars" },
  "things": { "name": "Things you like", "kind": "list", "columns": ["What", "Why"], "max": 12, "value": [
    ["Space snake", "My first game. The snake never hits a wall."],
    ["Rainy days", "Best weather for drawing."],
    ["My cat", "Sits on the keyboard when I work."]
  ] },
  "now": { "name": "What you do right now", "kind": "text", "max": 160, "value": "Learning to make things on a computer, one small thing a day." }
};
