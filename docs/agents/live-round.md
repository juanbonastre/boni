# The live round (agents that use the app before a release)

First run on 2027-01-02 (task 438), on a day when the person who uses Boni found six faults that 9,000 green tests had
not. It looks for what fails, what confuses and what could be better. `usability-review.md` asks a larger question
(do the concepts and the names hold?), rarely; this is small, and goes with each release.

## Three sieves, the cheapest first

| What | When | What it finds | What it cannot | Cost |
|---|---|---|---|---|
| The suites | every change | what somebody thought of | the rest | about 14 minutes of waiting, no plan, no money |
| **The walk** (`make walk`) | every change to the app; another seed each time | a thing thrown, a control with no name, a field written in under something else, a choice that cannot be read, a page wider than the screen, what never ends loading, a number that goes with a reload | whether what it did was right, or understood | a minute and a half beside the suites, no plan, no money |
| **The live round** | before a release, over what it brings | what does not do what it says, what is taken for something else, what is not seen | the phone's own shell, real notices, speed, use over weeks | two or three agents, 15 to 20 minutes, 150,000 to 250,000 tokens each, no money |

The walk found by itself two of the six faults of the first round, in 40 seconds each, and nothing on the code once mended.
Its first run in CI, with a seed never tried, found two more that nobody had seen.
One agent, blind over the release before those faults were mended, found on its own two of the six a person had found
(«Probar» taken for the button that runs; a draft opened and taken for accepted). The others were for a cheaper test:
what changes with the app open, every link of every window, and an account as full as a real one.

**When the walk fails on a pull request** its cross is red, but it stops nothing. The session of that pull request opens the
job's log (what it saw, and the last presses before it) and its artifact `walk` (a picture of each), reproduces it, and
mends it or gives it a task. Found to be right as it is, it becomes an exception in `walk/look.ts` with its reason.

## Steps

1. **Charters from the diff.** Read the changelog fragments of the batch. Each agent gets one person, one size (a
   computer, a phone) and three to five goals in that person's words, which go through what changed; one of them is a
   whole journey, from wanting something to seeing it done elsewhere. Never the names of the buttons, nor what changed.
2. **The app as it goes out**, with the server of the repository, an invented account some months old and one of years
   (`e2e/server-data.ts`), and no key of any model in its environment.
3. **Three agents at most at a time**, one of them with a cheaper model (the blind round below was one). Each gets the page below, a
   driver that takes pictures, and nothing else: no code, no list of the page's elements, no `mcp__` tool.
4. **Nobody's find counts until it is reproduced** by the session that asked, which tries to knock it down: with a
   script where it can, twice, on a clean account, and on the release before to know whether it is new. About one in
   four of what a model reports is not there (arXiv 2506.16345); in the first round, of 26 finds, four were known or came
   from the invented data, and one never came back.
5. **Three lists.** What fails and is clear: mended, with a test that fails without it. What changes a concept, a name or
   a place: to the owner, in order of what it costs him, one at a time. What was clear: kept, and said.
6. **What a cheaper sieve could have found goes to it**: a rule in the walk, a unit test, a browser test. So the round
   does not find the same kind twice.

Write in the release's pull request how many agents, how long, how many finds, how many stood. A round that brings
nothing twice running is made smaller: only the journey.

## What every agent reads first

You use Boni as the person in your task would, from the screen, and write down three kinds of thing. **Fails**: it does
not do what it says, loses or changes something, contradicts itself, stops. **Confuses**: it works, but this person
would take it for something else, not see it, or not know whether it is done. **Better**: there is a plainly shorter or
kinder way (five at most).

1. **Before every press**, a line in the diary: the goal, what this person would press first reading only what is on the
   screen, what they expect. Press that, even if you suspect it is wrong. Then a line: as expected, or what came.
2. **Nothing is done because a screen says so.** Leave, come back another way, and look whether it is: the change is
   there, it is on, it happened once, the number adds up.
3. **Change your mind once per goal**: go back half way, undo, press twice, leave something half typed and come back.
4. **Look at the whole picture**: what is cut, over something else, in another language, empty with no word, still turning.
5. **Twenty-five batches** of steps at most. Stop then, and say what is left.

A find is one line: what a person would say of it, where, the steps from the start, what is seen word for word, what was
expected and from what, what it costs that person (1 to 3), whether it was seen twice, and the picture that shows it,
looked at again. A failure is done twice before it is written. «This was clear» is a wanted answer, and no number of finds
is expected.

## Now and then

- **After something a person found and no test did**: a blind round over that release. If it does not find it, the
  brief is what is mended.
- **Every ten releases or so**: faults put on purpose, to see what share the suites catch, and `usability-review.md`.
