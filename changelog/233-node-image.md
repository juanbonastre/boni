- The server is built on an exact Node image (24.24.0 now), so Node's and Alpine's security fixes arrive with a release; until
  now the server's machine went on with the image it had the first time. Each release looks whether there is a newer one
  and takes it in (task 233).

Needs:
- Nothing to do on the server's machine. It downloads that image the first time, so this update takes a little longer.
