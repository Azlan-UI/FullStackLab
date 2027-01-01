FROM node:22-bookworm-slim AS build
WORKDIR /opt/parallax
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
ARG RELEASE=local
LABEL org.opencontainers.image.source=https://github.com/Azlan-UI/FullStackLab org.opencontainers.image.revision=$RELEASE
WORKDIR /opt/parallax
COPY --from=build /opt/parallax/node_modules node_modules
COPY --from=build /opt/parallax/dist dist
COPY --from=build /opt/parallax/public public
COPY data data
ENV HOST=0.0.0.0 RELEASE=$RELEASE NODE_ENV=production
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER node
EXPOSE 3000
CMD ["node","dist/main.js"]
