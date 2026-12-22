FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY index.html app.js styles.css online.css multiplayer-config.js ./

RUN mkdir -p /data && chown -R node:node /data /app
USER node

ENV PORT=3000
ENV DATABASE_PATH=/data/spin-party.sqlite
EXPOSE 3000

CMD ["node", "server/main.js"]
