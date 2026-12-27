# Stand-ins for the programs that exist only in KAC's practice registry (packages/core/kube/apps.ts), so that the same YAML can run on a real cluster.
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
COPY app.py /app/app.py
RUN for n in shop-web shop-api shop-worker pod-watcher; do printf '#!/bin/sh\nexec python3 -u /app/app.py %s "$@"\n' $n > /app/$n && chmod 755 /app/$n; done
ARG NAME
ARG TAG
ENV KAC_TAG=$TAG
RUN ln -s /app/$NAME /app/start
USER 1000
ENTRYPOINT ["/app/start"]
