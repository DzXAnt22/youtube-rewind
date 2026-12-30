<div align="center">

<img src="docs/banner.png" alt="YouTube Rewind: pick a year, get that year's videos, comments and design" width="100%">

<br><br>

![Chrome](https://img.shields.io/badge/Chrome-111%2B-e8463c?style=for-the-badge&logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-b3140e?style=for-the-badge)
![Vanilla JavaScript](https://img.shields.io/badge/JavaScript-no_dependencies-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)
![No API key](https://img.shields.io/badge/API_key-not_needed-2ea44f?style=for-the-badge)

### A time machine for YouTube channels

Pick a year on any channel. You only see what it uploaded that year,<br>
with that year's comments, in a design modelled on that year's YouTube.

[**Install**](#-install) · [**Features**](#-features) · [**The eras**](#-the-eras) · [**How it works**](#%EF%B8%8F-how-it-works) · [**Good to know**](#-good-to-know)

<br>

<img src="docs/tour.gif" alt="The same channel in 2008, 2010, 2012, 2015, 2018 and 2023" width="840">

<sub>One channel, six different years.</sub>

</div>

## ✨ Features

| | |
| --- | --- |
| 📅 **Only that year's videos** | Finds where the year starts and ends in a channel's uploads, usually within a couple of seconds. |
| 🎨 **Six page designs** | From the tabs and blue boxes of 2005 to today's rounded corners. |
| ▶️ **Players to match** | Silver Flash-style bar, black bar, see-through overlay. |
| 🏷️ **The right logo** | Six YouTube wordmarks, each shown in its own years. |
| 💬 **Comments from that year** | Nothing written later, replies included. Everything is dated as if it were New Year's Eve. |
| ⏭️ **Stays in the past** | The sidebar, autoplay, next button and end screen only offer that channel's videos from that year. |
| 🛡️ **Works with SponsorBlock** | Its segments, buttons, notices and labels fit every player, from the silver bar on. |
| 🌙 **Dark theme** | Supported from 2017 on. Older designs were only ever light. |

## 🚀 Install

1. [**Download the ZIP**](https://github.com/DzXAnt22/youtube-rewind/archive/refs/heads/main.zip) and unzip it, or clone the repository:

   ```sh
   git clone https://github.com/DzXAnt22/youtube-rewind.git
   ```

2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.

To update, download it again or run `git pull`, press the reload arrow on the extension's card, then refresh YouTube.

## 🕹️ Use

<img src="docs/picker.png" alt="The Rewind button and year menu on a channel page" width="640">

1. Open a channel and click **Rewind**, next to Subscribe.
2. Pick a year.
3. Use the bar at the top of the page to change year or **Return to present**.

A rewind lasts for that tab, and only affects that channel and its videos from that year. Links opened in a new tab stay in the same year.

## 📼 The eras

<table>
  <tr>
    <td width="50%"><img src="docs/2008.png" alt="Channel page, 2008"><br><b>2005–2008</b> · Tabs, blue boxes, star ratings</td>
    <td width="50%"><img src="docs/2010.png" alt="Channel page, 2010"><br><b>2009–2011</b> · Grey channel player page</td>
  </tr>
  <tr>
    <td><img src="docs/2012.png" alt="Channel page, 2012"><br><b>2012</b> · Light header, featured video, tabs</td>
    <td><img src="docs/2015.png" alt="Channel page, 2015"><br><b>2013–2016</b> · Banner and white cards</td>
  </tr>
  <tr>
    <td><img src="docs/2018.png" alt="Channel page, 2018"><br><b>2017–2021</b> · Material design</td>
    <td><img src="docs/2023.png" alt="Channel page, 2023, dark theme"><br><b>2022 on</b> · Rounded corners</td>
  </tr>
</table>

**Video pages change too.** This is 2012, with its black control bar:

<img src="docs/watch-2012.png" alt="A video page rewound to 2012" width="840">

<details>
<summary><b>Which player and logo go with which year</b></summary>

<br>

| Years | Player |
| --- | --- |
| 2005–2008 | Silver one-row bar |
| 2009 | Light bar |
| 2010–2014 | Black bar |
| 2015–2024 | See-through overlay |
| 2025 on | YouTube's own |

| Years | Logo |
| --- | --- |
| 2005–2010 | <img src="docs/logos/2005.svg" alt="2005 logo" height="44"> |
| 2011–2012 | <img src="docs/logos/2011.svg" alt="2011 logo" height="44"> |
| 2013–2014 | <img src="docs/logos/2013.svg" alt="2013 logo" height="44"> |
| 2015–2016 | <img src="docs/logos/2015.svg" alt="2015 logo" height="44"> |
| 2017–2023 | <picture><source media="(prefers-color-scheme: dark)" srcset="logos/2017-dark.svg"><img src="logos/2017.svg" alt="2017 logo" height="22"></picture> |
| 2024 on | <picture><source media="(prefers-color-scheme: dark)" srcset="logos/2024-dark.svg"><img src="logos/2024.svg" alt="2024 logo" height="22"></picture> |

</details>

## ⚙️ How it works

YouTube loads long lists one page at a time, and each request carries a token saying where to carry on from. That token is only an encoded position, so the extension writes its own.

```mermaid
flowchart LR
    A[Pick a year] --> B[Jump around the<br>channel's uploads] --> C[Binary search for the<br>first and last video] --> D[Channel page in<br>that year's design]
    E[Open a video] --> F[Jump to comments<br>from 31 December] --> G[Read back to<br>1 January]
```

- **Videos:** a channel's uploads are a playlist sorted by date. Jumping to any position makes it quick to search for the year's edges by exact publish date.
- **Comments:** tokens for the "Newest" order hold a timestamp. Asking for comments older than a chosen moment finds the year, and shows when each comment was written.
- **Privacy:** no API key, no analytics, no server. Requests only go to YouTube.

<details>
<summary><b>What's in each file</b></summary>

<br>

There is no build step. The files in this repository are the extension.

| File | Role |
| --- | --- |
| `src/core.js` | Helpers, saved state, YouTube requests, navigation |
| `src/engine.js` | Finds a year's videos |
| `src/parts.js` | Video cards, headers, year bar, Subscribe and Like buttons |
| `src/comments.js` | Limits comments and replies to the year, and dates them |
| `src/picker.js` | The Rewind button and year menu |
| `src/channel.js` | Channel page layouts |
| `src/watch.js` | Watch page, sidebar, autoplay, end screen |
| `src/main.js` | Decides what to show on each page |
| `styles/` | `base.css`, `player.css`, `logos.css`, `sponsorblock.css`, and one file per design |
| `logos/` | YouTube's wordmark from each period |
| `docs/` | Images for this page |

</details>

## 💡 Good to know

- **Some things are still from today.** View counts, likes, subscribers, names, avatars and banners are current, because YouTube doesn't provide old ones. Deleted videos and comments are gone.
- **The designs are close, not pixel-perfect.** They're recreations, not archived pages.
- **"3 weeks ago" counts back from 31 December** of the chosen year, or from today if that year isn't over.
- **"Top" comments aren't a perfect ranking.** They're read in batches from across the year, most liked first. "Newest" goes straight back from the end of the year.
- **Very large channels can have gaps.** YouTube only lists a channel's newest 20,000 uploads. Older years come from its search instead, and may be incomplete.
- **YouTube updates can break things.** The extension depends on YouTube's internal data and page structure. If something looks wrong, please [open an issue](https://github.com/DzXAnt22/youtube-rewind/issues).

## 🙏 Credits

- Colour and layout references: [Dekevlarize](https://github.com/aubymori/Dekevlarize) and [2010-YouTube-CSS](https://github.com/PixelPaw-Coding/2010-YouTube-CSS). No code was copied from either.
- Screenshots show the official [Blender](https://www.youtube.com/@BlenderOfficial) channel, including the open movies *Big Buck Bunny* and *Tears of Steel* (CC BY, © Blender Foundation).

## 📄 License

The code is under the [MIT License](LICENSE). That doesn't cover YouTube's logos or the content shown in the screenshots, which belong to their owners.

<div align="center">
<br>
<sub>An unofficial fan project, not affiliated with or endorsed by YouTube or Google.<br>YouTube and its logos are trademarks of Google LLC.</sub>
</div>
