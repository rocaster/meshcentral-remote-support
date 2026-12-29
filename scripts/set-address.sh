#!/usr/bin/env bash
# Tells MeshCentral the address people open, and closes public sign-up.
#   bash scripts/set-address.sh              use the current IP of this VM
#   bash scripts/set-address.sh ADDRESS      use a host name or another IP
# Create your administrator account in the panel before the first run.
# Set MESH_DIR if compose.yaml is not in ~/meshcentral.
set -euo pipefail
cd "${MESH_DIR:-$HOME/meshcentral}"
ADDRESS=${1:-$(hostname -I | awk '{print $1}')}
[[ $ADDRESS =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid address: $ADDRESS"; exit 1; }
DC=(docker compose); docker info >/dev/null 2>&1 || DC=(sudo docker compose)
SVC=meshcentral; CFG=/opt/meshcentral/meshcentral-data/config.json

# MeshCentral ignores the case of its keys, so replace them whatever the case.
"${DC[@]}" exec -T "$SVC" sh -c 'set -e; C=$2
cp -p $C $C.before-address
jq --arg a "$1" '"'"'
  def put($k; $v): with_entries(select((.key | ascii_downcase) != ($k | ascii_downcase))) + {($k): $v};
  .settings |= put("cert"; $a) | .domains[""] |= ((. // {}) | put("newAccounts"; false))
'"'"' $C > $C.new
cat $C.new > $C; rm $C.new' sh "$ADDRESS" "$CFG" </dev/null
"${DC[@]}" restart "$SVC"
echo "Done. Wait about a minute and open https://$ADDRESS"
