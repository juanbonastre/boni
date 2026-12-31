# Would a person understand it? (the usability review, made with agents)

First run on 2026-12-30 (task 375). It looks for what a person would misread, not find or take for something else: the
concepts, their names, where things are, and what happens when the data grows. It hunts no bugs and proposes no
features.

## When

- He asks, or says that he does not understand a part.
- Before a batch that moves or renames several places, or after several features have entered one by one.
- Not for one screen in doubt: that is a mockup or a fresh look at the screen (`AGENTS.md`).

## The rounds

Each round is one way of looking, with its own question. Use the ones that answer yours; a new way is a new row.

| Way of looking | The question it answers | Evaluators, one job each | State |
|---|---|---|---|
| Experts and new people over the screens | What confuses, and why | six: heuristics on each app (2), a new person's walkthrough on each app (2), the concepts and their hierarchy (1), the same thing compared between apps and sizes (1) | ran 2026-12-30 |
| People looking for things in a menu of words | Where each thing is looked for, and whether new names and places do better than today's | nine simulated people of three models, 24 goals each, over two written trees (today's and the proposal), with no screen | ran 2026-12-30: 162 of 207 right with today's, 176 with the proposal, which was worse for one name |
| People using the app for a purpose | What stops somebody who is doing something: a first day, a phone, an afternoon of writing | three, one person and one list of goals each, in the running app | ran 2026-12-30: it found the faults that the other two ways did not |

## Steps

1. **Write the question and what is already decided.** A remedy that breaks a decision is useless, so the brief lists
   the decisions, and what is only an artefact of the test.
2. **Prepare the app with invented data**, twice: an account of some months and one of years (dozens of collections and
   calendars). 58 of the 103 findings of the first run grow with the data. No state that a real account would not have.
3. **Brief each evaluator with one common page and its own role.** The common page has the limits below, the shape of a
   finding (what is seen, word for word; what a person expects and from what; what happens; severity 1 to 4; the cause; the
   smallest remedy; the screenshot) and that «this part is clear» is a wanted answer.
4. **Join the findings into claims**: one per cause, not per screen, each written so that it can be false.
5. **Refute.** Other agents, who did not find them, get the claims with no severity and try to knock each one down on
   the screen: confirmed, narrowed, refuted or not reproduced, with a screenshot of their own.
6. **Look for the few causes under what survives**, and propose them in order: removing or joining before renaming,
   renaming before adding. A help text is never the remedy.
7. **Report to the owner** in one page: each cause with today's screen and how it would be, one example each. What mends
   a fault without moving anything is built in one pull request; what changes a name, a concept or a place is his choice,
   told one at a time.

## What makes the result worth believing

- **Only the screen.** An evaluator opens no code, document or list of the page's elements: one who knows how it is
  built finds everything. It writes what it expects before each click, and reaching the goal proves nothing.
- **No finding without a screenshot looked at again**, with the exact words on it. Models report problems that are not
  there; in one published study with experts to compare with, about a quarter of them (arXiv 2506.16345).
- **Nobody reads another evaluator's findings**, and nobody is asked for a number of them: they would converge, or invent.
- **Planted false claims.** Some of what the refuters get is invented, and they are told that it may be. When a planted
  one is confirmed, that refuter's claims go to another. First run: 103 findings, 46 claims, of them 31 confirmed, 10
  narrowed and 5 refuted, the 4 planted ones among these.
- **What only a person can say is marked as such.** Simulated people are not users: the report ends with a few short
  questions for the owner.

## Cost and limits

- Three evaluators at a time: six at once, beside the other sessions, emptied the plan's five-hour limit and
  everything waited for three hours. Eight agents in all, of about 55 batches of steps at most.
- The words alone cost about 60,000 tokens a session, and the running app about 190,000: try names and places with the
  first, and keep the second for whether things work.
- An evaluator gets the driver and reads pictures, nothing else: no tool that writes to the owner, to the repository or to
  his notes. One with more tools sent him a test message, so every
  brief forbids the `mcp__` tools by that name.
- The browser is driven through `make` (T-18), here too.
- The driver, the data, the briefs, the findings and the verdicts stay out of the repository, in the project's files
  (`usabilidad/`), to be used again.
- It does not see: gestures, real notices and widgets, speed, use over weeks, nor whether he likes it. The first round
  left out the empty account and most of the phone.
