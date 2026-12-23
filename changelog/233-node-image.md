- The server is built on an exact Node image (24.24.0 now), so Node's and Alpine's security fixes arrive with a release; until
  now the server's machine went on with the image it had the first time. `scripts/node-image.mjs` says when there is a
  newer one (task 233).

Needs:
- Nothing to do on the server's machine. It downloads that image the first time, so this update takes a little longer.
