# Troubleshooting

## "Invalid origin in HTTP request" or a black screen

The address in the browser is different from `cert` in `config.json`. It happened for two reasons:

- After installing, `cert` had a sample address, because the image ignores the variables in the compose file.
- The IP of the VM changed after the host restarted, most likely because of the Hyper-V Default Switch.

To set the current IP, run on the VM:

```bash
bash scripts/set-address.sh
```

It can come back at each restart until the VM has a fixed IP or a domain.

## The VM froze during the installation

Installing packages stopped at 93%, SSH dropped and the console showed "out of memory". Hyper-V Dynamic Memory was on and is the main suspect, although the log does not prove it. With a fixed 4096 MB, the installation finished.

To resume the interrupted packages, one command at a time:

```bash
sudo dpkg --configure -a
sudo apt --fix-broken install
sudo apt update && sudo apt upgrade -y
sudo dpkg --audit
```

The last one should print nothing.

## The Ubuntu ISO does not start

On a Generation 2 VM, change the Secure Boot template to **Microsoft UEFI Certificate Authority** and check that the DVD comes first in the boot order.

## "Login refused" in the Python scripts

They ask for the user and password of the MeshCentral panel, not the ones of the VM.

## The theme looks wrong after an update

Reload with Ctrl+F5. If it persists, run `bash theme/theme.sh undo` to return to the stock look while you check what changed.

## The certificate does not come

Port 80 must be open to the whole internet, and the A record must point to the VM without a proxy. Let's Encrypt limits the attempts, so try at most 4 times per hour.
