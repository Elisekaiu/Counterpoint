FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
RUN mkdir /app/data && chown node:node /app/data
USER node
ENV TERMINAL_BIND=docker TERMINAL_PORT=8787 TERMINAL_DATA=/app/data
EXPOSE 8787
CMD ["node", "src/server.mjs"]
