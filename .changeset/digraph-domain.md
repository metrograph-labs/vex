---
"@mark1russell7/vex-domains": patch
"@mark1russell7/vex-mcp": patch
---

The new domain `DigraphDomain` runs a depth-first search and the A* search over a directed graph as plain data. `depthFirst(g, part)` gives the order, the finish order, the parents or the back arcs. `aStar(g, start, goal, estimates)` gives the arcs of the cheapest path. The specification fixes the order of ties, and a standalone module can copy the ops. The tools of `vex-mcp` accept the name `DigraphDomain`.

PATCH before 1.0.0: a new export and a new accepted name, with no change to the other exports.
