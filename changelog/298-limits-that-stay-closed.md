- **A limit no longer opens by itself when its column changes** («Partes con otro nivel», what the models see of a
  collection). If the column a rule asks for is deleted, made another kind, or loses the option the rule asks for, a rule
  that hid some items now hides them all, and one that opened some opens none, until you change that condition or remove the
  rule. The list of rules says so under each one. Before, the rule stopped matching in silence and the models could read
  those items.
  - «Deshacer» of the change, or the column out of the trash, and the rule works as before. Making the column of its first
    kind again by hand, or the option again with the same name, does not: the items no longer hold what they held.
  - A rule that asks for «no está vacía» closes too when an option some item had is taken out of the column's list.
  - All of this holds for the limits of «Partes…» in Ajustes → Privacidad too; a column in the trash counts as deleted.
- «Cambiar tipo» is also in the menu of a column that links to other items, and works while the column is empty. With links
  in it, it says to empty it first. Before, the server refused it even when it was empty.

Needs:
- The server first: it adds a column to each account's store and fills it when it opens.
- Going back to an earlier server keeps the rules, but while it runs they stop matching as before when a column changes.
