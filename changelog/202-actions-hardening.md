- CI: every GitHub action the workflows use is pinned to a fixed commit instead of a tag that can move, and each
  workflow's token can only read the code; the Android releases are published by a job of their own, the only one
  allowed to write to the repository. Nothing changes in the apps; nothing to install.
