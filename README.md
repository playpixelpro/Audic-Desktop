<div align="center">

<img alt="Audic Desktop Music Player" src="static/logo.png" width="140" height="140" />

<h1>Audic Desktop Music Player</h1>

<p>
  <strong>A local-first music player for your own library — maintained by PlayPixelPro</strong>
</p>

<p>
  <a href="https://github.com/playpixelpro/Audic-Desktop/releases/latest"><img src="https://img.shields.io/github/v/release/playpixelpro/Audic-Desktop?style=for-the-badge&labelColor=0d1117" alt="Version"></a>
  <a href="https://github.com/playpixelpro/Audic-Desktop/releases"><img src="https://img.shields.io/github/downloads/playpixelpro/Audic-Desktop/total?style=for-the-badge&logo=github&labelColor=0d1117" alt="Downloads"></a>
  <a href="https://github.com/playpixelpro/Audic-Desktop/stargazers"><img src="https://img.shields.io/github/stars/playpixelpro/Audic-Desktop?style=for-the-badge&logo=github&labelColor=0d1117" alt="Stars"></a>
  <a href="https://github.com/playpixelpro/Audic-Desktop/blob/master/LICENSE"><img src="https://img.shields.io/github/license/playpixelpro/Audic-Desktop?style=for-the-badge&labelColor=0d1117" alt="License"></a>
</p>

<p>
  <a href="#-download"><img src="https://img.shields.io/badge/Windows-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows"></a>
  <a href="#-download"><img src="https://img.shields.io/badge/macOS-000000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS"></a>
  <a href="#-download"><img src="https://img.shields.io/badge/Linux-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux"></a>
  <a href="#-download"><img src="https://img.shields.io/badge/Android-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android"></a>
</p>

<p>
  <a href="#-screenshots"><b>Screenshots</b></a> &nbsp;·&nbsp;
  <a href="#-features"><b>Features</b></a> &nbsp;·&nbsp;
  <a href="#-download"><b>Download</b></a> &nbsp;·&nbsp;
  <a href="#%EF%B8%8F-build-from-source"><b>Build from Source</b></a> &nbsp;·&nbsp;
  <a href="#-faq"><b>FAQ</b></a> &nbsp;·&nbsp;
  <a href="#-support"><b>Support</b></a> &nbsp;·&nbsp;
  <a href="#-credits--appreciation"><b>Credits</b></a>
</p>

</div>

**Audic Desktop Music Player** is a fast, local-first music player for the music you already own. Index your folders once, then enjoy multi-provider synced karaoke lyrics, AutoMix crossfading, custom skins, plugins, and optional cloud metadata sync — all without mandatory accounts or tracking.

---

## 📸 Screenshots

<div align="center">

<table>
  <tr>
    <td width="50%">
      <a href="promotional/Main_Desktop.png">
        <img src="promotional/Main_Desktop.png" width="100%" alt="Audic Desktop Library" />
      </a>
    </td>
    <td width="50%">
      <a href="promotional/Fullscreen_Desktop.png">
        <img src="promotional/Fullscreen_Desktop.png" width="100%" alt="Audic Desktop Fullscreen" />
      </a>
    </td>
  </tr>
</table>

<p><em>Click any screenshot to view full size</em></p>

</div>

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <p><b>Playback & Output</b></p>
      <p>
        Native audio engine supporting FLAC, MP3, AAC, ALAC, Opus, WAV, and more.
        Includes exclusive DAC output on Windows (WASAPI) and Linux (ALSA) for
        bit-perfect audio, AutoMix crossfading, ReplayGain, equalizer, and live
        codec/bit-depth/sample-rate telemetry in Stats for Nerds.
      </p>
    </td>
    <td width="50%" valign="top">
      <p><b>Library & Organization</b></p>
      <p>
        Automatic library scanning with metadata extraction and incremental
        rescans. Organize with smart playlists, duplicate detection and merging,
        folder- and format-aware browsing, and virtualized tracklists built for
        large collections.
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p><b>Multi-Provider Synced Lyrics</b></p>
      <p>
        Word-by-word and line-synced karaoke lyrics powered by
        <b>BetterLyrics (TTML)</b>, <b>YouLyPlus / LyricsPlus</b>, <b>LRCLIB</b>,
        <b>Unison</b>, <b>KuGou</b>, <b>Apple Music</b>, and <b>Genius</b>.
        Reorder or toggle providers in Settings, cache lyrics offline automatically,
        and export shareable lyric cards.
      </p>
    </td>
    <td width="50%" valign="top">
      <p><b>Customization & Skins</b></p>
      <p>
        Light, dark, or system-matched themes with custom accent colors and
        artwork-driven theming. Includes Skin Studio for built-in and local
        skins, an Island mini-player, and full keyboard shortcuts.
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p><b>Plugins & Providers</b></p>
      <p>
        JavaScript/WASM plugin system (<a href="./PLUGINS.md">learn more</a>)
        supporting stream, metadata, and lyrics providers with priority ordering
        and per-provider toggles.
      </p>
    </td>
    <td width="50%" valign="top">
      <p><b>Optional Audic Cloud Sync</b></p>
      <p>
        Sync your playlists, liked tracks, library metadata, and preferences
        across devices using GitHub login (no audio files uploaded). Includes a
        7-day free trial and optional monthly supporter access, plus Subsonic and
        self-hosted custom server support.
      </p>
    </td>
  </tr>
</table>

---

## ⚡ Download

Get the latest builds from [GitHub Releases](https://github.com/playpixelpro/Audic-Desktop/releases/latest).

| Platform                           | Asset                                            |
| ---------------------------------- | ------------------------------------------------ |
| Windows (Recommended — Inno Setup) | `Audic-Desktop-2.0.0-x64-Setup.exe`              |
| Windows (NSIS)                     | `Audic.Desktop.Music.Player_2.0.0_x64-setup.exe` |
| Windows (MSI)                      | `Audic.Desktop.Music.Player_2.0.0_x64_en-US.msi` |

### First Run

1. Launch **Audic Desktop Music Player**
2. Click **Add Music Folder** and select your music directory
3. Wait for the scan to complete
4. Press play

---

## 🛠️ Build from Source

**Requirements:** Node.js 20+, Rust (latest stable), Tauri CLI, and (optional for Windows installer) Inno Setup 7.

```bash
git clone https://github.com/playpixelpro/Audic-Desktop.git
cd Audic-Desktop
npm install
npm run tauri dev                   # development
npm run windows:build               # Windows .exe + NSIS & Inno Setup installers
npm run tauri build                 # full Tauri bundle (all configured targets)
npm run windows:build -- --inno     # audic.exe + Inno Setup .exe only
npm run windows:build -- --exe-only # standalone audic.exe only
```

**Tech stack:** Tauri 2, SvelteKit, Rust, SQLite, Cloudflare Workers + D1 (`sync-server/`)

---

## ❓ FAQ

<details>
<summary><b>Is Audic Desktop free?</b></summary>
<br>

Yes — the desktop player is free and open source under GPLv3. Local playback, library management, equalizer, skins, and synced lyrics require no account and no payment. Optional cloud metadata sync includes a 7-day free trial and can be continued via monthly support on Ko-fi or Buy Me a Coffee.

</details>

<details>
<summary><b>Does it need an internet connection?</b></summary>
<br>

No. Local playback, cached lyrics, and library management work completely offline. Internet access is only used for optional features like online lyrics fetching, scrobbling, updates, or cloud metadata sync.

</details>

<details>
<summary><b>Where is my music stored?</b></summary>
<br>

Wherever it already lives on your drive. Audic indexes your folders in place and never moves, re-encodes, or uploads your audio files.

</details>

<details>
<summary><b>How do I request a feature or report a bug?</b></summary>
<br>

Open an issue on [GitHub Issues](https://github.com/playpixelpro/Audic-Desktop/issues).

</details>

---

## 🤝 Contributing

Contributions are welcome — bug reports, translations, plugins, and pull requests.

- [GitHub Issues](https://github.com/playpixelpro/Audic-Desktop/issues) — bugs and feature requests
- [PLUGINS.md](./PLUGINS.md) — plugin development guide
- [developerguide.md](./developerguide.md) — architecture and development setup

---

## 💙 Support PlayPixelPro

> [!NOTE]
> Audic Desktop is maintained by **PlayPixelPro**. Your support helps fund ongoing development, cloud sync infrastructure, and future updates.
>
> <p>
>   <a href="https://ko-fi.com/playpixelpro"><img src="https://img.shields.io/badge/Ko--fi-Support-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi"></a>
>   <a href="https://buymeacoffee.com/playpixelpro"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Support on Buy Me a Coffee"></a>
> </p>

---

## 🙏 Credits & Appreciation

Special thanks and appreciation to **AvKov (dupitydumb)** and all contributors who created the original open-source **Audion** music player, which served as the foundation for **Audic Desktop Music Player**.

---

## 📄 License

Licensed under the **GNU General Public License v3.0 or later** (GPL-3.0-or-later). See [LICENSE](./LICENSE).

<p align="center">
  Built with <a href="https://tauri.app">Tauri</a> and <a href="https://svelte.dev">Svelte</a> · Maintained by <b>PlayPixelPro</b>
</p>
