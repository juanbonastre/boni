.DEFAULT_GOAL := help
.PHONY: help setup dev build check timed test map e2e bench-chrome bench-observations desktop package bench-electron \
	server e2e-boni boni-desktop package-boni e2e-boni-desktop e2e-calendar-desktop conciliacion walk

help: ## List available commands
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

setup: ## Install dependencies and the git hooks (T-14, T-15: no commit on main, none without a green make check)
	pnpm install
	node scripts/commit-rules.mjs install

dev: ## Start the UI dev server (http://localhost:5173)
	pnpm dev

build: ## Build the web UI
	pnpm build

# The e2e targets and the unit tests (timed ones among them, A-15) wait in one queue shared by every worktree, served
# in the order they came; the desktop ones run on a virtual screen, E2E_SCREEN=real on this one (scripts/queue.mjs,
# T-08, T-09). Playwright runs only through these targets (T-18); ARGS passes spec files or options to a single-suite one:
# make e2e-boni ARGS="e2e-boni/inbox.spec.ts -g Aceptar".
QUEUE := node scripts/queue.mjs --
SCREEN := node scripts/queue.mjs --screen --

# check's first and last lines record the tree it checked; a commit or push is let through only for a tree that passed
# (scripts/commit-rules.mjs, T-15). $$PPID is this make's pid, the same in both lines. It runs what answers in a
# couple of minutes (T-25): the lint, the type-check and every package's tests that run at once, with the tests of
# scripts/. The tests that bound a time (`make timed`) and the whole e2e suites run in CI on every pull request, each
# on machines of its own, and both are required to merge. A branch that changes documents only runs the lint and the
# tests that read documents (scripts/docs-tests.mjs).
check: ## Lint, type-check and the unit tests that run at once (documents only: lint and the tests that read them)
	@node scripts/commit-rules.mjs begin $$PPID
	pnpm lint
	@if [ "$$(node scripts/docs-tests.mjs branch)" = documents ]; then \
		echo "check: this branch changes documents only: the lint and the tests that read documents (T-25)"; \
		$(QUEUE) pnpm test:docs; \
	else \
		pnpm typecheck && $(QUEUE) pnpm test:fast; \
	fi
	@node scripts/commit-rules.mjs passed $$PPID

timed: ## The tests that bound a time, one at a time (T-12); CI runs them on every pull request (job `timed`)
	$(QUEUE) pnpm test:serial

map: ## Every package and app with what it is for; P=<path> lists its files (docs/principios.md T-02)
	@node scripts/map.mjs $(P)

rules: ## What is left of each phase of a design with numbered rules, and what does not hold (T-10)
	@node scripts/design-rules.mjs

conciliacion: ## Build the reconciliation's functions into the file the box runs (apps/server/src/money/conciliacion.gen.js)
	node --disable-warning=ExperimentalWarning apps/server/src/money/build.ts

e2e: ## Run Playwright tests (system Chrome): Boni Calendar, then Boni
	$(QUEUE) sh -c 'pnpm exec playwright test && pnpm exec playwright test -c playwright.boni.config.ts'

e2e-boni: ## Only Boni's Playwright tests (apps/boni-web)
	$(QUEUE) pnpm exec playwright test -c playwright.boni.config.ts $(ARGS)

walk: ## Presses everything in Boni at random and says what looks broken; SEED=<n> another walk, STEPS=<n> longer (docs/agents/live-round.md)
	$(QUEUE) env WALK_SEED=$(or $(SEED),1) WALK_STEPS=$(or $(STEPS),250) pnpm exec playwright test -c playwright.walk.config.ts

boni-desktop: ## Run Boni's desktop app (Electron) with the built web app
	pnpm --filter @boni/boni-web build
	pnpm --filter boni prepare-web
	pnpm --filter boni start

package-boni: ## Build Boni's desktop .deb into release/
	pnpm --filter @boni/boni-web build
	pnpm --filter boni dist

e2e-calendar-desktop: ## Boni Calendar's desktop app driven for real, its note peek included (virtual screen)
	$(SCREEN) sh -c 'pnpm --filter @boni/boni-web build && pnpm --filter @boni/calendar-web build && \
		node apps/calendar-desktop/scripts/copy-web.mjs && pnpm exec playwright test -c playwright.calendar-desktop.config.ts $(ARGS)'

e2e-boni-desktop: ## Boni's desktop app driven for real (virtual screen; E2E_SCREEN=real on this one)
	$(SCREEN) sh -c 'pnpm --filter @boni/boni-web build && pnpm --filter boni prepare-web && \
		pnpm exec playwright test -c playwright.boni-desktop.config.ts $(ARGS)'

# Only these builds have the invented calendar they measure (A-64); `make package` builds again, without it.
bench-chrome bench-electron: export BONI_TEST_PAGES = 1

bench-chrome: build ## Smoothness benchmark in a real Chrome window
	@(pnpm --filter @boni/calendar-web exec vite preview --port 4173 --strictPort >/dev/null 2>&1 & echo $$! > .preview.pid); sleep 3; \
	node bench/run-chrome.mjs; kill `cat .preview.pid`; rm -f .preview.pid

bench-observations: ## Where to keep observations: five invented years three ways under 512 MB (task 178; by hand)
	$(QUEUE) sh bench/observations/run.sh

desktop: build ## Run the desktop app (Electron) from the build
	pnpm --filter boni-calendar-desktop prepare-web
	pnpm --filter boni-calendar-desktop start

server: ## Run the server locally (BONI_DB, BONI_PORT, BONI_WEB: see apps/server/src/main.ts)
	pnpm --filter @boni/server start

package: build ## Build the .deb and AppImage into release/
	pnpm --filter boni-calendar-desktop dist

bench-electron: build ## Smoothness benchmark inside Electron (opens a window)
	pnpm --filter boni-calendar-desktop prepare-web
	BONI_START_QUERY="sample&bench=auto&now=2025-09-17T14:29&tz=Europe/Madrid" BONI_BENCH_OUT=bench/results/electron.json \
		pnpm --filter boni-calendar-desktop exec electron . --no-sandbox
