---
paths:
  - "apps/boni-android/**"
  - "apps/boni-desktop/**"
  - "apps/calendar-android/**"
  - "apps/calendar-desktop/**"
---
# The desktop and Android apps

- Boni Android's `Net.kt` (`Paths.apiRequest`) and Boni desktop's `paths.cjs` allow the same paths: a new API the app
  uses goes into both.
- The names in `AGENTS.md`'s last rules (packages, `applicationId`, `android.yml`, stores) keep installed apps updating:
  the workflow's run number plus a repository variable is the versionCode (A-50).
- An app must work with the server that is installed now: its APK is published at the merge, before the server's update.
