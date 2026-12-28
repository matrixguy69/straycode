window.KNOBS = {
  "title": { "name": "Name", "kind": "text", "max": 40, "value": "Planet quiz" },
  "count": { "name": "Questions in a round", "kind": "range", "min": 3, "max": 20, "step": 1, "value": 10 },
  "scene": { "name": "Place", "kind": "choice", "options": [["space", "Space"], ["night", "Night"]], "value": "space" },
  "questions": { "name": "Questions", "kind": "list", "columns": ["Question", "Right answer", "Wrong 1", "Wrong 2", "Wrong 3"], "max": 60, "value": [
    ["Which planet has the most mass?", "Jupiter", "Saturn", "Earth", "Neptune"],
    ["Which planet is closest to the Sun?", "Mercury", "Venus", "Mars", "Earth"]
  ] }
};
