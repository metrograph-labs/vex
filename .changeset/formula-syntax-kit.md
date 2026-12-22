---
"@vex/formula": patch
"@vex/sheet-app": patch
---

The formula language is a profile of the syntax kit of coeval, and its own tokenizer and parser are gone. Each valid formula gives the same expression. The words `WHERE` and `UNTIL` need brackets as the name of a column. The errors of a text that is not a formula have other words, at the same place. A formula can nest 500 levels, with one level for each operator of a chain.
