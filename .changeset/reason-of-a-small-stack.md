---
"@mark1russell7/vex-compiler": patch
---

A caller with too little of the call stack gets the true reason. The `reason` of `generate` and `tiered` was "the lowering threw an exception" for each overflow. It names the call stack, and a call with more stack can get code. A load that fills the stack no longer blames the page. `emitModule` and `emitSheetModule` give this reason and do not throw a `RangeError`.
