# Craeftware core. Do not edit (CLAUDE.md).
# Build from the project folder:  docker build -f core/Dockerfile -t my-client .
# Run:  docker run --env-file .env -p 4100:4100 -v my-client-uploads:/app/uploads my-client
# The modules run on Spring Boot (dist/spring/app.jar), started by the Node server.

FROM eclipse-temurin:25-jdk AS spring
WORKDIR /app
# the whole core and custom/: core/modules may be absent in a checkout (a project with no module)
COPY core core
COPY custom custom
RUN cd core/spring && sh mvnw -q -B package -DskipTests

# the same Debian base as the final image
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY core/vendor core/vendor
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY core core
COPY custom custom
RUN npx tsc -p core/tsconfig.json && npm prune --omit=dev

FROM node:22-slim
# the Java runtime for the Spring Boot side (glibc, like this image)
COPY --from=eclipse-temurin:25-jre /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
# read while running: the client's identity (brand.json) and files (assets/)
COPY --from=build /app/custom custom
COPY --from=spring /app/dist/spring/app.jar dist/spring/app.jar
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4100)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/core/server.js"]
