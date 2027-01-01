- A test call («Ajustes → Avisos → Probar una llamada») is now kept for a week, to find out why Boni did not understand or was
  slow: its sound stays on the phone, and what it understood and how long it took goes to the server too. As it ends, the
  screen asks how it went. Below, in the same section, there is the list, to hear each one, say how it went, send its sound and delete it.
- The sound of a test call leaves the phone only with its own «Enviar». A connected assistant reads the rest with `call_trials`,
  and a sound that was sent with `call_trial_sound`. All of it deletes itself after 7 days. Real calls are never kept.

Needs:
- the server and the phone's app together for the list to reach the server; either one alone goes on as before.
