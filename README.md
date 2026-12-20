# NexusPanel 1.1.2 (development)

NexusPanel is a Minecraft server management panel with a web console, file
manager, backups, server configuration, and local repair tools. Linux game
servers run under the ASF (Advanced Sandbox Fabric) isolation system, using
per-server identities and kernel controls.

## What's in the current version

- Streaming AI chat, provider reasoning where supplied, custom API endpoints,
  OpenCode CLI integration, and a mobile fullscreen workspace.
- Optional encrypted named conversations, task plans, and bounded parallel
  independent tool calls. Full-access sessions follow panel login expiry.
- Linux process-group cancellation, streamed terminal output, and virtualized
  console rows with filtering and copying.
- Faster file-list rendering and structured NexusSearch web, page and image
  discovery tools. NexusSearch is a separately deployed service on localhost
  port 3005; it is not bundled with this release.
- Optional external crash candidate ranking, with existing local validation
  and restart limits retained.
- All automated regression tests passed. Live OpenCode inference, full
  physical-device verification, dynamic page rendering and image-pixel model
  analysis remain incomplete. This is a preview, not the stable update channel.

## Install on a Linux VPS

Use a supported systemd-based Linux host. The latest published installer is
v1.1.1. It installs dependencies, sets up the service, and installs the local
Needle repair runtime by default. For the current development checkout, use the
manual setup below.

**Normal edition:**

```bash
curl -fsSL https://github.com/Sarvesh12341234/Nexus-panel/releases/download/v1.1.1/nexuspanel-normal-v1.1.1-linux-installer.sh -o nexuspanel-install.sh
sudo bash nexuspanel-install.sh
```

**Host edition:**

```bash
curl -fsSL https://github.com/Sarvesh12341234/Nexus-panel/releases/download/v1.1.1/nexuspanel-host-v1.1.1-linux-installer.sh -o nexuspanel-host-install.sh
sudo bash nexuspanel-host-install.sh
```

Run `sudo nexuspanel setup-url` to get the single-use owner setup link. Replace
`YOUR_VPS_IP` with the address of your panel. The
panel listens on port **3000** by default; configure your firewall and reverse
proxy for your deployment. To skip the optional Needle runtime, run the
installer with `sudo env NEXUSPANEL_INSTALL_AI=no bash nexuspanel-install.sh`.

The release installers use the `v1.1.1` source tag by default. The Linux panel
service currently runs as root to provision separate locked server identities
and ACLs; game servers run under those separate identities. Starts fail closed
when the required ASF isolation or identity checks do not succeed.

## Requirements

- Linux with systemd, cgroup v2 CPU and memory controllers, Landlock ABI 3+, and
  kernel-enforced TCP and UDP port isolation for isolated game-server execution.
  On kernels without native UDP bind controls, systemd's cgroup BPF socket-bind
  policy must be available. ASF verifies both protocols before launching games.
- Node.js `>=22.5.0` and `<25`, and npm `>=10` for manual installation.
- Git LFS for the bundled model, Python 3 and a virtual environment for
  Needle, a C compiler for ASF, and POSIX ACL tools. The installer attempts
  to install the required packages.
- Windows can run the panel for management. Game-server execution and automated
  Forge installation require ASF on Linux. Run [`install.bat`](install.bat)
  from a Windows checkout with Node.js installed, then run `npm start`.

## Features

- Manage servers and view the live console, status, and resource metrics.
- Browse files, search names and text, edit supported files, upload in chunks,
  and manage archives. Browsing and downloading remain available while a
  server runs; most file changes require it to be stopped. Plugin configuration
  files under `plugins/<plugin>/` can be edited live, subject to plugin behavior.
- Manage software, server properties, whitelist, plugins, backups, network
  allocations, database connections, admins, and panel settings.
- Provision per-server databases on an existing MySQL/MariaDB host; NexusPanel
  does not install or host the database server for you.
- Use the repair preview and bounded repair tools. The local Needle repair
  model routes confirmed diagnostic candidates; it is not an unrestricted
  autonomous repair agent. See [Needle setup and limitations](ai/needle2/README.md).

## Optional AI chat

The owner can enable AI chat in Settings, select OpenAI, NVIDIA or Anthropic,
and enter a provider model ID and API key. The key is encrypted on the panel;
keep the panel data directory and its `ai-chat.secret` file together in backups.
On the first visit to the AI section, choose a separate password of at least
12 characters. Unlocks and in-memory chat history expire after ten minutes.

The assistant works on the selected server: it can inspect text files, logs,
server status and panel events, edit text files while the server is stopped,
send server console commands, and run a small set of diagnostic commands.
These operations can change server data. The provider receives chat messages
and any file or log content the assistant reads, and provider usage may incur
charges. Terminal access is limited to diagnostics, and repairs depend on the
model and available tools; successful repair is not guaranteed. This optional
cloud feature is separate from the local Needle repair model.

Owners can optionally enable **AI full access** in Settings using the AI chat
password. It allows the assistant to run shell commands with the panel service
account's privileges, starting in the selected server directory. On a standard
Linux installation the service runs as root, so those commands can access and
modify the entire VPS, including panel settings and other servers. Enable it
only for a trusted provider. Disabling AI chat also disables full access;
changing the full-access setting locks current AI sessions.

## Update and administration

```bash
sudo nexuspanel status
sudo nexuspanel logs
sudo nexuspanel doctor
sudo nexuspanel asf status
sudo nexuspanel asf rebuild
sudo nexuspanel restart
sudo nexuspanel setup-url       # only before the first owner is created
sudo nexuspanel update
nexuspanel help
```

`nexuspanel permissions repair` repairs panel-managed storage. ASF verifies
and repairs server ACLs when each stopped server starts.

The updater preserves server files, panel data, backups, and configuration.
See [updater documentation](update/README.md) for details and tag overrides.
Installations created from a source archive need Git and Git LFS to retrieve
the bundled repair model.

To configure database provisioning, create `/etc/nexuspanel/database.env`:

```ini
NEXUSPANEL_DB_HOST=127.0.0.1
NEXUSPANEL_DB_PORT=3306
NEXUSPANEL_DB_USER=nexuspanel_admin
NEXUSPANEL_DB_PASSWORD=replace-with-a-long-random-secret
NEXUSPANEL_DB_ALLOWED_HOST=trusted-game-server-host
NEXUSPANEL_DB_PUBLIC_HOST=database-address-visible-to-game-servers
```

Restrict access to that file and restart the service. The database admin needs
permission to create and remove the databases and users NexusPanel provisions.
Rotating a database password requires updating the game-server configuration.

## Manual development setup

```bash
git lfs install
git clone https://github.com/Sarvesh12341234/Nexus-panel.git
cd Nexus-panel
git lfs pull
npm ci
npm run foreground
```

For a Linux systemd service, run `sudo npm run service:install` and then
`sudo nexuspanel setup-url`. To configure the port on the first installation,
run `sudo env PORT=8080 npm run service:install`. The repair model needs the pinned Python runtime;
see the [Needle documentation](ai/needle2/README.md) for setup and evaluation.

To install all Linux dependencies and the service from this checkout, run:

```bash
sudo env NEXUSPANEL_REF=local NEXUSPANEL_INSTALL_DIR="$PWD" \
  bash installers/nexuspanel-normal-v1.1.1-linux-installer.sh
```

For the host edition, use `installers/nexuspanel-host-v1.1.1-linux-installer.sh`
with the same variables.

## Testing and project layout

```bash
npm test
npm run test:exploit
npm run build:asf
sudo npm run audit:asf
```

`backend/` contains the API and runtime, `frontend/` the web interface,
`native/` the ASF and host-agent sources, `models/` the repair model,
`tests/` the regression tests, and `installers/` and `update/` the deployment
scripts. See the [ASF protocol](docs/ASF-PROTOCOL.md) for isolation details.

## License

NexusPanel is MIT licensed. The repair model is derived from
[Cactus Compute Needle 2](https://huggingface.co/Cactus-Compute/needle2); see
its upstream license and the [model documentation](ai/needle2/README.md).

### AI agent runtime (v1.1.1 development)

- Reconnectable chat streams replay bounded missed events rather than resubmitting the prompt. Full-access owners can opt into a background turn (maximum 30 minutes), and a returning chat displays the current response, recent tool states, task plan and cancellation/steering controls. Standard reconnect grace remains 60 seconds. Logout, session revocation, or disabling AI still cancels authorization.
- Native API steering is applied at model/tool boundaries. OpenCode instructions are queued for a subsequent CLI invocation in the existing session, not injected into a running command. The CLI continuation budget is four invocations within the turn budget.
- Transient provider HTTP failures are retried up to three attempts before executing tools. Incomplete provider streams fail visibly. Tool mutations are never automatically replayed.
- Save conversation history to retain encrypted checkpoint text and task lists. A backend restart marks saved in-progress checkpoints as interrupted; resume explicitly after verifying actual server state. No background process or uncertain file mutation is automatically restarted.
- Native full-access turns permit up to 80 model rounds. Older conversation context and tool output are compacted within bounded budgets. Four new server-scoped read-only tools support directory pagination, line ranges, text-file SHA-256 and bounded recursive literal search.
- AI Settings can install the pinned compatible OpenCode 1.19.5 binary on glibc Linux x64 or arm64 after an unlocked owner explicitly confirms. The package integrity is pinned and verified, no npm postinstall scripts run, and the global CLI is not replaced. An explicitly configured executable overrides the managed installer. Live provider availability is independent of CLI installation.

`npm run test:ai` includes isolated runtime fixtures. To exercise the real 65-second disconnect case, run `NEXUS_RUNTIME_LONG_RECONNECT=1 node tests/ai-runtime.test.js`.

The coding workspace also adds 12 native tools: `read_multiple_files`, `workspace_tree`, `glob_files`, `compare_files`, `preview_file_edit`, `apply_file_edit`, `create_text_file`, `copy_text_file`, `validate_config_file`, `find_code_symbols`, `file_line_count`, and `directory_inventory`. The tools retain the selected server's path restrictions; writes require the stopped-server file-operation lock. Exact edits reject stale SHA-256 hashes, ambiguous matches and overlapping replacements, atomically replace text, and verify the resulting hash. New files and copies cannot overwrite existing destinations. The UI displays escaped added/removed line previews; these are bounded changed-region diffs, not Git unified patches. Source declaration detection is heuristic and supported files are limited to editable UTF-8 text up to 128 KB. Full-access terminal use remains subject to the existing authorization and command lifecycle. `npm run test:ai` includes a dedicated workspace fixture suite.
