<img src="design/logo.svg" width="72" alt="">

# Isobath

[Русский](README.md)

A desktop app that shows an SSH server as a small desktop. People who don't know Linux can see what is on a server and how much space it takes; experienced users get a full terminal. Windows 10 and 11 come first, and there is a build for macOS 13 and newer. The interface is in Russian only for now.

![Server list with state, CPU, memory and disk](docs/servers.png)

An isobath is a line of equal depth on a nautical chart. Isobath draws such a chart from each server's host key and uses it in the list and as the background of that server's desktop. Different servers get different charts, so they are hard to mix up, and if the key changes, so does the chart.

## Status

Work in progress: all five planned stages are done, first release is being prepared.

- [x] Local PowerShell inside the app
- [x] SSH with a key, an SSH agent or a password, import from `~/.ssh/config`
- [x] Server list with groups, search and load, server terminal, reconnection
- [x] SFTP file explorer: tree, text and image preview, downloads and uploads that resume after a dropped connection
- [x] Desktop: movable windows remembered per server, load charts, a disk map that explains what is safe to clean
- [x] Windows installer, no admin rights needed
- [x] macOS build for Apple Silicon and Intel
- [x] NVIDIA and AMD GPUs in the server list
- [x] Dark theme, animated background, updates
- [x] Docker containers: state, load, logs, start, stop and restart
- [x] Git repositories: branch, changes, history and fast-forward updates

Jump hosts (`ProxyJump`) and one-time codes are not supported yet.

## Running

Node.js 22.12 or newer is required. Installers are on the [releases page](https://github.com/kazuhaa99/isobath/releases).

```powershell
git clone https://github.com/kazuhaa99/isobath.git
cd isobath
npm install
npm run dev
```

## What it does on your servers

On launch Isobath connects to every server in the list. On each one it reads the load every three seconds (`/proc/stat`, `/proc/meminfo`, `df`) and, on connecting but at most once every six hours, measures folder sizes with `du` at the lowest priority. If the server has GPUs, they are read every five seconds: NVIDIA with `nvidia-smi`, AMD from `/sys/class/drm`. These commands are read-only and run without `sudo`.

While the load window is open it also reads the process list from `/proc`. The disk map runs `du -x` at the lowest priority: on its own only the first time, then on request. Stopping it also stops `du` on the server. Clean-up commands are only typed into the terminal, you run them.

While the containers window is open the app reads `docker ps` and `docker stats`. Containers are started, stopped or restarted only when you press the button; without `docker` group membership the window offers sudo. The Git window looks for repositories in the usual folders and updates them only on request with `git pull --ff-only`.

Files are read over SFTP, one folder at a time and only when you open it. A closed folder such as `/var/lib/docker` can be opened with an explicit “open as administrator” button. The app then runs `sudo sftp-server -R`, where `-R` means read-only, so it cannot change anything as root. The sudo password stays in memory until you turn this off, disconnect or quit. Uploading is the only action that changes the server, and the app first lists what will be added and what will be replaced. A file is uploaded under a temporary name and moved into place once complete. Whole folders cannot be transferred yet.

## Security

- On first connection the app shows the host key fingerprint and waits for you to confirm it. Neither the user name nor the password is sent before that.
- If the host key changes, the connection stops. A new key is never accepted automatically.
- Only the path to your private key is stored. Passwords and passphrases are encrypted by the system (Electron safeStorage), or not saved at all if it can't do that.
- The window is sandboxed, with no Node.js and no network access, and every request it makes is validated.
- After a dropped connection a new shell opens; earlier commands are not repeated.
- On launch and every six hours the app asks GitHub whether a new version is out and sends nothing about you or your servers. Windows installs updates by itself; on a Mac the app offers a download, because macOS only lets Apple-signed apps update themselves.
- No telemetry. Passwords, keys and terminal output are never logged.

## Development

`npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `npm run dist` (Windows installer), `npm run dist:mac` (two `.dmg` files, run it on a Mac). The macOS build is not signed by Apple: on first launch allow it in System Settings → Privacy & Security → Open Anyway. `test:e2e` needs Windows and Docker: test SSH servers run in containers that listen on 127.0.0.1 only.

## License

[MIT](LICENSE). IBM Plex fonts are under the [SIL Open Font License](design/src/vendor/licenses/ibm-plex-OFL.txt), Lucide icons under [ISC](design/src/vendor/licenses/lucide.txt).
