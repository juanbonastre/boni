---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.test.mjs"
  - "**/*.spec.ts"
---
# Tests

- `docs/agents/tests.md` says each test's kind, its pass and what checks it: read it before writing, moving or marking one
  (T-23).
- A test that bounds time reads its clock from `@boni/pace` (`clock()`, `cpu()`) and checks it with
  `under(ms, bound, kind)`; a package's vitest limits come from `timeouts()` (T-11).
