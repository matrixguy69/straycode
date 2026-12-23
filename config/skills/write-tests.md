---
name: write-tests
description: Add tests that would really catch a mistake
---

1. Look at how the project tests now: which tool, where the files are, how they are named. Follow that. If there is none, use what the language brings along, and ask before adding a dependency.
2. List what the code promises: the usual case, the edges (empty, zero, one, very many, wrong kind), and what must fail.
3. Write one test for each promise, named after what it promises. Call the code from outside, as its users do, not its inner parts.
4. No test may depend on another, on the time of day, on the network or on a random value.
5. Run them. Then break the code on purpose in one place, see a test fail, and put it back.
If a test shows a real bug, tell the user instead of changing the test until it passes.
