# The box that answers the chat with the owner's own Claude plan (docs/suscripciones.md, D-126). From the repository root:
#   docker build -f apps/subscription/Dockerfile -t boni-subscription .
# It runs Claude Code, Anthropic's program, unmodified, by its exact version (cli/package-lock.json). The owner signs in
# to it, inside, with Anthropic's own sign-in: `docker exec -it <container> claude auth login`. Run it with a read-only
# root, no capabilities, its memory bounded, a network of its own (it needs the internet and none of the other
# containers), and two volumes: the folder of its socket, shared with Boni's server, and /config, which nobody else has.
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
RUN corepack enable && apk add --no-cache tini
WORKDIR /app
COPY . .
# Only the box and what it needs: no server, no web, no development tools.
RUN pnpm install --frozen-lockfile --prod --filter "@boni/subscription-runner..." \
  && rm -rf /root/.cache /root/.local/share/pnpm
# Its own program for this machine and nothing run while installing; the other platforms' are not downloaded.
RUN cd apps/subscription/cli && npm ci --ignore-scripts --no-audit --no-fund \
  && ln -s "$(ls -d "$PWD"/node_modules/@anthropic-ai/claude-code-linux-*-musl/claude)" /usr/local/bin/claude \
  && claude --version && rm -rf /root/.npm /root/.claude*
ENV NODE_ENV=production \
    CLAUDE_CONFIG_DIR=/config \
    BONI_SUBSCRIPTION_SOCKET=/run/boni-subscription/subscription.sock
RUN mkdir -p /run/boni-subscription /config && chown node:node /run/boni-subscription /config && chmod 700 /config
USER node
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "apps/subscription/src/main.ts"]
