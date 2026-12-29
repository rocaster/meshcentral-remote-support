# 2. Companies and technicians

Each company is a device group. A computer enters the right company when its agent is installed from the **Add Agent** button of that company.

Both scripts ask for the MeshCentral user and password, not the ones of the VM. Without `--apply` they only simulate. They can run many times, because they skip what already exists.

## Create the companies

The list is a CSV file with one company per line, such as [`examples/companies.csv`](../examples/companies.csv). It can be an export from a ticket system: with more than one column, the script asks which one has the name. It reads files saved by Excel and Google Sheets.

```bash
python3 scripts/import-companies.py examples/companies.csv
python3 scripts/import-companies.py examples/companies.csv --apply
```

> [!NOTE]
> A real list of clients is private information. Keep it out of the repository.

## Give the technicians access

This gives the user group "Technicians" access to every company, and creates the group if needed. Run it with the account that created the companies.

```bash
python3 scripts/grant-technicians.py
python3 scripts/grant-technicians.py --apply
```

Then add each technician to the group in the panel, under My Users, without any server administrator permission.

| Action | Technicians can? |
| --- | --- |
| Use Desktop, Terminal and Files | Yes |
| Add agents and configure computers | Yes |
| Rename and delete companies, move computers | Yes |
| Change who can reach each company and invite by link | Yes, it comes with the right to delete |
| Create or remove server users | No |

> [!WARNING]
> Deleting a company also removes its computers, and the panel has no undo. If your technicians do not need it, change `TECHNICIAN` in the script to a smaller set of rights.

## Add a company later

1. Add the name to your CSV file.
2. Run `import-companies.py` with `--apply`.
3. Run `grant-technicians.py` with `--apply`, so technicians see the new company.

Next: [Apply the theme](3-theme.md)
