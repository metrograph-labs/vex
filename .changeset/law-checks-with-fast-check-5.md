---
"@mark1russell7/vex-testkit": minor
---

`checkLaws`, `assertLaws` and the `check` of a `LawProperty` give a promise. Await each call: `assertLaws` with no `await` passes when a law is false. The package uses fast-check 5, where each run is asynchronous, and it needs Node 22.12 or later for it.
