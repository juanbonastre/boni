- When a provider refuses the account (no credit, the spending limit reached, a key it does not accept), another model
  you already evaluated answers, through another connection, instead of everything that uses it failing.
  - It says so: under the chat's answer, in the run («Modelos» in the Registro, «Lo que hizo» in an automation's step),
    under the row in Ajustes → Modelos and in the notice that something stopped working. Each says which model
    answered, in place of which, and why.
  - One you have not evaluated is never used, not even the server's. «Decisión» stays with Jev.
  - The chosen model is asked first every time, so it answers again as soon as its provider accepts the account.
  - Any other failure (no answer, an overloaded provider, a bad answer) fails as before.
Needs:
- Server: a store migration that adds one column to the journal of model calls.
