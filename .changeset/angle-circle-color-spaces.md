---
"@mark1russell7/vex-domains": minor
"@mark1russell7/vex-testkit": patch
---

The entry `@mark1russell7/vex-domains/structure` uses the types of `@mark1russell7/structures`. Its parts for angles and colors have names.

- `CIRCLE` is the group of the angles on the circle, with the tolerance `CIRCLE_TOLERANCE`. `TURN_TOLERANCE` bounds the add of floats on the circle.
- `Color.mix` has a third argument, the color space: `srgb` (the default), `srgb-linear` or `oklab`. The weights 0 and 1 give one of the two colors with no rounding. A mix of a color with itself gives the same color.
- `Angle.normalize` does not change an angle that is in the range from -π to π.
- The types `CodecStructure`, `OperationStructure`, `RingStructure`, `OrderStructure` and `MonadStructure` are not in the entry. Use `Codec`, `Magma`, `Ring`, `Order` and `Monad` of `@mark1russell7/structures/catalog`. This removal is the breaking change, so the version is MINOR.
