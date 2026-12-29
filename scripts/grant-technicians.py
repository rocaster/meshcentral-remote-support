#!/usr/bin/env python3
"""Give a MeshCentral user group access to every device group at once.

Runs on the Docker host. Without --apply it only shows what would change.
The user group is created if it does not exist. Device groups that already
grant access to it are skipped, so run it again whenever new ones are added.

  python3 grant-technicians.py
  python3 grant-technicians.py --apply
"""
import argparse
import getpass
import json
import os
import pwd
import subprocess
import sys
import unicodedata

# Full rights over each device group. MeshCentral only lets full administrators
# of a device group delete it, so a narrower set would not be enough. This gives
# no rights over the server itself.
TECHNICIAN = 0xFFFFFFFF

# Runs inside the container, with the WebSocket library MeshCentral ships with,
# in a single login. Credentials arrive through stdin and never show up in
# arguments, environment variables or files.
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

let timer = setTimeout(() => fail('timeout'), 30000);
let groupId = input.groupId, pending = null;
const send = (o) => {
  clearTimeout(timer);
  timer = setTimeout(() => fail('timeout'), 30000);
  ws.send(JSON.stringify(Object.assign({ responseid: 'grant' }, o)));
};
const next = () => {
  pending = input.grant.shift();
  if (pending == null) { out({ type: 'done' }); process.exit(0); }
  send({ action: 'addmeshuser', meshid: pending, userids: [groupId], meshadmin: input.rights });
};
ws.on('open', () => {
  if (input.createGroup) { send({ action: 'createusergroup', name: input.createGroup }); }
  else if (input.grant.length > 0) { next(); }
  else { send({ action: 'usergroups' }); }
});
ws.on('error', (ex) => fail('connection', ex.message));
ws.on('close', () => fail('closed'));
ws.on('message', (data) => {
  let m; try { m = JSON.parse(data.toString()); } catch (ex) { return; }
  if (m.action === 'close') { fail(m.msg === 'tokenrequired' ? 'token' : (m.cause || 'closed'), m.msg); }
  // The list answers carry no responseid; each one is asked for only once.
  if (m.action === 'usergroups') {
    out({ type: 'usergroups', groups: Object.entries(m.ugroups || {}).map(([id, g]) => ({ id, name: g.name })) });
    send({ action: 'meshes' });
  } else if (m.action === 'meshes') {
    out({ type: 'meshes', groups: (m.meshes || []).map((x) => ({
      id: x._id, name: x.name,
      links: Object.fromEntries(Object.entries(x.links || {}).map(([id, l]) => [id, l.rights])) })) });
    next();
  } else if (m.action === 'createusergroup' && m.responseid === 'grant') {
    if (m.result !== 'ok') { fail('creategroup', m.result); }
    groupId = m.ugrpid;
    out({ type: 'groupcreated' });
    next();
  } else if (m.action === 'addmeshuser' && m.responseid === 'grant') {
    out({ type: 'granted', id: pending, ok: m.success === 1, result: m.result });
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


def key(name):
    """Used to compare names: ignores case, accents and extra spaces."""
    text = unicodedata.normalize("NFD", " ".join(name.split()))
    return "".join(c for c in text if not unicodedata.combining(c)).casefold()


def docker_command():
    try:
        ok = subprocess.run(["docker", "ps", "-q"], capture_output=True).returncode == 0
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


def explain(error):
    if error["code"] == "token":
        return "The 2FA code was not accepted."
    if error["code"] == "creategroup":
        return f"Could not create the user group: {error.get('detail')}"
    return ERRORS.get(error["code"], f"MeshCentral closed the connection ({error.get('detail')}).")


def main():
    owner = os.environ.get("SUDO_USER")
    home = pwd.getpwnam(owner).pw_dir if owner else os.path.expanduser("~")
    p = argparse.ArgumentParser(description="Give a user group access to every MeshCentral device group.")
    p.add_argument("--apply", action="store_true", help="make the changes (default: only simulate)")
    p.add_argument("--group", default="Technicians", help="user group name (default: Technicians)")
    p.add_argument("--reset-rights", action="store_true",
                   help="also change device groups where the user group has different rights")
    p.add_argument("--user", help="MeshCentral user name (default: ask)")
    p.add_argument("--compose", default=os.path.join(home, "meshcentral/compose.yaml"))
    p.add_argument("--service", default="meshcentral")
    p.add_argument("--url", help="server URL as seen from the container, e.g. wss://127.0.0.1:443")
    args = p.parse_args()

    args.group = " ".join(args.group.split())
    if not 1 <= len(args.group) <= 64:
        die("the user group name must have 1 to 64 characters.")
    if not os.path.isfile(args.compose):
        die(f"{args.compose} not found. Point to it with --compose.")
    client = docker_command() + ["compose", "-f", args.compose, "exec", "-T",
                                 args.service, "node", "-e", NODE_CLIENT]
    login = {"user": args.user or input("MeshCentral user: ").strip(),
             "password": getpass.getpass("MeshCentral password: "), "url": args.url}

    def session(**work):
        """Log in, asking for a 2FA code only if the server wants one."""
        payload = dict(login, token="", grant=[], rights=TECHNICIAN)
        payload.update(work)
        while True:
            messages = talk(client, payload)
            error = next((m for m in messages if m["type"] == "error"), None)
            if error and error["code"] == "token" and not payload["token"]:
                payload["token"] = input("2FA code: ").strip()
                if payload["token"]:
                    continue
            return messages, error

    messages, error = session()
    if error:
        die(explain(error))
    user_groups = next(m["groups"] for m in messages if m["type"] == "usergroups")
    meshes = next(m["groups"] for m in messages if m["type"] == "meshes")
    if not meshes:
        die("this account sees no device groups. Use the account that owns them.")

    matches = [g for g in user_groups if key(g["name"]) == key(args.group)]
    if len(matches) > 1:
        die("more than one user group matches: " + ", ".join(g["name"] for g in matches)
            + ". Keep only one in MeshCentral.")
    group = matches[0] if matches else None
    group_id = group["id"] if group else None
    if group:
        print(f"\nUser group: {group['name']} (already exists)")
    else:
        print(f"\nUser group: {args.group} (will be created)")
        if user_groups:
            print("  Existing user groups: " + ", ".join(g["name"] for g in user_groups))
            print("  To use one of them, run again with --group \"NAME\".")

    print("Access: full rights over each device group, including renaming and deleting it.")
    print("No server administrator rights are given.")

    meshes.sort(key=lambda m: key(m["name"]))
    new = [m for m in meshes if group_id not in m["links"]]
    other = [m for m in meshes if m["links"].get(group_id, TECHNICIAN) != TECHNICIAN]
    print(f"\nTo grant access ({len(new)}):")
    for m in new:
        print(f"  + {m['name']}")
    print(f"Already granted: {len(meshes) - len(new) - len(other)}")
    if other:
        action = "will be reset" if args.reset_rights else "left as is, use --reset-rights to change"
        print(f"Granted with different rights ({len(other)}, {action}):")
        for m in other:
            print(f"  ~ {m['name']}")

    todo = new + (other if args.reset_rights else [])
    if not todo:
        print("\nNothing to change.")
        return
    if not args.apply:
        print("\nSimulation only, nothing was changed. Add --apply to make the changes.")
        return
    if input(f"\nChange {len(todo)} device groups? [y/N] ").strip().lower() not in ("y", "yes"):
        print("Cancelled, nothing was changed.")
        return

    messages, error = session(createGroup=None if group else args.group, groupId=group_id,
                              grant=[m["id"] for m in todo])
    done = [m for m in messages if m["type"] == "granted"]
    failed = [m for m in done if not m["ok"]]
    print(f"\nGranted: {len(done) - len(failed)} of {len(todo)}")
    names = {m["id"]: m["name"] for m in todo}
    for m in failed:
        print(f"  ! {names[m['id']]}: {m['result']}")
    if error:
        print("Stopped early: " + explain(error))
        print("Run it again to continue; groups already granted are skipped.")
    if failed or error:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelled.")
