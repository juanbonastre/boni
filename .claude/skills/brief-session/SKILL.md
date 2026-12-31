---
name: brief-session
description: Write the brief for a new session, or a thread of the Claude project, that builds one task of Boni's queue in its own worktree (what it reads, what it builds, what it must not touch, what done looks like). Use when a coordinating session or the project's coordinator starts or proposes a builder session or a thread.
---

# Briefing a builder session

The builder reads `AGENTS.md` and the `change-cycle` skill by itself: a brief does not repeat them. It gives the goal and
how the result will be judged, not the steps, and says only what the builder cannot find in the repository or in its
task's note.

## What the brief says

1. **The task:** its id, given by the coordinator with the id of any new rule (sessions that start together pick the
   same one), and its note, to be read first; the criterion of done, in the owner's terms, and what will be
   looked at to judge it (a screen, a test, a number).
2. **The scope:** what is its, and what is not (what waits for the owner's decision, what another session is changing).
   A later message says what changes; the rest stays as it was.
3. **The shared ground:** the other sessions running and the files they touch, any new repo-wide check one of them adds,
   and whether this batch already bumped the desktop versions.
4. **What bends a rule**, or a trap already known for that part, with where it is written.
5. **Where it runs and at what effort** (`AGENTS.md`, «How a session works»): the cloud, unless it needs the owner's
   machines. A task that loads the CPU on purpose holds the test queue for it (T-08).
6. **The report:** the task's note gets what was done, verified and not; the final message starts with «Pregunta para el
   coordinador: …» or «Sin preguntas», with the PR's link. Questions about order or timing go to the coordinator.

Give the reason behind a request when it is not obvious: a builder that knows why decides the small things well.

A brief is kept outside the owner's notes, so it copies nothing personal from the task's note. If the note cannot be read,
the thread stops and says so, never guesses it.
