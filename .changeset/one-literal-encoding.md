---
"@mark1russell7/vex": minor
---

A document of Vex has the encoding of coeval for its literals (DOC.LITERAL), so each language of the family reads them. `-0`, `NaN` and the infinities are `ext.number`, and a value of a domain is `ext.domain`. A list or a record with such a value is the construct `list` or `record`. `TERM_KINDS` and `VEX_WORLD` have the kind `list`.

This is a change of the format. An older version of Vex does not read a new document with such a literal. `fromDocument` still reads the old forms with the key `$vex` (DOC.LITERAL.OLD). `serialize`, `parse` and the data of the MCP tools do not change. `toDocument` gives `#VALUE!` for an extension with the kind `number` or `domain` (DOC.EXT.LITERAL).
