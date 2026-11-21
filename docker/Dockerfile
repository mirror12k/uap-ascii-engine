FROM ubuntu:24.04

WORKDIR /app

ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y gnupg software-properties-common curl python3-pip \
  nano jq zip make openssh-client git ca-certificates \
  libnspr4 libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 \
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 libpango-1.0-0 \
  libcairo2 libatspi2.0-0t64 fonts-liberation \
  && apt autoclean && apt autoremove && apt clean

ENV NVM_DIR /bin/nvm
RUN mkdir -p $NVM_DIR
ENV NODE_VERSION v22.12.0
RUN curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
RUN /bin/bash -c "source $NVM_DIR/nvm.sh && nvm install $NODE_VERSION && nvm use --delete-prefix $NODE_VERSION"
ENV NODE_PATH $NVM_DIR/versions/node/$NODE_VERSION/lib/node_modules
ENV PATH      $NVM_DIR/versions/node/$NODE_VERSION/bin:$PATH

# Headless-browser tooling lives in the image (not in package.json) so the
# project itself keeps a minimal dependency list. Used by `npm run test:browser`.
ENV PUPPETEER_CACHE_DIR /opt/puppeteer
RUN npm install -g puppeteer && chmod -R a+rX /opt/puppeteer
# Chrome is already in the image: stop transitive puppeteer installs (e.g. the
# uap-game-engine git dependency's devDependencies) from downloading it again.
ENV PUPPETEER_SKIP_DOWNLOAD 1

# safety measure to drop privileges to lowly user
RUN useradd -ms /bin/bash runuser
USER runuser

CMD bash
