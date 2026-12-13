# ---- build the web app ----
FROM node:22-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY public/ ./public/
COPY src/ ./src/
COPY shared/ ./shared/
RUN npm run build

# ---- runtime ----
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    TZ=Africa/Tripoli \
    APP_TIMEZONE=Africa/Tripoli
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY tsconfig.json ./
COPY server/ ./server/
COPY shared/ ./shared/
COPY --from=builder /app/dist ./dist
EXPOSE 8080
CMD ["npm", "start"]
