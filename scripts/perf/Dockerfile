# Headless Chromium + puppeteer-core for the perf traces (image: fleetbase-perf:local)
FROM node:22-bookworm
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends chromium fonts-thai-tlwg && rm -rf /var/lib/apt/lists/*
RUN mkdir /deps && cd /deps && npm i -s puppeteer-core@23.11.1
