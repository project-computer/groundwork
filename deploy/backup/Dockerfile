FROM postgres:18-alpine

RUN apk add --no-cache age bash rclone \
    && mkdir -p /backups \
    && chown postgres:postgres /backups

COPY backup.sh restore.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/backup.sh /usr/local/bin/restore.sh

ENV HOME=/tmp
USER postgres
WORKDIR /backups

CMD ["/usr/local/bin/backup.sh"]
