# Multi-stage Dockerfile for Skyclerk
# Builds the React web app, the Angular admin app and the Go backend into a single image

# Stage 1: Build the web app (React + Vite)
FROM node:24-alpine AS frontend-builder

WORKDIR /app/frontend

# Install packages first so this layer is reused until the lock file changes
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

# Type-check and build. The output lands in /app/frontend/dist
COPY frontend/ ./
RUN npm run build

# Stage 2: Build the centcom admin app (Angular 8, which only builds on Node 16)
FROM node:16-alpine AS centcom-builder

WORKDIR /app

COPY centcom/package*.json ./centcom/
RUN cd centcom && npm ci --legacy-peer-deps

COPY centcom/ ./centcom/
RUN cd centcom/src && export NODE_ENV=production && npx tailwindcss build tailwind.css -o styles.css
RUN cd centcom && npm run build -- --configuration=production --base-href="/centcom/"

# Stage 3: Build Go Backend
FROM golang:1.21-bookworm AS backend-builder

# Install build dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    libc6-dev \
    libsqlite3-dev \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy go mod files
COPY backend/go.mod backend/go.sum ./
RUN go mod download

# Copy backend source
COPY backend/ ./

# Build the application
RUN CGO_ENABLED=1 go build -o skyclerk .

# Stage 4: Extract imaginary binary from Docker image
FROM --platform=linux/amd64 h2non/imaginary:1.1.0 AS imaginary-extractor

# Stage 5: Runtime Image with Imaginary
FROM debian:bookworm-slim

# Install runtime dependencies including supervisor for multi-process management and libvips
RUN apt-get update && apt-get install -y \
    ca-certificates \
    sqlite3 \
    supervisor \
    libvips42 \
    wget \
    && rm -rf /var/lib/apt/lists/*

# Install Litestream
ARG LITESTREAM_VERSION=0.3.13
RUN wget -q https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-v${LITESTREAM_VERSION}-linux-amd64.deb \
    && dpkg -i litestream-v${LITESTREAM_VERSION}-linux-amd64.deb \
    && rm litestream-v${LITESTREAM_VERSION}-linux-amd64.deb

# Copy imaginary binary from the official Docker image (it's at /bin/imaginary in the image)
COPY --from=imaginary-extractor /bin/imaginary /usr/local/bin/imaginary

# Create app directory
WORKDIR /app

# Copy the binary from builder stage
COPY --from=backend-builder /app/skyclerk .

# Copy frontend build files
COPY --from=frontend-builder /app/frontend/dist ./frontend
COPY --from=centcom-builder /app/centcom/dist ./centcom

# Copy fonts directory
COPY fonts/ ./fonts/

# Copy Litestream configuration and scripts
COPY litestream.yml /app/litestream.yml
COPY scripts/litestream-init.sh /app/scripts/litestream-init.sh
RUN chmod +x /app/scripts/litestream-init.sh

# Create directory for SQLite database
RUN mkdir -p /app/data

# Create startup script
RUN echo '#!/bin/bash' > /app/start.sh && \
    echo 'set -e' >> /app/start.sh && \
    echo '' >> /app/start.sh && \
    echo '# Run litestream init' >> /app/start.sh && \
    echo '/app/scripts/litestream-init.sh' >> /app/start.sh && \
    echo '' >> /app/start.sh && \
    echo '# Start supervisor to manage all services' >> /app/start.sh && \
    echo 'exec /usr/bin/supervisord -c /etc/supervisor/conf.d/skyclerk.conf' >> /app/start.sh && \
    chmod +x /app/start.sh

# Create supervisor configuration
RUN echo '[supervisord]' > /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'nodaemon=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'user=root' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo '' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo '[program:litestream]' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'command=litestream replicate -config /app/litestream.yml' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'directory=/app' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'autostart=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'autorestart=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'priority=10' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stdout_logfile=/dev/stdout' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stdout_logfile_maxbytes=0' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stderr_logfile=/dev/stderr' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stderr_logfile_maxbytes=0' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo '' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo '[program:skyclerk]' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'command=/app/skyclerk' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'directory=/app' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'autostart=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'autorestart=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'priority=20' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stdout_logfile=/dev/stdout' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stdout_logfile_maxbytes=0' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stderr_logfile=/dev/stderr' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stderr_logfile_maxbytes=0' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo '' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo '[program:imaginary]' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'command=/usr/local/bin/imaginary -concurrency 50 -enable-url-source -p 9000' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'autostart=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'autorestart=true' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'priority=20' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stdout_logfile=/dev/stdout' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stdout_logfile_maxbytes=0' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stderr_logfile=/dev/stderr' >> /etc/supervisor/conf.d/skyclerk.conf && \
    echo 'stderr_logfile_maxbytes=0' >> /etc/supervisor/conf.d/skyclerk.conf

# Expose ports for both services
EXPOSE 8080

# Set environment variables
ENV HTTP_PORT=8080
ENV IMAGINARY_HOST=http://127.0.0.1:9000

# We set to local because we are not doing https with this app.
ENV APP_ENV=local

# Run startup script
CMD ["/app/start.sh"]