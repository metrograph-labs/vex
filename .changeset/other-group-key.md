---
---

The limits of the compiler gate for a CPU model with no row come from the group key of `rigor-bench`. They take the rule with the fewest false fails on held-out CPU models: the spread between the models together with the spread within one model. The derivation prints the smallest regression that each row catches. The core and the compiler gate write their verdict to `GATE_VERDICT_FILE`.
