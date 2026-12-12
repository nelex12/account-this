FROM amneziavpn/amneziawg-go:3.1.20261116 AS awg
FROM alpine:3.23

RUN apk add --no-cache bash ca-certificates curl iproute2 tinyproxy
COPY --from=awg /usr/bin/awg /usr/bin/awg-quick /usr/bin/amneziawg-go /usr/bin/
COPY start.sh tinyproxy.conf telegram-domains.txt /app/

ENTRYPOINT ["sh", "/app/start.sh"]
