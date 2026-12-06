FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium-headless-shell ffmpeg fonts-noto-cjk fonts-liberation ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.mjs record.mjs ./
USER node
ENV HOME=/tmp
CMD ["node", "/app/server.mjs"]
