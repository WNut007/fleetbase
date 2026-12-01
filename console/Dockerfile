# ---- Build Stage ----
FROM node:22.22.0-alpine3.22 AS builder

# Set the working directory in the container to /console
WORKDIR /console

# Create the pnpm directory and set the PNPM_HOME environment variable
RUN mkdir -p ~/.pnpm
ENV PNPM_HOME=/root/.pnpm

# Set environment
ARG ENVIRONMENT=production

# Attribution
ARG DISABLE_FLEETBASE_ATTRIBUTION=false
ENV DISABLE_FLEETBASE_ATTRIBUTION=$DISABLE_FLEETBASE_ATTRIBUTION

# Add the pnpm global bin to the PATH
ENV PATH=/root/.pnpm/bin:$PATH

# Copy package metadata first for better dependency caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# pnpm patches for third-party packages (patchedDependencies in pnpm-workspace.yaml)
COPY patches ./patches

# Copy over .npmrc if applicable
COPY .npmr[c] ./

# Install global dependencies
RUN npm install -g ember-cli pnpm 

# Install git
RUN apk update && apk add git openssh-client

# Trust GitHub's RSA host key
RUN mkdir -p -m 0600 ~/.ssh && ssh-keyscan github.com >> ~/.ssh/known_hosts

# Build resource limits (builder stage only; nothing here reaches the served image).
# Lower BUILD_JOBS / NODE_MAX_OLD_SPACE on small hosts, raise them for faster builds.
ARG BUILD_JOBS=1
ARG NODE_MAX_OLD_SPACE=6144

# Install app dependencies. The pnpm store lives in a BuildKit cache mount, so a lockfile
# change or a pruned layer cache only fetches what changed instead of a full reinstall.
RUN --mount=type=cache,id=fleetbase-console-pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store

# Copy the console directory contents into the container at /console
COPY . .

# Build the application. JOBS caps ember-cli's babel worker pool; the broccoli persistent
# (content-hashed) cache is kept in a cache mount across builds.
# Reset it with: docker builder prune --filter type=exec.cachemount
RUN --mount=type=cache,id=fleetbase-console-broccoli,target=/broccoli-cache \
    JOBS=$BUILD_JOBS \
    NODE_OPTIONS=--max-old-space-size=$NODE_MAX_OLD_SPACE \
    BROCCOLI_PERSISTENT_FILTER_CACHE_ROOT=/broccoli-cache \
    pnpm build --environment $ENVIRONMENT

# ---- Serve Stage ----
FROM nginx:alpine

# Copy the built app to our served directory
COPY --from=builder /console/dist /usr/share/nginx/html

# Expose the port nginx is bound to
EXPOSE 4200

# Use custom nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Start Nginx server
CMD ["nginx", "-g", "daemon off;"]
