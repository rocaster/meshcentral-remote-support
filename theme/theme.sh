#!/usr/bin/env bash
# Applies the theme to a MeshCentral Docker container.
#   bash theme/theme.sh         apply, or update after a change
#   bash theme/theme.sh undo    restore the look from before the first run
# Set MESH_DIR if compose.yaml is not in ~/meshcentral.
set -euo pipefail
HERE=$(dirname "$(readlink -f "$0")")
cd "${MESH_DIR:-$HOME/meshcentral}"
DC=(docker compose); docker info >/dev/null 2>&1 || DC=(sudo docker compose)
SVC=meshcentral; BASE=/opt/meshcentral; DATA=$BASE/meshcentral-data; CFG=$DATA/config.json; ORIG=$CFG.before-theme
ICONS="icons16 icons32 icons50 icons100 icons256-1-1 icons256-2-1 icons256-3-1 icons256-4-1 icons256-5-1 icons256-6-1 icons256-7-1 icons256-8-1 server-256 mesh-256 group-256 user-256 meshicon16 meshicon50 meshicon100 meshicon256"
run() { "${DC[@]}" exec -T "$SVC" sh -c "$1" </dev/null; }

"${DC[@]}" ps --status running --services | grep -x "$SVC" >/dev/null || { echo "The $SVC container is not running. Start it with: docker compose up -d"; exit 1; }

# Look keys only; every other setting stays as it is now.
KEYS='["sitestyle","nightmode","title","title2","titlepicture","loginpicture","welcomepicture","welcomepicturefullscreen","welcometext","pwalogo","customfiles"]'
STRIP='def look: .key | ascii_downcase | IN($k[]); def strip: with_entries(select(look | not)); def only: with_entries(select(look));'

if [ "${1:-}" = undo ]; then
  run "test -f $ORIG" || { echo "There is no earlier look to restore."; exit 1; }
  run "set -e
       jq --argjson k '$KEYS' --slurpfile o $ORIG '$STRIP .domains[\"\"] |= ((. // {} | strip) + (\$o[0].domains[\"\"] // {} | only))' $CFG > $CFG.new
       jq -e .settings $CFG.new >/dev/null; cat $CFG.new > $CFG; rm $CFG.new $ORIG
       rm -f $DATA/rs-*
       cd $BASE/meshcentral-web/public; rm -f styles/rs-* images/rs-* scripts/rs-*
       if [ -f .rs-favicon ]; then rm -f favicon.ico favicon-303x303.png .rs-favicon; fi
       if [ -f .rs-icons ]; then
         for i in $ICONS; do rm -f images/\$i.png; if [ -f images/\$i.before ]; then mv images/\$i.before images/\$i.png; fi; done
         rm -f .rs-icons
       fi"
  "${DC[@]}" restart "$SVC"; echo "Earlier look restored."; exit 0
fi
[ $# = 0 ] || { echo "Usage: bash theme/theme.sh [undo]"; exit 1; }

echo "1/4 Backing up the configuration"
run "jq -e . $CFG >/dev/null" || { echo "The current config.json has a syntax error. Nothing was changed."; exit 1; }
run "set -e; test -f $ORIG || cp -p $CFG $ORIG; cp -p $CFG $CFG.bak-$(date +%Y%m%d-%H%M%S)"

echo "2/4 Copying logo, background, icons and styles"
run "set -e; P=$BASE/meshcentral-web/public; mkdir -p \$P/images
     if [ ! -f \$P/favicon.ico ]; then touch \$P/.rs-favicon; fi
     if [ ! -f \$P/.rs-icons ]; then
       for i in $ICONS; do if [ -f \$P/images/\$i.png ]; then mv \$P/images/\$i.png \$P/images/\$i.before; fi; done
       touch \$P/.rs-icons
     fi"
(cd "$HERE/data" && tar --owner=0 --group=0 -cf - rs-*) | "${DC[@]}" exec -T "$SVC" tar xf - -C "$DATA"
(cd "$HERE/web" && tar --owner=0 --group=0 -cf - public) | "${DC[@]}" exec -T "$SVC" tar xf - -C "$BASE/meshcentral-web"
"${DC[@]}" exec -T "$SVC" sh -c "cat > $DATA/rs-brand.json" < "$HERE/brand.json"

echo "3/4 Updating config.json"
LOOK='$b[0] | {siteStyle: 3, nightMode: 1, title: .name, titlePicture: "rs-logo-top.png", loginPicture: "rs-logo-login.png",
  welcomePicture: "rs-login-background.jpg", welcomePictureFullScreen: true, welcomeText: .welcomeText, pwaLogo: "rs-app-512.png",
  customFiles: {
    "rs-login": {css: ["rs-base.css", "rs-login.css"], scope: ["login2", "login-mobile", "message2", "download2", "error4042"]},
    "rs-panel": {css: ["rs-base.css", "rs-panel.css"], js: ["rs-panel.js", "rs-home.js"], scope: ["default3"]}}}'
run "set -e
     jq --argjson k '$KEYS' --slurpfile b $DATA/rs-brand.json '$STRIP ($LOOK) as \$v | .domains[\"\"] |= ((. // {} | strip) + \$v)' $CFG > $CFG.new
     jq -e '.settings and .domains[\"\"].siteStyle == 3' $CFG.new >/dev/null; cat $CFG.new > $CFG; rm $CFG.new"

echo "4/4 Restarting MeshCentral"
"${DC[@]}" restart "$SVC"
echo "Done. Wait about 30 seconds and open the panel with Ctrl+F5."
