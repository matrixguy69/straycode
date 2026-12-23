---
name: review-code
description: Look for real problems in changes or files
---

Change nothing unless the user asks. Read the changes, then the code around them that they depend on.
Look for, in this order:
1. Wrong results: edges, empty values, off by one, forgotten cases, two things at the same time.
2. Lost or leaked data: errors that are swallowed, files left open, keys or passwords in code, input that ends up in a command, a query or a page.
3. What breaks for others: changed names, formats or defaults.
4. Missing tests for something that can go wrong.
For each finding: file and line, what goes wrong with which input, and the smallest fix. Check each one in the code before you report it.
Worst first, at most ten. Leave out matters of taste. If it is fine, say so in one sentence.
