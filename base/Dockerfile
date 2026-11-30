# syntax=docker/dockerfile:1
# Node 26 base image on Red Hat UBI 9 minimal.
#
# Why this exists: Red Hat publishes ubi9/nodejs-NN-minimal only up to Node 24, and the project needs Node 26 or newer for
# native `Temporal` (Europe/London business-day maths). This image installs the official Node.js release tarball, verified
# against its published SHA-256, on top of the UBI 9 minimal image. Replace it with a Red Hat nodejs-26 image once one is published.
#
# Build (from the repo root):  podman build -t localhost/clearview-node:26 -f base/Dockerfile base
# UBI_IMAGE defaults to registry.redhat.io (needs `podman login registry.redhat.io`); registry.access.redhat.com serves the same UBI image anonymously.
ARG UBI_IMAGE=registry.redhat.io/ubi9/ubi-minimal:latest

FROM ${UBI_IMAGE} AS fetch
# Source: https://nodejs.org/dist/v26.13.1/SHASUMS256.txt
ARG NODE_VERSION=26.13.1
ARG NODE_SHA256_X64=5c063e46bab0fbc1c17cc445d7ff129cbdcd0471be6ed83b6ab864f8143bc864
ARG NODE_SHA256_ARM64=89e1853138db51e8b82d3e98ba9c0d3f2956a28e5e55ea1b7e12d25aae92d5dd
RUN microdnf install -y --setopt=install_weak_deps=0 tar xz \
 && microdnf clean all
RUN set -eu; \
    case "$(uname -m)" in \
      x86_64)  arch=x64;   sha="${NODE_SHA256_X64}" ;; \
      aarch64) arch=arm64; sha="${NODE_SHA256_ARM64}" ;; \
      *) echo "unsupported architecture $(uname -m)" >&2; exit 1 ;; \
    esac; \
    curl -fsSL --proto '=https' --tlsv1.2 -o /tmp/node.tar.xz "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${arch}.tar.xz"; \
    echo "${sha}  /tmp/node.tar.xz" | sha256sum -c -; \
    mkdir -p /opt/node; \
    tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1 --no-same-owner; \
    rm -f /tmp/node.tar.xz

FROM ${UBI_IMAGE}
# Update base OS packages and install libatomic runtime dependency for Node.js
RUN microdnf update -y \
 && microdnf install -y --setopt=install_weak_deps=0 libatomic \
 && microdnf clean all
COPY --from=fetch /opt/node /usr/local
RUN ln -s /usr/local/bin/node /usr/bin/node
ENV NODE_ENV=production
USER 1001
CMD ["node", "--version"]
