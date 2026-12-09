# Two stages: "build" has the full toolchain and produces the app; the
# runtime image gets a slim base with only the built app and its packages
# (no yarn download cache, .git, compilers or build caches).

FROM node:24.22.1 AS build

WORKDIR /usr/src/app

COPY package.json yarn.lock ecosystem.config.js ./
COPY noodle/package.json ./noodle/package.json
COPY hermes/package.json ./hermes/package.json
COPY noodle-api/package.json ./noodle-api/package.json
COPY noodle-shared/package.json ./noodle-shared/package.json
COPY unicorn/package.json ./unicorn/package.json
COPY unicorn/component/package.json ./unicorn/component/package.json
COPY file-upload/package.json ./file-upload/package.json

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV CYPRESS_INSTALL_BINARY=0
# clean yarn's download cache in the same layer, it would add ~3GB
RUN yarn install --frozen-lockfile && yarn cache clean

COPY noodle ./noodle
COPY hermes ./hermes
COPY noodle-api ./noodle-api
COPY noodle-shared ./noodle-shared
COPY unicorn ./unicorn
COPY file-upload ./file-upload
# the UI build reads the commit via git-rev-sync (noodle/craco.config.js).
# Copied after `yarn install` so a new commit doesn't invalidate the
# multi-GB dependency layer and every deploy reuses it from the build cache.
COPY .git ./.git

RUN yarn workspace @withso/noodle-shared prisma:generate

# "true" makes the UI reach the API, hermes and unicorn under /api, /hermes
# and /unicorn on its own origin (reverse proxy) instead of ports 8889-8891
ARG REACT_APP_SERVICE_PATHS

# build the libraries, the UI and the unicorn app inside the image so a
# clean checkout is enough to run `docker build` / `docker compose build`
RUN NODE_OPTIONS=--max-old-space-size=4096 yarn precontainerize

COPY run.sh ./run.sh
# checkouts made on Windows may have CRLF line endings
RUN sed -i 's/\r$//' run.sh

# drop what only the build needs; .env files never belong in the image
RUN rm -rf .git noodle/node_modules/.cache unicorn/.next/cache \
  && find . -name .env -not -path '*/node_modules/*' -delete


FROM node:24.22.1-slim

# prisma's engines need openssl; ca-certificates for outgoing https
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# pm2 runs the four server processes
RUN npm install -g pm2@6.0.14 && npm cache clean --force \
  && pm2 install pm2-graceful-intercom@1.0.1 \
  && rm -rf /root/.npm /root/.pm2/logs/*

WORKDIR /usr/src/app
COPY --from=build /usr/src/app ./

ENV NODE_ENV production
ENV NODE_OPTIONS='--max-http-header-size=100000'
ENV APP_PORT=8888
ENV API_PORT=8889
ENV HERMES_PORT=8890
ENV UNICORN_PORT=8891

CMD ["sh", "./run.sh"]
