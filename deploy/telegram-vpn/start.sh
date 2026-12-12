#!/bin/sh
set -eu
umask 077

# Configure the interface without modifying the container's routing or resolver automatically.
awk '{ sub(/\r$/, "") }
     /^[[:space:]]*DNS[[:space:]]*=/ { next }
     { print }
     /^\[Interface\]$/ { print "Table = off" }' /run/amnezia/telegram.conf > /tmp/telegram.conf
if ! awg-quick up /tmp/telegram.conf >/tmp/awg-start.log 2>&1; then
    echo "AmneziaWG interface setup failed" >&2
    exit 1
fi

# Keep encrypted UDP packets routed to the VPN server via the Docker gateway.
# Other outbound IPv4 traffic in this container must use the tunnel.
endpoint=$(awg show telegram endpoints | awk 'NR == 1 {sub(/:[0-9]+$/, "", $2); print $2}')
case "$endpoint" in
    ''|*[!0-9.]*) echo "An IPv4 AmneziaWG peer endpoint is required" >&2; exit 1 ;;
esac
gateway=$(ip -4 route show default | awk 'NR == 1 {print $3}')
ip -4 route replace "$endpoint/32" via "$gateway"
ip -4 route replace default dev telegram

exec tinyproxy -d -c /app/tinyproxy.conf
