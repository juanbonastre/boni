- Way of working: every design, and each phase of one, now says «Cuando falla»: what the person sees and what
  happens to the data at the limits, on errors, on a conflict, when empty and on the phone. Every pull request that
  changes a screen carries a table of eight things that can go wrong (the server refuses it, over a limit, no network,
  another tab changed it, reloaded halfway, Esc and Tab, Undo, mobile and English), each with the test that covers it
  or why it cannot happen, and the independent review checks each row. The check also counts new breaks of three
  accessibility rules and hand-made date arithmetic, and refuses any new one. Nothing changes in the apps; nothing to
  install.
