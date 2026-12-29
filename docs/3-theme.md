# 3. Apply the theme

On the VM, from the folder of this repository:

```bash
bash theme/theme.sh
```

Wait about 30 seconds and open the panel with Ctrl+F5. The script keeps a copy of `config.json` and does not change companies, accounts or the server address.

To go back to the look from before:

```bash
bash theme/theme.sh undo
```

## Use your own brand

"Acme IT Support" is a placeholder. To replace it:

1. Edit [`theme/brand.json`](../theme/brand.json): name, logo text, tagline, login text and image colors.
2. Edit the colors at the top of [`rs-base.css`](../theme/web/public/styles/rs-base.css). A few chart and border colors are further down, in `rs-panel.css`.
3. Redraw the images. This needs Node.js and Google Chrome, so it is easier on your own computer than on the server:

   ```bash
   cd theme/build
   npm install
   npm run build
   ```

4. Copy the `theme` folder to the VM and run `theme.sh` again.

If you already have a logo, skip step 3 and replace these files, keeping their names and sizes:

| File | Size | Where it shows |
| --- | --- | --- |
| `theme/data/rs-logo-login.png` | 640 x 170 | Login page |
| `theme/data/rs-logo-top.png` | 450 x 66 | Top of the panel |
| `theme/web/public/images/rs-logo-top-2x.png` | 900 x 132 | Top of the panel, sharp version |
| `theme/data/rs-login-background.jpg` | 1920 x 1080 | Behind the login page |
| `theme/data/rs-app-512.png` | 512 x 512 | Icon when installed as an app |
| `theme/web/public/favicon.ico`, `favicon-303x303.png` | | Browser tab |

## How it works

MeshCentral serves files from its `meshcentral-web` folder in place of its own, and loads extra styles and scripts through the `customFiles` setting. The theme uses only these two features, so the program itself is not modified.

- `rs-panel.js` names the side menu and adds the counters, the company cards and the search by company.
- `rs-home.js` adds the home page. It uses data the panel already receives, plus one read-only query for recent events. The server card only shows for administrators.

A group called "Unassigned", "No group" or "Sem grupo" is treated as a waiting room: the home page recommends moving its computers to the right company.

Next: [Move to the cloud](4-move-to-cloud.md)
