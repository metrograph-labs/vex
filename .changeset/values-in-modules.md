---
"@mark1russell7/vex-compiler": patch
"@mark1russell7/vex-domains": patch
---

`emitModule` has the option `dispatch: "run"`. The module then finds the domain of each op from its value, as the interpreter does. Thus an op can give a list, a record or a value of each kind, and the schema can have the kind `any`. The default `dispatch: "print"` prints the same modules as before. A module can also copy the op `concat` of `TextDomain`.
