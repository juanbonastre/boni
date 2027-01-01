- A new section, «Ajustes → Conexiones», adds a service that answers by API without touching any code: its address, its
  key if it asks for one, «Consultar» to see what it brings, which column each datum goes to, and how often. «Crear» makes
  the table and an ordinary automation that fills it, which opens in the editor like any other.
- A key is for one website only. Boni keeps it encrypted, sends it nowhere else and never shows it again; it can be changed
  or deleted in the same section, and a «Consultar una web» step can use it too.
- «Crear o modificar» no longer writes a row that is already as it would leave it, and an automation that saves many rows
  does not hold the server while it does.
