---
paths:
  - "apps/server/**"
---
# The server

- Every route is listed in `apps/server/src/routes.ts` and is tailnet-only unless made public on purpose (A-03).
- Node only strips types here: no parameter properties or enums in the files it loads (`write.test.ts`).
- Files and copies are streamed, never read whole into memory: the container's memory is capped.
- Every download made on someone's behalf goes through `@boni/net`.
- What the apps ask every second or on every request is timed with the owner's volume before it ships (A-15).
