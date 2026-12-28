// What can be changed beside the page. The app writes the values here.
window.KNOBS = {
  "title": { "name": "Subject", "kind": "text", "max": 30, "value": "Maths" },
  "marks": { "name": "Marks so far", "kind": "list", "columns": ["What", "Weight", "Mark"], "max": 40, "value": [
    ["Test 1", "2", "78"],
    ["Test 2", "2", "85"],
    ["Homework", "1", "92"]
  ] },
  "scale": { "name": "How you are graded", "kind": "choice", "options": [["letters", "A to F"], ["percent", "Percent"], ["low", "1 to 6, 1 is best"], ["high", "1 to 6, 6 is best"], ["points", "0 to 15 points"]], "value": "letters" },
  "aim": { "name": "What you aim for", "kind": "choice", "options": [["top", "The top grade"], ["second", "One below the top"], ["third", "Two below the top"], ["pass", "Just pass"]], "value": "second" },
  "last": { "name": "Last test counts (%)", "kind": "range", "min": 5, "max": 100, "step": 5, "value": 30 },
  "round": { "name": "Grades get rounded up", "kind": "switch", "value": true },
  "colour": { "name": "Colour", "kind": "colour", "value": "#ffc774" },
  "coat": { "name": "The cat", "kind": "choice", "options": [["ginger", "Ginger"], ["night", "Night"], ["grey", "Grey"], ["cream", "Cream"]], "value": "ginger" }
};
