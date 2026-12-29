# Craeftware core. Do not edit (CLAUDE.md).
# Build from the project folder:  docker build -f core/Dockerfile -t my-client .
# Run:  docker run --env-file .env -p 4100:4100 -v my-client-uploads:/app/uploads my-client

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY core/vendor core/vendor
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY core core
COPY custom custom
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
# read while running: the client's identity (brand.json) and files (assets/)
COPY --from=build /app/custom custom
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:${PORT:-4100}/api/health || exit 1
CMD ["node", "dist/core/server.js"]
