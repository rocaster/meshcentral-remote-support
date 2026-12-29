# <img src="docs/images/icon.png" width="36" alt=""> MeshCentral Remote Support

A self-hosted remote support server for IT teams, from an empty VM to a branded panel. Built on [MeshCentral](https://github.com/Ylianst/MeshCentral), with one group per client company, access for technicians and a new look.

**[Before and after](#before-and-after)** · [From lab to production](#from-lab-to-production) · [Step by step](#step-by-step) · [Scripts](#scripts) · [How it was built](#how-it-was-built)

## Before and after

The same server and the same computers, right after installing and with the theme applied.

![My Devices: stock MeshCentral above, themed version below](docs/images/before-after-devices.png)

![Login page before and after](docs/images/before-after-login.png)

![Page of one computer before and after](docs/images/before-after-computer.png)

<sub>All data is made up. The screenshots show the real MeshCentral 1.3.3 panel in a test environment, with fictional companies, computers and activity. "Acme IT Support" is a placeholder brand.</sub>

### What the theme adds

**A home page.** The first screen after login, inspired by Azure Advisor: numbers, recommendations and charts, all from data MeshCentral already has.

![Home page with indicators, recommendations and charts](docs/images/home.png)

| | Stock | With the theme |
| --- | --- | --- |
| First screen | Device list | Home page with recommendations, activity and server status |
| Side menu | Icons only | Icons and names |
| Companies without computers | Two lines each | Compact cards, with buttons to add or invite |
| Search | Computers | Computers and companies, ignoring accents |
| Counters | None | Companies, computers, online and offline, used as filters |
| Language | | English and Brazilian Portuguese, following the panel |

![Companies without computers as compact cards](docs/images/companies.png)

![Search that also finds companies](docs/images/search.png)

## From lab to production

The server was created in a local Hyper-V VM and changed there until everything worked: installation, companies, technician access and theme. Only then would it go to the cloud. The plan is to move the VM itself instead of installing everything again, so production starts from the same server that was tested.

```mermaid
flowchart LR
    subgraph lab [Local VM, done]
        A[Create the server] --> B[Make the changes] --> C[Working in the lab]
    end
    subgraph cloud [Cloud, planned]
        D[Export the VHD] --> E[Upload it to the cloud] --> F[Fixed public IP] --> G[Point the DNS to it] --> S[SSL certificate] --> H[Production]
    end
    C --> D
```

| Stage | Why it matters | Status |
| --- | --- | --- |
| Build and adjust in a local VM | Mistakes stay in the lab, away from client computers | Done |
| Export the VHD and upload it | Accounts, companies and theme go along with the disk | Planned |
| Fixed public IP | The lab VM changed address and the panel stopped accepting logins | Planned |
| DNS name pointing to that IP | Agents store a name that stays the same, and the certificate needs it | Planned |
| SSL certificate | Free from Let's Encrypt and renewed automatically, so the panel opens without a browser warning | Planned |
| Production | Agents are installed on client computers only here | Planned |

The guide for the planned stages is [Move to the cloud](docs/4-move-to-cloud.md).

## Step by step

```mermaid
flowchart LR
    A[Create the VM] --> B[Ubuntu and Docker]
    B --> C[Start MeshCentral]
    C --> D[Set the address and close sign-up]
    D --> E[Import the companies]
    E --> F[Give technicians access]
    F --> G[Apply the theme]
    G --> H[Cloud, fixed IP, DNS, SSL and 2FA]
    H --> I[Install agents]
```

1. [Install the server](docs/1-install.md): Hyper-V VM, Ubuntu Server, Docker and MeshCentral.
2. [Companies and technicians](docs/2-companies-and-technicians.md): one device group per company, imported from a CSV file.
3. [Apply the theme](docs/3-theme.md), and replace the placeholder brand with yours.
4. [Move to the cloud](docs/4-move-to-cloud.md): export the VHD to a provider, with a fixed IP, a DNS name and a free SSL certificate.
5. [Troubleshooting](docs/troubleshooting.md): the problems that came up, and what fixed them.

> [!IMPORTANT]
> Do not install agents on client computers before the server has its final address. The installer stores the address, and changing it later disconnects those computers.

## Scripts

Run them on the VM, from the folder of this repository. They expect `compose.yaml` in `~/meshcentral`.

| Script | What it does | How to go back |
| --- | --- | --- |
| `scripts/set-address.sh` | Sets the server address and closes public sign-up | Run again with another address |
| `scripts/import-companies.py` | Creates one device group per company in a CSV file | Simulates unless you add `--apply` |
| `scripts/grant-technicians.py` | Gives a user group access to every company | Simulates unless you add `--apply` |
| `theme/theme.sh` | Applies the theme | `theme/theme.sh undo` |
| `scripts/move-to-cloud.sh` | Prepares the VM for another host and gets the certificate | `scripts/move-to-cloud.sh undo` |

The two Python scripts need nothing beyond Python 3. They ask for the MeshCentral password and a 2FA code, if there is one, and send both through standard input, so they never appear in arguments, environment variables or files.

## How it was built

1. **Choosing the tool.** MeshCentral won over RustDesk because it is free and generates its own agent installers.
2. **A lab VM first.** Everything ran on Hyper-V before any client computer was involved.
3. **Fixing what broke.** The VM ran out of memory, and the panel refused logins when its IP changed. Both are in [Troubleshooting](docs/troubleshooting.md).
4. **Companies from a list.** Dozens of groups by hand would be slow and error-prone, so a script reads a CSV, shows what it would do and only then creates them.
5. **The look, in three rounds.** Colors and logo, then menu, cards and search, then the home page.
6. **Planning production.** With the VM working, the next step was designed around its disk: export the VHD, upload it, fix the IP, point the DNS and install the SSL certificate.

Concept, requirements, decisions and testing on the server by Rokay. Code written with Claude Code as an AI pair programmer.

## Project structure

| Path | Purpose |
| --- | --- |
| `server/compose.yaml` | The MeshCentral container |
| `scripts/` | Address, companies, technicians and cloud |
| `examples/companies.csv` | A fictional list to try the import |
| `theme/brand.json` | Name, texts and image colors of the brand |
| `theme/data/`, `theme/web/` | What is copied to the container: images, styles and scripts |
| `theme/build/` | Redraws the images from `brand.json` |
| `docs/` | The guides |

## Limits

- The theme was tested on MeshCentral 1.3.3. It depends on internal parts of the panel, so check the home page, the cards and the search after each update. If a function changes, the related piece is skipped and the stock layout stays.
- The home page is part of the desktop panel. The mobile site keeps its own layout, with only the login page themed.
- The cloud script was tested in a test environment. The full move has not been done with a real provider yet.
- You own the server: updates, backups and access are up to you.

## Credits and license

[MIT](LICENSE) for the code in this repository. Use it at your own risk.

- [MeshCentral](https://github.com/Ylianst/MeshCentral), Apache License 2.0. This project is not affiliated with it.
- [Montserrat](https://github.com/JulietaUla/Montserrat), SIL Open Font License 1.1. The license is [next to the font files](theme/web/public/styles/rs-montserrat-LICENSE.txt).
- Device icons drawn from [Font Awesome Free](https://fontawesome.com), CC BY 4.0, recolored and placed on tiles.
