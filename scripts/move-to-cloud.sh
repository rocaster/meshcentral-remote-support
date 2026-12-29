#!/usr/bin/env bash
# Takes this MeshCentral VM to the cloud by moving its disk.
#   bash move-to-cloud.sh prepare EMAIL HOSTNAME   before exporting the disk
#   bash move-to-cloud.sh activate                 on the cloud VM, once DNS points to it
#   bash move-to-cloud.sh undo                     use the local VM again
set -euo pipefail
cd "${MESH_DIR:-$HOME/meshcentral}"
ACTION=${1:-}
SVC=meshcentral
CFG=/opt/meshcentral/meshcentral-data/config.json
ORIG=$CFG.before-cloud
NETPLAN=${NETPLAN:-/etc/netplan/90-cloud.yaml}
SUDO=(sudo); [ "$(id -u)" != 0 ] || SUDO=()
D=(docker); docker info >/dev/null 2>&1 || D=("${SUDO[@]}" docker)
die() { echo; echo "STOPPED: $*"; exit 1; }
run() { "${D[@]}" compose exec -T "$SVC" sh -c "$1" sh "${@:2}" </dev/null; }
"${D[@]}" compose ps --status running --services | grep -x "$SVC" >/dev/null || die "MeshCentral is not running. Start it with: docker compose up -d"

case $ACTION in
prepare)
  EMAIL=${2:-}; HOST=${3:-}
  [[ $EMAIL =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || die "give a real e-mail, used only for certificate notices: bash move-to-cloud.sh prepare you@example.com remote.example.com"
  [[ $HOST =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || die "give the host name the server will have, for example remote.example.com"

  echo "1/3 Network: DHCP on any card, because its name changes outside Hyper-V"
  if command -v netplan >/dev/null; then
    "${SUDO[@]}" tee "$NETPLAN" >/dev/null <<'YAML'
# Added for the move to the cloud: DHCP on whatever network card the new host has.
network:
  version: 2
  ethernets:
    cloud-en: {match: {name: "en*"}, dhcp4: true, optional: true}
    cloud-eth: {match: {name: "eth*"}, dhcp4: true, optional: true}
YAML
    "${SUDO[@]}" chmod 600 "$NETPLAN"
    "${SUDO[@]}" netplan generate || { "${SUDO[@]}" rm -f "$NETPLAN"; die "netplan refused the configuration; it was removed and nothing else changed."; }
  else
    echo "    WARNING: this VM does not use netplan; check its network before exporting."
  fi

  echo "2/3 Checking whether the disk can boot on another hypervisor"
  if [ -d /sys/firmware/efi ]; then
    echo "    Boot: UEFI (Generation 2)"
    "${SUDO[@]}" test -f /boot/efi/EFI/BOOT/BOOTX64.EFI || echo "    WARNING: the default boot file is missing in /boot/efi. Fix it before exporting."
  else
    echo "    Boot: BIOS (Generation 1)"
  fi
  for M in virtio_blk virtio_scsi virtio_net; do
    case $(modinfo -n "$M" 2>/dev/null || true) in
      *builtin*) ;;
      "") echo "    WARNING: the kernel has no $M. Clouds based on KVM need it.";;
      *) "${SUDO[@]}" lsinitramfs "/boot/initrd.img-$(uname -r)" 2>/dev/null | grep "/$M\.ko" >/dev/null || echo "    WARNING: $M is not in the initramfs. Clouds based on KVM need it.";;
    esac
  done

  echo "3/3 MeshCentral: address, certificate and two-step verification"
  run 'set -e; C=$3; O=$4; jq -e . $C >/dev/null
[ -f $O ] || cp -p $C $O
jq --arg host "$1" --arg email "$2" '"'"'
  # MeshCentral ignores the case of its keys, so replace them whatever the case.
  def put($k; $v): with_entries(select((.key | ascii_downcase) != ($k | ascii_downcase))) + {($k): $v};
  def val($k): [to_entries[] | select((.key | ascii_downcase) == ($k | ascii_downcase)) | .value][0];
  .settings |= (put("cert"; $host) | put("WANonly"; true) | put("LANonly"; false) | put("port"; 443) | put("redirPort"; 80))
  | .domains[""] |= ((. // {}) | put("newAccounts"; false)
      | put("passwordRequirements"; ((val("passwordRequirements") // {}) | (if type == "object" then . else {} end) | put("force2factor"; true))))
  | put("letsencrypt"; {email: $email, names: $host, production: true})
'"'"' $C > $C.new
jq -e ".settings.cert and .letsencrypt.email" $C.new >/dev/null
cat $C.new > $C; rm $C.new' "$HOST" "$EMAIL" "$CFG" "$ORIG" || die "could not change config.json; the previous file was kept."
  echo
  echo "Done. The change takes effect the next time the VM starts."
  echo "Now turn it off with: sudo poweroff"
  ;;

activate)
  HOST=$(run 'jq -r ".letsencrypt.names // empty" $1' "$CFG")
  [ -n "$HOST" ] || die "this VM was not prepared. Run first: bash move-to-cloud.sh prepare EMAIL HOSTNAME"
  echo "1/3 Checking DNS"
  MYIP=${MYIP:-$(curl -4 -fsS -m 15 https://api.ipify.org || true)}
  [ -n "$MYIP" ] || die "could not find the public IP. Does the VM have internet access?"
  DNSIP=$(getent ahostsv4 "$HOST" | awk '{print $1}' | sort -u | xargs || true)
  [ "$DNSIP" = "$MYIP" ] || die "$HOST points to '${DNSIP:-nothing yet}', but this VM reaches the internet as $MYIP.
Create an A record for $HOST with the public IP of the VM (no proxy, if on Cloudflare), wait for it to spread and run again."
  echo "    $HOST -> $MYIP"

  check() { curl -fsS -m 10 -o /dev/null ${CURL_CA:+--cacert "$CURL_CA"} --resolve "$HOST:443:127.0.0.1" "https://$HOST/" 2>/dev/null; }
  echo "2/3 Asking Let's Encrypt for the certificate (up to 3 minutes)"
  OK=
  if check; then OK=1; else
    "${D[@]}" compose restart "$SVC"
    for _ in $(seq 36); do sleep 5; if check; then OK=1; break; fi; done
  fi
  if [ -z "$OK" ]; then
    "${D[@]}" compose logs --tail 25
    die "the certificate is not there yet. The usual cause is port 80 closed in the provider's firewall.
It must stay open to the whole internet, together with 443. Fix it and run again,
at most 4 times per hour, because Let's Encrypt limits the attempts."
  fi

  echo "3/3 Certificate in use"
  echo | openssl s_client -connect 127.0.0.1:443 -servername "$HOST" 2>/dev/null | openssl x509 -noout -subject -issuer -enddate
  echo
  echo "Done: https://$HOST (the certificate renews itself; keep port 80 open)"
  ;;

undo)
  run 'test -f $1' "$ORIG" || die "there is no earlier configuration to restore."
  run 'cat $2 > $1 && rm $2' "$CFG" "$ORIG"
  [ ! -f "$NETPLAN" ] || "${SUDO[@]}" rm -f "$NETPLAN"
  "${D[@]}" compose restart "$SVC"
  echo "Local configuration restored."
  ;;
*) die "usage: bash move-to-cloud.sh prepare EMAIL HOSTNAME | activate | undo";;
esac
