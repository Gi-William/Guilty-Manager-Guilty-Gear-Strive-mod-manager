# Changelog

## 1.0.0 — 2026-12-18
First public release. Based on earlier private builds.

- New name, logo and app icon: **Guilty Manager**.
- Missing `.sig` files are created automatically (copied from the game's own `.sig`) when installing, updating, importing, activating, and when the app starts. Mods installed earlier without a `.sig` are repaired on startup.
- Fixed: a mod downloaded from GameBanana as a bare `.pak` (not inside a `.zip`/`.rar`) failed to install.
- The app now identifies itself to GameBanana as `GuiltyManager/<version>` instead of pretending to be a browser.
- Data folder renamed to `%APPDATA%\Guilty Manager`. Data from the previous folder (`ggst-mod-manager`) is moved automatically.
- Removed bundled Arc System Works artwork and font. Character pickers now show initials and headings use Barlow Condensed.
- Added an "About" section in Settings, documentation, license and third-party notices.
