---
"@mark1russell7/vex": minor
"@mark1russell7/vex-domains": minor
"@mark1russell7/vex-testkit": minor
"@mark1russell7/vex-compiler": minor
"@mark1russell7/vex-mcp": patch
---

A run can have a limit of work. The option `maxWork` of `evaluate`, of `run` of a program and of a plan of the kernel sets the most points of the run. One point is one application of a body, for example a call, a target of an axis or a step of `iterate`. A row of a round of `fix` and an item of `fill` are one point too. A run that needs more points gives the new code `#WORK!` of the new kind `work`, and `ifError` does not hide it. The result of a run with the option has the field `work`, so `maxWork: Infinity` measures a program. A run without the option has no limit, as before.

MINOR: `ErrorCode` and `ErrorKind` have a new member. A `switch` or a record over each code needs a new case.
