# DaphileTouch

[![Latest release](https://img.shields.io/github/v/release/giiganet/DaphileTouch)](https://github.com/giiganet/DaphileTouch/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![LMS 8.0+](https://img.shields.io/badge/LMS-8.0%2B-lightgrey)

English | [中文](README.zh-CN.md)

A touch-friendly web player for [Daphile](https://www.daphile.com/) and [Lyrion Music Server (LMS)](https://lyrion.org/). It is laid out for an iPad in landscape, like the Music app on the Mac: Now Playing always fills the main area and the library slides out from the sidebar. On a phone it switches to its own layout with a tab bar and a player page.

It installs as an LMS plugin and runs in the browser. Nothing to install on the tablet or phone.

> **Note:** the interface text is in Chinese. The guide below gives the English meaning of each button.

## Screenshots

### iPad

![Now Playing on iPad](docs/screenshots/ipad-now-light.jpg)

<table>
  <tr>
    <td><img src="docs/screenshots/ipad-album-dark.jpg" alt="Album page, dark"></td>
    <td><img src="docs/screenshots/ipad-albums-light.jpg" alt="Albums grid"></td>
  </tr>
  <tr>
    <td align="center">Album page with format tags (dark)</td>
    <td align="center">Albums</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/ipad-bigvu-dark.jpg" alt="Large spectrum, dark"></td>
    <td><img src="docs/screenshots/ipad-folder-light.jpg" alt="Folder loading"></td>
  </tr>
  <tr>
    <td align="center">Large spectrum above the player bar</td>
    <td align="center">Slow folder (network drive) loading</td>
  </tr>
</table>

### iPhone

<table>
  <tr>
    <td><img src="docs/screenshots/iphone-home-light.jpg" alt="Home" width="200"></td>
    <td><img src="docs/screenshots/iphone-player-dark.jpg" alt="Player page" width="200"></td>
    <td><img src="docs/screenshots/iphone-album-light.jpg" alt="Album page" width="200"></td>
    <td><img src="docs/screenshots/iphone-albums-dark.jpg" alt="Albums" width="200"></td>
  </tr>
  <tr>
    <td align="center">Home (queue)</td>
    <td align="center">Player page</td>
    <td align="center">Album page</td>
    <td align="center">Albums</td>
  </tr>
</table>

## Features

### Everywhere

- **Library**: Search, Recently Added, Artists, Albums, Songs, Folders, Playlists and My Favorites. Album pages show file format, bit depth and sample rate (e.g. FLAC 16bit 44.1kHz). Artists, Albums and Songs have their own find box.
- **Adding music never interrupts playback**: tapping a track or **＋** adds it to the end of the queue. **▶ Play** on an album or playlist replaces the queue, and asks first. Tracks already in the queue are marked with a blue badge.
- **Now Playing queue**: tap to play, long-press to reorder, swipe left to remove, save as a new playlist or replace an existing one, clear.
- **My Favorites**: the heart on any track or on the player bar. Favorites are grouped by album, can be played or added at random, and several can be removed at once.
- **Playlists**: play, add to the queue, delete.
- **Converted or missing files**: when a file in your favorites, a playlist or the queue was converted to another format or is gone, the row says so. **Update** fixes the references; music files are never deleted.
- **CD player** (needs the LMS CDplayer plugin): the disc in the drive appears as an album page. Eject or close the tray on Daphile; CD tracks are marked in the queue.
- **Devices**: the AirPlay button moves the queue, track and position to another player (including AirPlay speakers through the AirPlay Bridge plugin). **Combined output** plays the same music on several devices at once.
- **Volume** per device, with mute. Fixed-volume (bit-perfect) devices are greyed out.
- **Spectrum**: tap the progress bar to show a spectrum instead; drag it up for a large one.
- **Gear menu**: rescan or repair the library with a progress ring, combined output, shut down Daphile, and a card when plugin updates are ready to install.
- **Light and dark** follow the system, with a manual switch.

### iPad (landscape)

- Sidebar with categories and the library sliding out over Now Playing; drag its edge to resize.
- Track info panel: cover, tags and details. Tap the album name to open the folder that holds the track.
- Slow folders (for example on a network drive) show a spinner on the row you tapped and lock the page until they open, so nothing is opened by mistake.
- The player bar hides the time, heart and title step by step when the window gets narrow.

### iPhone (window 500 px wide or less)

- Four tabs: **主页** (Home, the queue), **我的喜爱** (My Favorites, with Playlists and CD player), **资料库** (Library) and **搜索** (Search).
- A frosted-glass player bar above the tabs. Tap it to open the player page with a large cover and a spectrum; drag down to close.
- Tapping shuffle, play/pause, next or the heart shows the icon in the middle of the screen and plays a short click.
- Adding music from another tab puts a blue dot on Home. Playing something takes you back to Home.
- Device switching and volume are under the device name at the top of Home.

## Requirements

| | |
|---|---|
| **Server** | Lyrion Music Server (formerly Logitech Media Server) **8.0 or later**. Developed and tested on **Daphile**. |
| **Tablet** | iPad in landscape, Safari. Designed for 1080×810 points (10.2-inch iPad, 7th–9th generation), also fits 1024×768 (9.7-inch). |
| **Phone** | iPhone with Safari. The phone layout is used whenever the window is 500 px wide or less. |
| **Computer** | Any current browser (Safari, Chrome, Edge); with a mouse, rows highlight on hover. |
| **Network** | The device must reach the LMS server on the local network (port 9000 by default). |
| **Optional** | [CDplayer](https://forums.lyrion.org/showthread.php?t=47288) plugin for the CD player; [AirPlay Bridge](https://github.com/philippe44/LMS-to-raop) (RaopBridge) for AirPlay speakers. Both are in the LMS plugin list. |

- **Shut down**, **Eject** and the restart after plugin updates go through Daphile's own web interface, so they need Daphile. Everything else uses the standard LMS JSON-RPC interface.
- The spectrum works for FLAC, WAV and MP3; other formats, DTS and CD tracks show “不可用” (unavailable).

## Install

1. Open LMS settings → **Plugins** (on Daphile: *Settings → Plugins*).
2. At the bottom, under **Additional Repositories**, add:

   ```
   https://github.com/giiganet/DaphileTouch/releases/latest/download/repo.xml
   ```

3. Apply, tick **DaphileTouch** in the list, apply again and restart LMS when asked.
4. On the iPad or iPhone open:

   ```
   http://<LMS address>:9000/plugins/DaphileTouch/index.html
   ```

   In Safari use *Share → Add to Home Screen* to run it full screen like an app.

**Updates**: with automatic plugin updates on, LMS installs new versions by itself. Otherwise a card appears above the gear button (in the gear menu on the phone): tap it, then **重启** (Restart). Music stops while LMS restarts, and the page reloads by itself.

The plugin only serves the web page. It adds no settings and no background tasks, and it does not touch your music files.

## Quick start

1. **Pick a device**: the grey name after “当前播放设备” is the player this page controls. Change it with the AirPlay button on the player bar (on iPhone: the device name at the top of Home).
2. **Find music**: tap a category in the sidebar (iPhone: 资料库 or 搜索). Tap the category again, swipe the library left or tap Now Playing to close it.
3. **Add or play**: tap a track to add it to the end of the queue. On an album, **＋ 加入** (Add) adds the whole album and **▶ 播放** (Play) replaces the queue after asking.
4. **Control playback**: use the player bar. Tap the heart to add a favorite, and tap the time area to switch to the spectrum.
5. **Look after the library**: the gear button at the bottom left has rescan, combined output and shut down.

The full guide, with every button and message, is in the [latest release notes](https://github.com/giiganet/DaphileTouch/releases/latest). Changes between versions are in [CHANGELOG.md](CHANGELOG.md).

## FAQ

**Does it change my music files?**
No. Removing favorites, playlist entries or queue items never deletes files. **Update** only points favorites, playlists and the queue at converted files.

**Why did music stop after an update?**
Installing a plugin update restarts LMS, which stops playback. The page reloads by itself when LMS is back.

**The iPhone click sound is silent.**
Browsers only allow sound after you have tapped the page once. The ring/silent switch also mutes it.

**The volume slider is grey.**
The device is set to fixed volume (bit-perfect output). Set the volume on your DAC or amplifier.

## Development

Run the page from any computer through a small proxy (Python 3, standard library only):

```
python3 tools/dev-server.py --lms 192.168.1.20
```

Then open http://127.0.0.1:8765/ . Web files are in `web/`, plugin files in `plugin/`.

### Releasing

The version number lives only in `VERSION`.

```
python3 tools/build.py          # sync the version into the page and install.xml, build dist/
python3 tools/build.py --check  # only verify that all version numbers match
```

This creates `dist/DaphileTouch-<version>.zip` and `dist/repo.xml`. Add the release notes to `CHANGELOG.md` first; `repo.xml` takes its change list from there. Then create a GitHub release tagged `v<version>` and upload both files. Screenshots in `docs/` are not part of the plugin package.

## License

[MIT](LICENSE)
