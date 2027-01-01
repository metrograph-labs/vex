---
"@mark1russell7/vex-domains": patch
---

Each op of a 2D vector has one definition. `Vec2Domain`, `XYDomain`, the methods of `Vec2` and the form of a vector in a module take each op from one table. The table has the function, the laws, the identity and the kinds. The methods of `Vec2` had a second copy of the arithmetic. The two domains each had a copy of the laws and the kinds.

Each result has the same bits as before. `normalize` of a zero vector, and `lerp` with the weight 0 or 1, give a new vector with the same components.

The domains of angles, colors, dates and texts do not change. No domain comes from type definitions outside this repository yet: each domain still states its ops in its own table.

The step is PATCH, because no export changes.
