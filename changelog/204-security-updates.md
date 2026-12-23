- Both desktop apps run on Electron 44.9.1, which stops trusting a set of compromised certificates. The tools that
  build, test and package the apps move to the versions that close their known security problems too (Vite, happy-dom,
  node-tar, cross-spawn, undici, ws and others). Nothing else in the apps changes.
