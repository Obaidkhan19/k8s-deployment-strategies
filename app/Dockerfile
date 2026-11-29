# One Dockerfile, three images: v1, v2, v3  
# The build args pick which page ends up in the image, so every version is a real,
# different image with its own tag, exactly like a real release.
FROM node:22-alpine

ARG VERSION=v1
ARG COLOR=blue
 
ARG ERROR_RATE=0

ENV NODE_ENV=production \
    APP_VERSION=${VERSION} \
    APP_COLOR=${COLOR} \
    ERROR_RATE=${ERROR_RATE}

WORKDIR /app
COPY server.js live.js ./
COPY pages/${VERSION}.html ./page.html
 
USER node
EXPOSE 3000
 
CMD ["node", "server.js"]
