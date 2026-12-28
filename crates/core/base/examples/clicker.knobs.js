window.KNOBS = {
  "title": { "name": "Name of the shop", "kind": "text", "max": 24, "value": "Cookie stand" },
  "what": { "name": "What you bake", "kind": "choice", "options": [["🍪", "Cookies"], ["🥨", "Pretzels"]], "value": "🍪" },
  "goal": { "name": "Goal", "kind": "range", "min": 100, "max": 5000, "step": 100, "value": 1000 },
  "price": { "name": "Prices", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 3 },
  "scene": { "name": "Place", "kind": "choice", "options": [["room", "Kitchen"], ["candy", "Candy land"]], "value": "room" }
};
