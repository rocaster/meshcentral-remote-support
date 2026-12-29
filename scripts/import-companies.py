#!/usr/bin/env python3
"""Create one MeshCentral device group per company listed in a CSV file.

Runs on the Docker host. Without --apply it only shows what would be created.
Groups that already exist are skipped, so it is safe to run it again.

  python3 import-companies.py companies.csv
  python3 import-companies.py companies.csv --apply
"""
import argparse
import csv
import getpass
import io
import json
import os
import pwd
import re
import subprocess
import sys
import unicodedata

MAX_NAME = 128  # MeshCentral limit for a device group name

# Runs inside the container, with the WebSocket library MeshCentral ships with.
# It speaks the same protocol as meshctrl.js, but does everything in a single
# login, so a one-time 2FA code is enough. Credentials arrive through stdin and
# never show up in arguments, environment variables or files.
NODE_CLIENT = r"""
const fs = require('fs');
const root = '/opt/meshcentral/';
const WebSocket = require('module').createRequire(root + 'meshcentral/meshctrl.js')('ws');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const b64 = (s) => Buffer.from(s).toString('base64');
const out = (o) => fs.writeSync(1, JSON.stringify(o) + '\n');
const fail = (code, detail) => { out({ type: 'error', code, detail }); process.exit(0); };

let url = input.url;
if (!url) {
  let settings = {};
  try {
    const raw = JSON.parse(fs.readFileSync(root + 'meshcentral-data/config.json', 'utf8')).settings || {};
    for (const k of Object.keys(raw)) { settings[k.toLowerCase()] = raw[k]; }
  } catch (ex) { }
  url = (settings.tlsoffload ? 'ws' : 'wss') + '://127.0.0.1:' + (settings.port || 443);
}
const auth = [b64(input.user), b64(input.password)];
if (input.token) { auth.push(b64(input.token)); }

// The certificate is not verified: by default this is a loopback connection.
const ws = new WebSocket(url.replace(/\/+$/, '') + '/control.ashx',
  { rejectUnauthorized: false, headers: { 'x-meshauth': auth.join(',') } });

let timer = null, pending = null;
const send = (o) => {
  clearTimeout(timer);
  timer = setTimeout(() => fail('timeout'), 30000);
  ws.send(JSON.stringify(Object.assign({ responseid: 'import' }, o)));
};
const next = () => {
  pending = input.create.shift();
  if (pending == null) { out({ type: 'done' }); process.exit(0); }
  send({ action: 'createmesh', meshname: pending, meshtype: 2 });
};
timer = setTimeout(() => fail('timeout'), 30000);
ws.on('open', () => send({ action: 'meshes' }));
ws.on('error', (ex) => fail('connection', ex.message));
ws.on('close', () => fail('closed'));
ws.on('message', (data) => {
  let m; try { m = JSON.parse(data.toString()); } catch (ex) { return; }
  if (m.action === 'close') { fail(m.msg === 'tokenrequired' ? 'token' : (m.cause || 'closed'), m.msg); }
  // The 'meshes' answer carries no responseid; it is asked for only once.
  if (m.action === 'meshes') {
    out({ type: 'groups', names: (m.meshes || []).map((x) => x.name) });
    next();
  } else if (m.action === 'createmesh' && m.responseid === 'import') {
    out({ type: 'created', name: pending, result: m.result });
    next();
  }
});
"""

ERRORS = {
    "noauth": "Login refused. Check the user name, password and 2FA code.",
    "locked": "This account is locked in MeshCentral.",
    "banned": "Too many failed logins. Wait a few minutes and try again.",
    "notools": "This account is not allowed to use command line tools.",
    "timeout": "MeshCentral did not answer in time.",
    "connection": "Could not connect to MeshCentral inside the container.",
}


def die(message):
    sys.exit("ERROR: " + message)


def clean(text):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text)).strip()


def key(name):
    """Used to compare names: ignores case and extra spaces, keeps accents."""
    return clean(name).casefold()


def read_csv(path, delimiter=None):
    """Return (rows, encoding, delimiter) for Excel, Google Sheets or plain CSV."""
    try:
        with open(path, "rb") as f:
            raw = f.read()
    except OSError as ex:
        die(f"cannot read {path}: {ex.strerror}")
    if raw[:4] == b"PK\x03\x04":
        die("this is an Excel workbook (.xlsx), not a CSV. Save it as CSV first.")
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        encoding = "utf-16"
    else:
        encoding = "utf-8-sig"
        try:
            raw.decode(encoding)
        except UnicodeDecodeError:
            encoding = "cp1252"  # what Excel writes on Windows in many languages
    text = raw.decode(encoding, errors="replace")

    hint = re.match(r"sep=(.)\r?\n", text, re.I)  # optional Excel first line
    if hint:
        text = text[hint.end():]
        delimiter = delimiter or hint.group(1)

    def parse(d):
        rows = csv.reader(io.StringIO(text, newline=""), delimiter=d)
        return [r for r in rows if any(c.strip() for c in r)]

    if not delimiter:
        # The right delimiter is the one that splits the first line the most.
        delimiter = max(";,\t|", key=lambda d: len((parse(d) or [[]])[0]))
    return parse(delimiter), encoding, delimiter


def pick_column(header, sample, wanted):
    if wanted is None:
        if len(header) == 1:
            return 0
        print("\nWhich column has the company name?")
        for i, title in enumerate(header):
            example = clean(sample[i]) if i < len(sample) else ""
            print(f"  {i + 1}. {clean(title) or '(no title)'}   e.g. {example[:50]}")
        try:
            wanted = input("Column number: ")
        except EOFError:
            die("no column chosen. Use --column NAME or --column NUMBER.")
    for i, title in enumerate(header):
        if key(title) == key(wanted):
            return i
    if wanted.strip().isdigit() and 1 <= int(wanted) <= len(header):
        return int(wanted) - 1
    die(f"column '{wanted}' not found. Columns: " + ", ".join(map(clean, header)))


def docker_command():
    probe = ["docker", "ps", "-q"]
    try:
        ok = subprocess.run(probe, capture_output=True).returncode == 0
    except FileNotFoundError:
        die("docker was not found. Run this script on the MeshCentral server.")
    return ["docker"] if ok else ["sudo", "docker"]


def talk(command, payload):
    """Run the client in the container and return the messages it printed."""
    run = subprocess.run(command, input=json.dumps(payload).encode(), stdout=subprocess.PIPE)
    messages = []
    for line in run.stdout.decode("utf-8", "replace").splitlines():
        try:
            messages.append(json.loads(line))
        except ValueError:
            pass
    if not messages:
        die("could not run the client in the container. Is MeshCentral up?")
    return messages


def main():
    owner = os.environ.get("SUDO_USER")
    home = pwd.getpwnam(owner).pw_dir if owner else os.path.expanduser("~")
    p = argparse.ArgumentParser(description="Create a MeshCentral device group per company in a CSV.")
    p.add_argument("csv", help="path to the CSV file")
    p.add_argument("--apply", action="store_true", help="create the groups (default: only simulate)")
    p.add_argument("--column", help="name or number of the company column (default: ask)")
    p.add_argument("--no-header", action="store_true", help="the first line is already a company")
    p.add_argument("--delimiter", help="column separator (default: detect)")
    p.add_argument("--user", help="MeshCentral user name (default: ask)")
    p.add_argument("--compose", default=os.path.join(home, "meshcentral/compose.yaml"))
    p.add_argument("--service", default="meshcentral")
    p.add_argument("--url", help="server URL as seen from the container, e.g. wss://127.0.0.1:443")
    args = p.parse_args()

    if args.delimiter and len(args.delimiter) != 1:
        die("--delimiter must be a single character.")
    rows, encoding, delimiter = read_csv(args.csv, args.delimiter)
    if not rows:
        die("the CSV is empty.")
    header = [f"Column {i + 1}" for i in range(len(rows[0]))] if args.no_header else rows.pop(0)
    if not rows:
        die("the CSV has a header but no companies.")
    print(f"File: {args.csv} ({len(rows)} rows, {encoding}, separator {delimiter!r})")
    column = pick_column(header, rows[0], args.column)
    print(f"Company column: {clean(header[column])}")

    companies, repeated, too_long, blank = {}, [], [], 0
    for row in rows:
        name = clean(row[column]) if column < len(row) else ""
        if not name:
            blank += 1
        elif len(name) > MAX_NAME:
            too_long.append(name)
        elif key(name) in companies:
            repeated.append(name)
        else:
            companies[key(name)] = name
    if not companies:
        die("no company names in that column.")

    if not os.path.isfile(args.compose):
        die(f"{args.compose} not found. Point to it with --compose.")
    client = docker_command() + ["compose", "-f", args.compose, "exec", "-T",
                                 args.service, "node", "-e", NODE_CLIENT]
    user = args.user or input("\nMeshCentral user: ").strip()
    login = {"user": user, "password": getpass.getpass("MeshCentral password: "),
             "token": "", "url": args.url}

    def session(create):
        """Log in, asking for a 2FA code only if the server wants one."""
        login["token"] = ""
        while True:
            messages = talk(client, dict(login, create=create))
            error = next((m for m in messages if m["type"] == "error"), None)
            if error and error["code"] == "token" and not login["token"]:
                login["token"] = input("2FA code: ").strip()
                if login["token"]:
                    continue
            return messages, error

    def explain(error):
        if error["code"] == "token":
            return "The 2FA code was not accepted."
        return ERRORS.get(error["code"], f"MeshCentral closed the connection ({error.get('detail')}).")

    messages, error = session([])
    if error:
        die(explain(error))
    existing = {key(n) for m in messages if m["type"] == "groups" for n in m["names"]}
    new = [n for k, n in companies.items() if k not in existing]

    print(f"\nTo create ({len(new)}):")
    for name in new:
        print(f"  + {name}")
    print(f"Already in MeshCentral: {len(companies) - len(new)}")
    if repeated:
        print(f"Repeated in the CSV, counted once ({len(repeated)}): " + "; ".join(repeated))
    if too_long:
        print(f"Skipped, longer than {MAX_NAME} characters ({len(too_long)}): " + "; ".join(too_long))
    if blank:
        print(f"Rows without a name: {blank}")

    if not new:
        print("\nNothing to create.")
        return
    if not args.apply:
        print("\nSimulation only, nothing was created. Add --apply to create the groups.")
        return
    if input(f"\nCreate {len(new)} groups? [y/N] ").strip().lower() not in ("y", "yes"):
        print("Cancelled, nothing was created.")
        return

    messages, error = session(new)
    done = [m for m in messages if m["type"] == "created"]
    failed = [m for m in done if m["result"] != "ok"]
    print(f"\nCreated: {len(done) - len(failed)} of {len(new)}")
    for m in failed:
        print(f"  ! {m['name']}: {m['result']}")
    if error:
        print("Stopped early: " + explain(error))
        print("Run it again to continue; groups already created are skipped.")
    if failed or error:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelled.")
