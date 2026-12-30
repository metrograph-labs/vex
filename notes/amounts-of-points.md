# Two patches for the amounts with units

These patches change `QuantityDomain` of `@mark1russell7/vex-domains`. They wait for a release of `@mark1russell7/quantity`.

| Patch | Content | Release that it needs |
|---|---|---|
| `amounts-1-range.patch` | The range `^0.6.3`, a test that reads bad unit texts, and the errors of levels | 0.6.3, on npm since 2026-12-30 |
| `amounts-2-temperature.patch` | The rule of the absolute temperatures: no sum, no multiple, and a difference in `K` | The first release that refuses a sum of two absolute temperatures |

## Apply the patches

The first patch needs no new release, so it can go in alone. When the lockfile has other lines, add `--exclude=pnpm-lock.yaml` to `git apply`.

1. Look on npm for a release of `@mark1russell7/quantity` after 0.6.3 whose change log names absolute temperatures.
2. Start `git apply notes/amounts-1-range.patch`, then `git apply notes/amounts-2-temperature.patch`.
3. The second patch has the range `^0.7.0`. Put the number of the real release in the two `package.json` files and in the changeset.
4. Start `pnpm install`, then the tests of `packages/domains`. Three tests fail when the release does not have the rule.
5. Set the step of the changeset to `minor` with the second patch, because an error in place of a number is a breaking change.
6. Delete this file and the patches in the same pull request.
