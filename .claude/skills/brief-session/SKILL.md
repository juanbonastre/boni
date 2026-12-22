---
name: brief-session
description: Write the brief for a new session, or a thread of the Claude project, that builds one task of Boni's queue in its own worktree (what it reads, what it builds, what it must not touch, what done looks like). Use when a coordinating session or the project's coordinator starts or proposes a builder session or a thread.
---

# Briefing a builder session

Who builds what, on which model, and how many at once is `AGENTS.md`, «Sessions and models»; what a brief for a
known hard part must carry is item 9 of «How a change is made». The review's brief is the `conformance-review` skill.
A coordinating session never reads code: it briefs and checks results.

## What the brief says

1. The task: its id in the queue and its note, to be read first; the criterion of done, in the owner's terms.
2. What exists and what the change extends (T-05); for a known hard part (the clock, a sandbox, an editor engine, a
   scheduler, a migration), that it looks up how it is solved elsewhere first and says what it took in the PR.
   Its tests follow `docs/agents/tests.md` (T-23): name a rule of it when the task bends one.
3. The scope: what is its, and what is not (other sessions' files, the design docs others are editing, anything that
   waits for the owner's decision: left out, built around, and listed in its report).
4. The shared ground: the other sessions running and the files they touch (`docs/principios.md` and the design docs
   conflict: small edits), and any new repo-wide check one of them adds. The changelog line goes in a fragment
   (`changelog/`, T-20), never in `CHANGELOG.md`; `main` is merged into the branch only when GitHub reports the PR as
   conflicting, or when the coordinator says a new repo-wide check has landed that it must pass.
5. The cycle: the `change-cycle` skill; one PR with auto-merge and Auto-fix; the test queue is one (T-08); whether
   this batch already bumped the desktop versions. A task that changes a screen: its PR carries the table «What can
   go wrong», eight rows (T-27). A design, or a phase of one: its section carries «Cuando falla» with its five
   entries, before the phase's first PR (T-27, `docs/agents/conformance.md`).
6. The hard rules that bite here: no personal data or secrets, nothing on the owner's machines, no release or
   deploy, no evaluation with a real model.
7. The report: the task's note in Boni gets what was done, verified and not; the final message starts with
   «Pregunta para el coordinador: …» or «Sin preguntas», with the PR's link.

## A thread of the Claude project

The brief is the thread's first message, and says one thing more: where it runs (`docs/agents/project.md`).

- **Local** (the owner's computer, its own worktree) for anything that builds, runs the whole suites or pushes code.
  It reads the task's note through the owner's MCP server, so the brief names the task and does not copy it.
- **Cloud** for reading, research, a design proposal, a change of documents only, the conformance review. It cannot
  reach the task's note: the brief carries the criterion of done and what the thread needs, with nothing personal
  (the brief is kept outside the owner's notes). It is told to stop and say what is missing, never to guess it.

## Mistakes already made

- One session building a task on the largest model spent 40 % of the week's quota (2026-11-11): one session per
  task, sized model, never a big one resumed after an hour's pause.
- Five sessions at once took most of a five-hour window in half an hour (2026-11-17): read the plan's usage before
  starting one.
- Two green PRs left `main` red (2026-11-15): each session was not told of the other's new check.
- A session that loaded the CPU on purpose made another's timed tests fail (2026-11-13): a brief with a load test
  says to hold the test queue for it (T-08).
- Questions about order or timing go to the coordinator by message, never to the owner on a card.
