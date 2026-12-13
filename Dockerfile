FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS build
COPY . .
ARG VITE_TILE_URL
ARG VITE_TILE_ATTRIBUTION
# Stage only the server and built assets. Checkouts may use 0600/0700 permissions.
RUN npm ci && npm run build \
    && mkdir -p /release/shipping \
    && cp package.json /release/ \
    && mv dist /release/ \
    && cp -R shipping/api shipping/app.ts shipping/server.ts shipping/types.ts shipping/actionRules.ts /release/shipping/ \
    && chmod -R a+rX /release

FROM base AS runtime
ENV NODE_ENV=production PORT=8080
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /release/ ./
USER node
EXPOSE 8080
CMD ["node", "--import", "tsx", "shipping/server.ts"]
