# 4. Move to the cloud

This takes the whole VM, with accounts, companies and theme, to a cloud provider that accepts your own disk image. The original disk is not changed and serves as a backup.

The examples use `remote.example.com`. Use your own address.

> [!NOTE]
> The script was tested in a test environment. The full move has not been done with a real provider yet.

## Prepare the VM

Run on the VM, from the folder of this repository. The e-mail is used only for certificate notices.

```bash
bash scripts/move-to-cloud.sh prepare you@example.com remote.example.com
```

The script accepts any network card, sets the address and the certificate, and starts requiring two-step verification. If a `WARNING` shows up, solve it before going on. Then turn the VM off with `sudo poweroff`, and leave it off.

To use the local VM again, start it and run `bash scripts/move-to-cloud.sh undo`.

## Export the disk

In PowerShell as administrator, on the Hyper-V host:

```powershell
Get-VM
mkdir C:\mesh-export
Convert-VHD -Path (Get-VMHardDiskDrive -VMName "VM-NAME").Path -DestinationPath C:\mesh-export\meshcentral.vhdx -VHDType Dynamic
Get-VHD C:\mesh-export\meshcentral.vhdx | Format-List VhdType,ParentPath,FileSize
```

`ParentPath` must be empty. Then compress it with a password:

```powershell
& "C:\Program Files\7-Zip\7z.exe" a -p -mhe=on C:\mesh-export\meshcentral.7z C:\mesh-export\meshcentral.vhdx
```

> [!WARNING]
> The disk holds the accounts and private keys of the server. Send it encrypted, send the password through another channel, and delete the copies when the new VM is running.

## Create the VM at the provider

| Item | Value |
| --- | --- |
| System | The Ubuntu already on the disk, not a new one |
| Firmware | UEFI |
| Secure Boot | Off, or with the "Microsoft UEFI Certificate Authority" template |
| Size | 2 vCPU, 4 GB of memory, 50 GB of disk |
| Network | DHCP, with a fixed public IPv4 |

If the provider does not take VHDX, convert it:

```bash
qemu-img convert -p -f vhdx -O qcow2 meshcentral.vhdx meshcentral.qcow2
```

Open these ports:

| Port | From | What for |
| --- | --- | --- |
| 443/TCP | The whole internet | Panel and client computers |
| 80/TCP | The whole internet | Issuing and renewing the certificate. Keep it open |
| 22/TCP | Your IP only | SSH |

Create an A record for `remote.example.com` with the public IP of the VM, and no AAAA record. On Cloudflare, use "DNS only".

## Get the certificate

On the new VM, once DNS points to it:

```bash
bash scripts/move-to-cloud.sh activate
```

The script checks DNS, gets a free certificate from Let's Encrypt and shows its issuer and expiry date. Renewal is automatic.

## Test before installing on clients

- [ ] The address opens without a certificate warning, from another network
- [ ] Two-step verification is on for every account
- [ ] The VM restarts and the panel comes back by itself
- [ ] The daily backup or snapshot is on at the provider
- [ ] The password of the VM user was changed
- [ ] An agent installed on one of your own computers shows up online, from another network
- [ ] Desktop, Terminal and Files work on it
- [ ] The computer restarts and returns to the panel
- [ ] The antivirus did not block the agent

Use only agents downloaded from the new address.
