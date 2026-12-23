---
name: clean-up
description: Make code simpler without changing what it does
---

1. Run the tests first, so you know they pass. If there are none for this part, say so, and add a few that pin down what it does now.
2. Look for: the same thing written twice, names that mislead, functions that do two jobs, code that nothing uses (search before you say so), conditions inside conditions.
3. One kind of change at a time, and run the tests after each.
4. Do not change what others can see: names that are exported, file formats, messages, addresses.
5. Do not add layers or options for later. Fewer lines and fewer ideas is the aim.
If you find a bug, report it apart. Do not mix a fix into a clean-up.
