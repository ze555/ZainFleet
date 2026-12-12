FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production
EXPOSE 8080
CMD ["sh","-c","chown node:node /app/data && exec runuser -u node -- node server.mjs"]
