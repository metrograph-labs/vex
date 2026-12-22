---
"@mark1russell7/vex": patch
"@mark1russell7/vex-domains": patch
"@mark1russell7/vex-mcp": patch
---

`slopeOf(expr, { vars, fields, domains, fns })` gives the derivative of a program as a second program. The options name the inputs that move, and the host can give a value with its own slope. The ops of `NumDomain` have their partial derivatives in the new optional property `slopes`, and a function of the host can state it too. A part without a rule gives a reason, not a wrong slope. The new tool `vex_slope` gives the same program as JSON.

PATCH before 1.0.0: a new export, a new optional property and a new tool, with no change to the other exports.
