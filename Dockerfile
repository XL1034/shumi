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

FROM build AS runtime-directories
RUN install -d -m 0755 -o 1000 -g 1000 /runtime-root/data

FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:8beef58914f2d015cc01f24e8b004761363b7613163049cb7b751eb475cfe5a7
COPY --from=runtime-directories --chown=1000:1000 /runtime-root/ /
WORKDIR /app
ENV NODE_ENV=production SHUMI_DATA_DIR=/data SHUMI_MUSIC_ROOTS=/music
COPY --from=dependencies /app/ ./
COPY LICENSE CHANGELOG.md THIRD-PARTY-SOURCES.md ./
COPY docs/distribution/debian-sources.tsv ./docs/distribution/
COPY assets/demo/ ./assets/demo/
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/dist/apps/web ./dist/apps/web
USER 1000:1000
EXPOSE 1034
CMD ["apps/server/dist/cli.js"]
