FROM node:24-bookworm@sha256:9a870218441ce75f25e49dff2ab2a8eefd47004b77da810b4b51986adf4cffcc AS dependencies
WORKDIR /app
COPY package.json yarn.lock ./
COPY apps/server/package.json apps/server/
COPY shared/package.json shared/
RUN yarn install --production --frozen-lockfile

FROM node:24-bookworm@sha256:9a870218441ce75f25e49dff2ab2a8eefd47004b77da810b4b51986adf4cffcc AS build
WORKDIR /app
COPY . .
RUN yarn install --frozen-lockfile && yarn build

FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --only-upgrade \
      libpam0g=1.5.2-6+deb12u3 libpam-modules=1.5.2-6+deb12u3 \
      libpam-modules-bin=1.5.2-6+deb12u3 libpam-runtime=1.5.2-6+deb12u3 \
      libzstd1=1.5.4+dfsg2-5+deb12u1 zlib1g=1:1.2.13.dfsg-1+deb12u1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production SHUMI_DATA_DIR=/data SHUMI_MUSIC_ROOTS=/music
COPY --from=dependencies /app/ ./
COPY LICENSE CHANGELOG.md THIRD-PARTY-SOURCES.md ./
COPY docs/distribution/ ./docs/distribution/
COPY assets/demo/ ./assets/demo/
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/dist/apps/web ./dist/apps/web
RUN install -d -o node -g node /data
USER node
EXPOSE 1034
CMD ["node", "apps/server/dist/cli.js"]
