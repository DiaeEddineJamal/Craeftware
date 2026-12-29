# Build from the repository root:  docker build -f examples/starter/Dockerfile -t craeftware-starter .
# Run:  docker run --env-file examples/starter/.env -p 4100:4100 -v starter-uploads:/repo/examples/starter/uploads craeftware-starter

FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/api/package.json packages/api/
COPY packages/admin/package.json packages/admin/
COPY examples/starter/package.json examples/starter/
# the back office is built here (Vite); only its static files go into the image
RUN npm ci --workspace @craeftware/starter --workspace @craeftware/admin --include-workspace-root
COPY packages/schema packages/schema
COPY packages/api packages/api
COPY packages/admin packages/admin
COPY examples/starter examples/starter
RUN npx tsc -b examples/starter \
 && npm run build -w @craeftware/admin \
 && npm prune --omit=dev --workspace @craeftware/starter --include-workspace-root

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/package.json ./
COPY --from=build /repo/node_modules node_modules
COPY --from=build /repo/packages/schema/package.json packages/schema/
COPY --from=build /repo/packages/schema/dist packages/schema/dist
COPY --from=build /repo/packages/api/package.json packages/api/
COPY --from=build /repo/packages/api/dist packages/api/dist
COPY --from=build /repo/packages/admin/package.json /repo/packages/admin/server.js packages/admin/
COPY --from=build /repo/packages/admin/dist packages/admin/dist
COPY --from=build /repo/examples/starter/package.json examples/starter/
COPY --from=build /repo/examples/starter/dist examples/starter/dist
WORKDIR /repo/examples/starter
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:${PORT:-4100}/api/health || exit 1
CMD ["node", "dist/server.js"]
