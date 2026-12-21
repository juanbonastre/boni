- The server's documents describe the deployment in which the server has its own network namespace: each entry on
  its own internal Docker network behind its node's sidecar, both sidecars named in `BONI_TRUSTED_PROXIES`
  (`docs/nucleo.md` 11, `docs/servidor.md`). Nothing in the apps or in the server's code changes.
