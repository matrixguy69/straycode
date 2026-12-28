// What can be changed beside the overlay. The app writes the values here.
window.KNOBS = {
  "screen": { "name": "What it shows", "kind": "choice", "options": [["live", "Camera frame and goal"], ["soon", "Starting soon"], ["brb", "Be right back"], ["end", "The end"]], "value": "live" },
  "name": { "name": "Your name", "kind": "text", "max": 20, "value": "nightowl" },
  "camera": { "name": "Camera frame", "kind": "choice", "options": [["bl", "Bottom left"], ["br", "Bottom right"], ["tl", "Top left"], ["tr", "Top right"], ["off", "No frame"]], "value": "bl" },
  "what": { "name": "Goal for", "kind": "text", "max": 24, "value": "New headset" },
  "goal": { "name": "Goal (0: no bar)", "kind": "range", "min": 0, "max": 500, "step": 5, "value": 50 },
  "have": { "name": "Reached so far", "kind": "range", "min": 0, "max": 500, "step": 1, "value": 32 },
  "minutes": { "name": "Minutes on the waiting screens", "kind": "range", "min": 0, "max": 30, "step": 1, "value": 5 },
  "colour": { "name": "Colour", "kind": "colour", "value": "#b58cff" }
};
