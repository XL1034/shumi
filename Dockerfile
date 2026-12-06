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
COPY LICENSE CHANGELOG.md ./
COPY apps/server/licenses/abstract-logging-MIT.txt ./apps/server/licenses/
LABEL ru.shumi.corresponding-source="Debian sources: https://snapshot.debian.org/package/<source-package>/<source-version>/ (use the versions in /var/lib/dpkg/status.d). Node.js: https://nodejs.org/dist/v24.23.0/node-v24.23.0.tar.xz." \
      ru.shumi.gplv2-offer="Any third party may request the complete machine-readable corresponding source for GPLv2 section 3(b) components of this image, including changes, interface definitions and build and installation scripts, under GPLv2 sections 1 and 2. Contact admin@shumi-player.ru. Electronic delivery is free. Physical media are available at the actual cost of distribution. This offer is valid throughout distribution and for at least three years after the last binary copy is distributed."
COPY assets/demo/ ./assets/demo/
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/dist/apps/web ./dist/apps/web
USER 1000:1000
EXPOSE 1034
CMD ["apps/server/dist/cli.js"]
