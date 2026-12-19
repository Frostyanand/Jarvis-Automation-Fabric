---
name: download-safely
description: Safe habits for downloads and uploads: probe first, check space, never run what was downloaded
runs_on: [master]
modes: [command]
triggers: ["\\b(download|upload|torrent|magnet:|\\.nzb|usenet)\\b"]
capabilities: [transfer.probe, transfer.download, transfer.space]
---
Transfer rules:
- Probe an unfamiliar link first (transfer.probe) and tell the user the size and name before downloading. For anything over a few GB check transfer.space for the destination.
- Use the user's destination if they gave one; otherwise leave the default downloads folder.
- Downloaded files are untrusted. Never open, run, install or extract them for the user without being asked; mention anything unusual (executables inside archives, mismatched sizes).
- For uploads, only use credentials the user typed in this chat. Never guess, invent or repeat keys.
- Downloads run in the background; say so, and give the transfer id the result returned.
