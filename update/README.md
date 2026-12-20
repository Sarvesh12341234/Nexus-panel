# NexusPanel Safe Update

Run the updater from the existing installation. It updates application code,
installs dependencies, and restarts the service without deleting the install
directory.

```bash
cd /opt/nexuspanel
sudo bash update/update.sh
```

The updater works with Git checkouts and source archives. It defaults to the
currently installed version. Set `NEXUSPANEL_UPDATE_TAG` explicitly to switch
releases. For a source archive, the updater downloads the selected tag and
overlays its tracked files. For a Git installation, commit or stash tracked
changes before running the updater.

These existing paths and files are preserved:

- `servers/`, `data/`, `backups/`, `backupfolder/`, and `software/`
- `node_modules/`, `.env`, and updater snapshots in `update/backups/`
- Other files not present in the downloaded release remain in place

Before changing application code, the updater saves a timestamped code snapshot
under `update/backups/`. On failure it restores that snapshot and restarts the
service. The update does not remove old code files absent from the new release;
this avoids deleting unknown user files.

To select a different release tag or repository:

```bash
sudo env NEXUSPANEL_UPDATE_TAG=v1.1.1 \
  NEXUSPANEL_REPO_URL=https://github.com/Sarvesh12341234/Nexus-panel.git \
  bash update/update.sh
```
