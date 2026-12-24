- **An assistant's token opens only the assistants' door.** A token made with `--scope` was held to it in Boni's tools for
  assistants, but the server's other routes took it for one of your devices: they gave it every collection, private ones too.
  Now it is good for the tools (`/api/mcp`) and nothing else. Boni, its apps and its scripts never used one elsewhere; a
  script of yours that does now gets a 403 (`mcp-only`) and needs a session of its own.
