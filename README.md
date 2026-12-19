<p align="center"><img src="assets/logo.png" alt="Guilty Manager" width="420"></p>

# Guilty Manager

Unofficial mod manager for **Guilty Gear -Strive-** (Windows). Browse and download mods from [GameBanana](https://gamebanana.com), keep them in a library, set their load priority, and switch between sets of mods with profiles.

> **Not affiliated** with Arc System Works, GameBanana or Valve. Mods belong to their authors. Use mods at your own risk.

## Features

- **Explore GameBanana:** search, sort, and filter by character, type and adult-content setting; hide mods you already have.
- **Download queue** with automatic retries, and a check for mod updates.
- **Library:** turn mods on/off, drag cards to set priority (#1 wins on conflicts), and see which mods modify the same files (it reads the contents of each `.pak`).
- **Import** your own `.zip`, `.rar`, `.7z` or `.pak` files.
- **Missing `.sig` fixed automatically:** many mods ship only a `.pak`, but the game needs a `.sig` with the same name. Guilty Manager creates it by copying the game's own `.sig`.
- **Profiles:** create, duplicate, rename, color, and export/import them as JSON.
- **Play** with or without mods through Steam. "Play without mods" turns all mods off first. It also detects when the game is open and can close it.
- Three window layouts. The interface is in **Spanish**.

## Install

1. Download the `.zip` from the releases page you got this from and extract it anywhere.
2. Open `Guilty Manager.exe`. Nothing needs to be installed.
3. On first run it tries to find the game through Steam. If it can't, set the game folder in **Settings**.

Mods are activated by copying them to `RED\Content\Paks\~mods` inside the game folder as `NNN_name_P.pak` / `.sig`. The game must be closed to activate, deactivate or reorder mods.

## Your data and privacy

- The library, profiles and settings are stored in `%APPDATA%\Guilty Manager`. To remove everything, deactivate your mods and delete that folder.
- The app only connects to `gamebanana.com`. It has no telemetry, no accounts and no ads. It identifies itself with the user agent `GuiltyManager/<version>`.
- It does not host or redistribute mods: they are downloaded from GameBanana. Please support the authors on their GameBanana pages.

## Online play

Mods are local changes to your game. They can cause problems online or in ranked. When in doubt, use **Play without mods**.

## Credits

- Idea and direction: **Gi-William** — https://github.com/Gi-William
- Code written with the help of **Claude** (Anthropic).
- Mods and their art belong to their authors on GameBanana.
- Third-party software and fonts: see `THIRD-PARTY-NOTICES.txt`.

## Run / build from source

Requirements: [Node.js](https://nodejs.org) and Windows (the app uses Windows tools to find Steam and detect the running game).

```bash
npm install
npm start
```

The Windows release is Electron 33.2.1 for Windows (x64) with this folder placed in `resources/app` (including `node_modules` with the two runtime dependencies).

## License

MIT — see `LICENSE`.
