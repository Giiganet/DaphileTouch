# DaphileTouch

[![最新版本](https://img.shields.io/github/v/release/giiganet/DaphileTouch)](https://github.com/giiganet/DaphileTouch/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![LMS 8.0+](https://img.shields.io/badge/LMS-8.0%2B-lightgrey)

[English](README.md) | 中文

为 [Daphile](https://www.daphile.com/) 和 [Lyrion Music Server（LMS）](https://lyrion.org/) 设计的触屏网页播放界面。主要面向 iPad 横屏，布局仿 Mac 版「音乐」app：「当前播放」始终占据主区域，资料库从侧栏滑出。窗口窄到手机尺寸时，自动切换为手机版：底部有 Tab 栏，另有单独的播放页。

以 LMS 插件的形式安装，在浏览器里使用，平板和手机上不用装任何东西。

## 截图

### iPad

![iPad 当前播放](docs/screenshots/ipad-now-light.jpg)

<table>
  <tr>
    <td><img src="docs/screenshots/ipad-album-dark.jpg" alt="专辑页（深色）"></td>
    <td><img src="docs/screenshots/ipad-albums-light.jpg" alt="专辑"></td>
  </tr>
  <tr>
    <td align="center">专辑页，带格式标签（深色）</td>
    <td align="center">专辑</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/ipad-bigvu-dark.jpg" alt="大频谱（深色）"></td>
    <td><img src="docs/screenshots/ipad-folder-light.jpg" alt="文件夹读取中"></td>
  </tr>
  <tr>
    <td align="center">播放条上方的大频谱</td>
    <td align="center">读取较慢的文件夹（网络盘）</td>
  </tr>
</table>

### iPhone

<table>
  <tr>
    <td><img src="docs/screenshots/iphone-home-light.jpg" alt="主页" width="200"></td>
    <td><img src="docs/screenshots/iphone-player-dark.jpg" alt="播放页" width="200"></td>
    <td><img src="docs/screenshots/iphone-album-light.jpg" alt="专辑页" width="200"></td>
    <td><img src="docs/screenshots/iphone-albums-dark.jpg" alt="专辑" width="200"></td>
  </tr>
  <tr>
    <td align="center">主页（播放队列）</td>
    <td align="center">播放页</td>
    <td align="center">专辑页</td>
    <td align="center">专辑</td>
  </tr>
</table>

## 功能

### 通用

- **资料库**：搜索、最近添加、艺人、专辑、歌曲、文件夹、播放列表、我的喜爱。专辑页用灰色标签显示文件格式、位深和采样率（如 FLAC 16bit 44.1kHz）。艺人、专辑、歌曲各自有查找框。
- **加歌不打断播放**：点曲目或 **＋** 会加到队列末尾。专辑和播放列表上的 **▶ 播放** 会先询问，再替换当前队列。已在队列里的曲目带蓝色标记。
- **当前播放队列**：点按播放，长按拖动排序，左滑删除；可以存为新列表、覆盖已有列表，也可以清空。
- **我的喜爱**：曲目旁或播放条上的心形用来收藏或取消收藏。喜爱按专辑分组，可以全部播放，也可以随机加入 10 首；支持批量删除。
- **播放列表**：可以播放、加入队列或删除。
- **文件换格式或已删除**：喜爱、播放列表或队列里的文件被转成别的格式，或文件已经不在时，对应的行会标出来；点「更新」会修正引用。音乐文件本身一律不删除。
- **CD 播放器**（需要 LMS 装 CDplayer 插件）：光驱里的光盘按专辑页显示；在 Daphile 上可以弹出或关上仓门；队列里的 CD 曲目会标「CD」。
- **设备**：播放条上的 AirPlay 按钮可以把队列、当前曲目和播放位置转到另一台播放器上，包括通过 AirPlay Bridge 插件接入的 AirPlay 音箱。打开「合并输出」后，几台设备可以同时播同一首。
- **音量**：每台设备单独调节，带静音。固定音量（bit-perfect）的设备显示为灰色。
- **频谱**：点进度条，这一格换成频谱；按住往上拖，拉出大频谱。
- **齿轮菜单**：重新扫描或修复曲库（带进度环）、合并输出、关闭 Daphile；有插件更新时还会显示一张更新卡片。
- **浅色 / 深色**：跟随系统，也可以手动切换。

### iPad（横屏）

- 左侧是分类侧栏，资料库从侧栏滑出、盖在「当前播放」上；拖动资料库的边缘可以调宽度。
- 曲目信息面板：显示封面、格式标签和详细信息；点专辑名直接打开曲目所在的文件夹。
- 读取较慢的文件夹（例如网络盘）：被点的那一行行尾转圈，整页锁住，读完才打开，避免误点。
- 窗口变窄时，播放条依次隐藏时间、心形和曲名。

### iPhone（窗口宽度 ≤ 500 px）

- 底部 4 个 Tab：**主页**（播放队列）、**我的喜爱**（内含播放列表、CD 播放器）、**资料库**、**搜索**。
- Tab 上方是毛玻璃播放条。点它打开播放页，播放页有大封面和频谱；往下拖可以关闭。
- 点随机、播放 / 暂停、下一首或心形时，屏幕中间会显示对应图标，并发出一声短促的按键音。
- 在其他 Tab 加歌后，「主页」上会出现蓝点；在我的喜爱、资料库、搜索里选了播放，会自动回到「主页」。
- 切换设备和调音量：点「主页」顶部的设备名。

## 使用环境

| | |
|---|---|
| **服务端** | Lyrion Music Server（原 Logitech Media Server）**8.0 或以上**。开发和测试都在 **Daphile** 上完成。 |
| **平板** | iPad 横屏，Safari。按 1080×810 pt 设计（10.2 英寸 iPad，第 7–9 代），1024×768（9.7 英寸）也能完整显示。 |
| **手机** | iPhone，Safari。窗口宽度 ≤ 500 px 时自动使用手机版。 |
| **电脑** | 主流浏览器的当前版本（Safari、Chrome、Edge）；用鼠标时，列表行会有悬停高亮。 |
| **网络** | 设备要能在局域网里访问 LMS 服务器（默认端口 9000）。 |
| **可选插件** | [CDplayer](https://forums.lyrion.org/showthread.php?t=47288)：用于 CD 播放器；[AirPlay Bridge](https://github.com/philippe44/LMS-to-raop)（RaopBridge）：用于 AirPlay 音箱。两个都能在 LMS 插件列表里找到。 |

- **关机**、**弹出**和插件更新后的重启，走的是 Daphile 自己的网页接口，所以需要 Daphile；其余功能用的都是 LMS 标准的 JSON-RPC 接口。
- 频谱支持 FLAC、WAV、MP3；其他格式、DTS 和 CD 曲目会显示「不可用」。

## 安装

1. 打开 LMS 设置 →「插件」（Daphile 上是 *Settings → Plugins*）。
2. 在页面最下方的「其他插件仓库」（Additional Repositories）里填入：

   ```
   https://github.com/giiganet/DaphileTouch/releases/latest/download/repo.xml
   ```

3. 点应用，在列表里勾选 **DaphileTouch**，再点应用，然后按提示重启 LMS。
4. 在 iPad 或 iPhone 上打开：

   ```
   http://<LMS地址>:9000/plugins/DaphileTouch/index.html
   ```

   在 Safari 里用「分享 → 添加到主屏幕」，就能像 App 一样全屏使用。

**更新**：开了 LMS 的插件自动更新，新版本会自动安装。否则，有新版本时齿轮按钮上方会出现一张卡片（手机版在齿轮菜单里），点开后点「重启」即可。LMS 重启期间音乐会停，页面会自己重新载入。

插件只提供网页本身，不加设置项，不跑后台任务，也不碰音乐文件。

## 快速上手

1. **选设备**：「当前播放设备」后面的灰色名字，就是这个页面正在控制的播放器。要换设备，点播放条上的 AirPlay 按钮（iPhone 上点「主页」顶部的设备名）。
2. **找音乐**：点侧栏里的分类（iPhone 上点「资料库」或「搜索」）。关闭资料库有三种方法：再点一次同一个分类、把资料库往左滑，或点「当前播放」区域。
3. **加入或播放**：点曲目就加到队列末尾。专辑页上，「＋ 加入」把整张专辑加到队列末尾；「▶ 播放」会先询问，再替换当前队列。
4. **控制播放**：用播放条。点心形收藏，点时间那一格切换到频谱。
5. **维护曲库**：左下角齿轮菜单里有重新扫描、合并输出和关机。

完整的使用说明（每个按钮、每条提示）见 [最新发布](https://github.com/giiganet/DaphileTouch/releases/latest)，各版本的改动见 [CHANGELOG.md](CHANGELOG.md)（英文）。

## 常见问题

**会改动我的音乐文件吗？**
不会。从喜爱、播放列表或队列里删掉条目，都不会删除文件。「更新」只是把喜爱、播放列表和队列指向转换后的新文件。

**更新后音乐为什么停了？**
安装插件更新需要重启 LMS，重启时播放会停止。LMS 恢复后，页面会自己重新载入。

**iPhone 上按键音不响？**
浏览器要求先点一下页面才允许发声；另外，手机的静音开关也会让按键音静音。

**音量条是灰的，拖不动？**
这台设备设成了固定音量（bit-perfect 输出），请在 DAC 或功放上调音量。

## 开发

在任何一台电脑上，通过一个小代理就能运行页面（Python 3，只用标准库）：

```
python3 tools/dev-server.py --lms 192.168.1.20
```

然后打开 http://127.0.0.1:8765/ 。网页文件在 `web/`，插件文件在 `plugin/`。

### 发版

版本号只写在 `VERSION` 一处。

```
python3 tools/build.py          # 把版本号同步到页面和 install.xml，并生成 dist/
python3 tools/build.py --check  # 只检查各处版本号是否一致
```

运行后生成 `dist/DaphileTouch-<版本>.zip` 和 `dist/repo.xml`。先在 `CHANGELOG.md` 写好更新说明（`repo.xml` 的改动列表取自这里），再创建标签为 `v<版本>` 的 GitHub Release，上传这两个文件。`docs/` 里的截图不会打进插件包。

## License

[MIT](LICENSE)
