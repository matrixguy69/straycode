---
name: fix-bug
description: Find the cause of a bug before changing code
---

1. Say in one sentence what happens and what should happen. If the user gave an error message, search for its exact words.
2. Make it happen: run the test, command or input that shows it. If there is none, write a small failing test first when the project has tests.
3. Follow the wrong value back to where it is first wrong. Read that code before guessing. If two causes are possible, find the check that tells them apart.
4. Change the cause, not the symptom. Do not hide it with a try/catch, a default value or a longer wait.
5. Look for the same mistake elsewhere in the project and say where you found it.
6. Run the check from step 2 again, then the other tests.
In the answer: what was wrong, why, what you changed, and how it was checked.
