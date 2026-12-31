# Is what comes from outside safe? (the review of everything the repository takes from others)

First run on 2026-12-30 (task 376). It answers one question: did anything malicious, or able to become so, enter by a
package, an image, an action, a binary, or a text that an assistant obeys? It is not a review of the project's own code
for security faults; that is the `security-review` of a change.

## When

- **Whole:** when he asks, when a wave of attacks on packages or on assistants is in the news, and before the software
  is offered to anyone else.
- **Only what changed** since the last reviewed commit: a pull request that brings a package from a new author, a
  model, a voice or a binary, and a release whose batch did. A diff that touches no lockfile, image, workflow, build
  file or file an assistant obeys ends the review in minutes.
- Day to day no review is needed: what a check can hold, a check holds (step 5).

## Steps

1. **Write down the commit and the doors.** One line per way in, and nothing is skipped in silence: packages of each
   ecosystem, build plugins, container images, CI actions, whatever is downloaded outside a package manager, what an
   assistant obeys on opening the repository (instructions, skills, agents, rules, hooks, tool settings), who wrote
   commits, pull requests and comments, the addresses the code talks to, secrets in the whole history, and how a version
   reaches a device.
2. **Check each door against its first source, by script.** For a package: it exists under that exact name, its hash is
   the registry's, the version is not in a public list of malware (OSV, the whole list of the ecosystem downloaded that
   day), and what it runs when installed. For an action or an image: the pinned hash is the one of the version it says.
   For a binary: official site, exact version, hash in the repository. For a text: read it, and look for characters
   nobody sees.
3. **Look at the open pull requests too**, at their current head: they are the next to enter.
4. **For each warning, say whether it can be reached here**, and how. Mend what is small in one pull request. What
   changes CI, the repository's settings or a key goes to the owner, each with what it protects from.
5. **Turn what was checked by hand into a check** that runs on every change, with one planted fault per rule to prove
   that it refuses it.
6. **Report** in the task's note: what was looked at with its numbers, what was mended, what waits, what was not
   covered. A weakness still open is written there, never in this repository, its pull requests or its commits.

## Who

One session does it all, at high effort. No group of agents: the work is scripts against public lists, and one reader
keeps the count of what is left. One agent that did not write the new check reviews it; the first time it found gaps.

## What makes the result worth believing

- **A count against a count.** «None is malware» says of how many, and how many there are. A script that reads only the
  first of the lockfile's two documents sees 15 of 488 packages, and its answer looks just as clean.
- **The search finds what is known to be there.** The search for secrets has to return the invented ones of the tests;
  one that returns nothing has not shown that it looks.
- **The source is the first one and of that day**, never a model's memory of whether a package is good.
- **«Nothing found» comes with its limits**, in the same paragraph.

## Cost and limits

The first review took one session about half an hour, small fixes included. The lists and the registries are free and
need no account.

It does not see an attack nobody has reported yet, the project's own code line by line (dangerous patterns are
searched), the machines where the software runs, nor the settings of the accounts that can publish.
