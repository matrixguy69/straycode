// Three moods, each a set of values for some of them.
window.MOODS = {
  "chill": { "speed": 2, "traffic": 2, "bends": 3, "bumps": 6 },
  "normal": { "speed": 4, "traffic": 4, "bends": 5, "bumps": 3 },
  "insane": { "speed": 9, "traffic": 8, "bends": 9, "bumps": 1 }
};
// What can be changed beside the game. The app writes the values here.
window.KNOBS = {
  "speed": { "name": "Speed", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 4 },
  "traffic": { "name": "Other cars", "kind": "range", "min": 0, "max": 10, "step": 1, "value": 4 },
  "bends": { "name": "Bends in the road", "kind": "range", "min": 0, "max": 10, "step": 1, "value": 5 },
  "bumps": { "name": "Bumps you survive", "kind": "range", "min": 1, "max": 9, "step": 1, "value": 3 },
  "car": { "name": "What you drive", "kind": "choice", "options": [["sporty", "Fast car"], ["van", "Camper van"], ["bed", "Flying bed"]], "value": "sporty" },
  "colour": { "name": "Colour", "kind": "colour", "value": "#f0637c" },
  "place": { "name": "Where", "kind": "choice", "options": [["city", "Big city"], ["forest", "Forest"], ["desert", "Desert"]], "value": "city" },
  "weather": { "name": "Weather", "kind": "choice", "options": [["clear", "Clear night"], ["rain", "Rain"], ["snow", "Snow"], ["fog", "Fog"]], "value": "clear" },
  "sound": { "name": "Sound", "kind": "switch", "value": false }
};
