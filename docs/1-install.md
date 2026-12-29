# 1. Install the server

The order of these steps already avoids the problems found in the first installation.

## Create the VM in Hyper-V

1. Create a **Generation 2** VM with a 50 GB disk.
2. Under Memory, turn off **Enable Dynamic Memory** and set 4096 MB.
3. Under Security, change the Secure Boot template to **Microsoft UEFI Certificate Authority**. Without it, the Ubuntu ISO may not start.
4. Prefer an external virtual switch with a fixed IP. The Default Switch may change the address of the VM when the host restarts.

## Install Ubuntu Server

1. Choose **Ubuntu Server**, not the minimized version.
2. Use the whole disk and grow the `ubuntu-lv` volume to the maximum size.
3. Name the server `meshcentral` and the user `support`.
4. Select **Install OpenSSH server** and no snaps.

After the restart, connect with `ssh support@VM-IP` and update the system:

```bash
sudo apt update && sudo apt upgrade -y
sudo reboot
```

## Install Docker

Run `sudo -v` first, so the password prompt does not get mixed with the pasted lines.

```bash
sudo apt install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker run --rm hello-world
```

Docker is ready when "Hello from Docker!" shows up.

## Start MeshCentral

Copy this repository to the VM, with `git clone` or `scp`, and enter its folder:

```bash
mkdir -p ~/meshcentral
cp server/compose.yaml ~/meshcentral/
cd ~/meshcentral
sudo docker compose up -d
sudo docker compose logs -f
```

When the log stops moving, leave it with Ctrl+C. Open `https://VM-IP`, accept the certificate warning and create your account.

> [!WARNING]
> The first account becomes the server administrator, and sign-up is open until the next step. Do both right away, before the server is reachable from the internet.

## Set the address and close sign-up

Back in the folder of this repository:

```bash
bash scripts/set-address.sh
```

This step is required. The image ignores `HOSTNAME` and `ALLOW_NEW_ACCOUNTS` in the compose file, because its `DYNAMIC_CONFIG` option [is off by default](https://github.com/Ylianst/MeshCentral/blob/master/docker/README.md). What counts is the `config.json` inside the container, and the script changes it there.

Wait a minute and open the panel in a private window.

## Everyday commands

Always from the compose folder: `cd ~/meshcentral`.

| To | Command |
| --- | --- |
| See whether it is running | `sudo docker compose ps` |
| Follow the log | `sudo docker compose logs -f` |
| Restart | `sudo docker compose restart` |
| Start after stopping | `sudo docker compose up -d` |

Recreating the container does not erase accounts, companies or the theme. They live in Docker volumes.

Next: [Companies and technicians](2-companies-and-technicians.md)
