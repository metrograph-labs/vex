---
"@mark1russell7/vex-domains": patch
---

A bundle with one domain holds no domain that it does not use. Two copies of the package accept the values of each other.

- The build has one file for each module. A minified bundle with `ColorDomain` alone has 2,970 bytes. Before, it had more than 26,000 bytes, because a bundler kept each domain of the one shared file.
- Each class has a shared mark, and the test `is` of its domain reads the mark and not `instanceof`. Thus a program can load two copies, for example from two bundles.

The step is PATCH, because no export changes.
