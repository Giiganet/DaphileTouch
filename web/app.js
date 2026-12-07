/* 播放条、队列、轮询（资料库视图在 views.js） */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtTime = (s) => {
  s = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

const S = { st: null, cur: null, polledAt: 0, seeking: false, queueKey: "", fails: 0, cmdAt: 0, volDrag: false };

/* 暂停时 AirPlay 转过来的设备：LMS 里是「停止」状态，停在那一首但没有进度。
   网页按设备记住进度 {idx, id, t}（存 localStorage），显示成「暂停在 t 秒」；按播放时从 t 秒接着放，
   拖进度条只改记住的位置、不发命令。设备一旦不再是停在这一首（开始放了、换了曲、清空了），记录作废。 */
const Resume = {
  key: (pid) => "daphile.resume." + pid,
  get(pid = LMS.playerId) { try { return JSON.parse(localStorage.getItem(this.key(pid)) || "null"); } catch (_) { return null; } },
  set(pid, r) { try { r ? localStorage.setItem(this.key(pid), JSON.stringify(r)) : localStorage.removeItem(this.key(pid)); } catch (_) { /* 忽略 */ } },
  /* 用当前设备的 status 核对；还有效就返回记录，否则删掉 */
  check(st) {
    const r = this.get();
    if (!r) return null;
    const cur = (st.playlist_loop || []).find((x) => Number(x["playlist index"]) === Number(st.playlist_cur_index));
    if (st.mode === "stop" && Number(st.playlist_cur_index) === r.idx && cur && String(cur.id) === r.id) return r;
    this.set(LMS.playerId, null);
    return null;
  },
  /* 轮询拿到的状态：有记录就显示成暂停在记住的位置 */
  apply(st) {
    const r = this.check(st);
    if (r) { st.mode = "pause"; st.time = r.t; st._resume = r; }
    return st;
  },
};

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2200);
}

/* 手机按键回显：b 是按下前的按键。播放键按下前在放 → 显示暂停图形，否则显示播放；随机按下前开着 → 显示「关」（斜杠） */
function tapHud(b) {
  const h = $("tap-hud");
  const svg = b.id === "btn-play" ? b.querySelector(b.classList.contains("playing") ? ".ic-pause" : ".ic-play") : b.querySelector("svg");
  const shuf = b.id === "btn-shuffle", was = b.classList.contains("on");
  h.innerHTML = svg ? svg.outerHTML : "";
  h.classList.toggle("on", shuf && !was);
  h.classList.toggle("off", shuf && was);
  h.classList.remove("show"); void h.offsetWidth; h.classList.add("show");   // 连按时从头再闪
  h.onanimationend = () => h.classList.remove("show");
}

/* 执行命令后立刻刷新一次状态；命令返回前发出的轮询结果作废（见 poll） */
async function act(fn, errMsg = "操作失败") {
  try { await fn(); } catch (e) { toast(errMsg + "：" + e.message); }
  S.cmdAt = Date.now();
  setTimeout(poll, 150);
}

/* ---------- 加入中：当前播放标题行转圈，曲目进入列表后消失 ----------
   「全部播放」要等 LMS 处理完才返回，会有几秒空白；这期间显示「正在加入…」。
   命令返回后，等轮询看到 playlist_timestamp 变化（曲目已进列表）再隐藏，最多再等 5 秒兜底。 */
const Adding = { n: 0, ts: "", until: 0 };
const showAdding = (on) => { const el = $("cur-adding"); if (el) el.hidden = !on; document.body.classList.toggle("q-adding", on); };
async function addAct(fn, errMsg = "加入失败") {
  if (!Adding.n && !Adding.until) Adding.ts = S.st ? String(S.st.playlist_timestamp) : "";
  Adding.n++;
  Adding.until = 0;
  showAdding(true);
  /* 加入只把曲目放到当前播放末尾，不管列表是空的、停止还是暂停，都不自动开始播放；
     当前播放严格按列表顺序走，要听时自己按播放键。 */
  let ok = true;
  try { await fn(); } catch (e) { ok = false; toast(errMsg + "：" + e.message); }
  Adding.n--;
  if (ok) markHomeNew();
  if (!Adding.n) { if (ok) Adding.until = Date.now() + 5000; else showAdding(false); }
  setTimeout(poll, 150);
}
/* 加歌提示音（12-07 用户给的音效 emilianodleon-button-ui-sound-effect，3 KB、0.096 s，base64 内嵌，不用改打包清单）。
   加歌提示要等网络返回才出现，已不在点按手势里，iOS 会拦 <audio>.play()；所以用 Web Audio：任意一次点按时创建并解锁 AudioContext，
   之后随时可播。受手机静音键控制。n 只给测试计数。 */
/* 12-07：播放条按键音（用户给的 skyscraper_seven click-buttons 13，原 2 s 裁成 0.3 s、+6 dB、末 0.1 s 淡出，单声道 4.4 KB）共用同一个 AudioContext；
   click() 音量 0.5，c 只给测试计数 */
const AddSnd = {
  ctx: null, buf: null, bufB: null, n: 0, c: 0,
  B64B: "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DEMxfikFhVN2/kJre4tLg24cSBLuennd6CWlutdEMwIGhzsl/rEXw/PmZN5wh0P0fn9zVS6UKt5Guf8Ocnf8/6ZUZio4OwLWdMQKsjFXQ0LqLCwkQYe6Cu5WFNz5L5VFAdLPJ0xBTUU0LjBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVABq4L17VlJEU4akwFgeEnEtIo5yKgZKZnDcre//7csSogg9trQsNlG3JsiYhmZQNMAUAmqkx9U1JjzqmFJmpa0mqwy4alD/hqsa/6o1JvhhSG+N6SeFJcRsWY7GXGFFy5xK7JMt+79hYovySm5ZSxYUab/8VCSug2/HJTEFNRTQuMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//twxKCDzLjQ+EeYaUgAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==",
  B64: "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BcxrbUo4DgTDCthUweOChLiGMixAZKMcEGAFUNK10mXKjNQMCiEQ4cAVSW1R7HSmAmKElcXVMRMtgr5loJAfd61NQAOiihCrUqdEBYxszC0U5EkASjwKFTmlC/mHJymEa3okSygECvECRGUmOYFzTmTAQr5N+ZpwGNJixVgVLQ8FQR4oqmF3wSAAAwIKIyJGiGWmR/WEaqzlF8WcLfhVpIQwRERnBXUqQeGd0uSh6iQq5UholIZJdkohbtQNiDtmAajoXtecvi6jdFzBwywsOJaqoLqdkAEpgkgSXaJyOIsElQnkpSpiYAqfIANGiUbxaVFpjLcrdUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUAAABLI0k0mZyBiR4x6KYtHRiJBmPEsbtFxwSRmQKScQSx2FIHDpCZRjxmlgmmCkZvD5jIVGVIZZaMCIRpnEJoCpAKxFMZrAJNAWpipEwYMHJlTZaBFIJNJlGJqUBAwUNDDDbQAjIXDHjXuUaRaMY0cQEsjMTKhZMoEBNJoFbUXisEyCRgsakNEokJGkTDGRvL8pHJqg0JQNHHAvsXLNgU06CR4SzATqE5p7BY9//vUxFaD8wnqy6xzI2AAADSAAAAEL4YYKW6HQSgQBBDh48oZIAwKmORChAxiFhdoxSwV6ZaAhBBwSHplAg1gWnN6MUmB5RxZisYSqa7QhLDnQCIoOXxTSfSXrSVnUsUKRFMEACIkiIKIEki8L0S5ryPKqTPGjp/KDg4ULlAoM1hzHkAAxvkAxMiQMcZOcwg0MDPAAqxkinIOa9AVfJvDVOQbByoAPChBNEaSIhWBSZqAgUoveX6QxWaFQkKzMHC6gYmZw5ACHEhcCXw7EpfO1uWuWpTHqe93dmJSuEuVBsgf6pD0zOyq3LblHGoBiEDvy7UExiRZU1WzNW4dfaPz9lVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV",
  unlock() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!this.ctx) {
        this.ctx = new AC();
        const a = Uint8Array.from(atob(this.B64), (c) => c.charCodeAt(0)).buffer;
        this.ctx.decodeAudioData(a, (b) => { this.buf = b; }, () => {});
        const a2 = Uint8Array.from(atob(this.B64B), (c) => c.charCodeAt(0)).buffer;
        this.ctx.decodeAudioData(a2, (b) => { this.bufB = b; }, () => {});
        const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(0);   // 旧版 iOS 要在手势里真播一下才算解锁
      }
      if (this.ctx.state !== "running") this.ctx.resume();
    } catch (_) { /* 没声音就算了 */ }
  },
  play() {
    this.n++;
    try {
      if (!this.ctx || !this.buf || this.ctx.state !== "running") return;
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      g.gain.value = 0.6; s.buffer = this.buf; s.connect(g); g.connect(this.ctx.destination); s.start(0);
    } catch (_) { /* 忽略 */ }
  },
  click() {
    this.c++;
    try {
      if (!this.ctx || !this.bufB || this.ctx.state !== "running") return;
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      g.gain.value = 0.5; s.buffer = this.bufB; s.connect(g); g.connect(this.ctx.destination); s.start(0);
    } catch (_) { /* 忽略 */ }
  },
};
for (const ev of ["pointerdown", "touchend"]) document.addEventListener(ev, () => { if (!AddSnd.ctx || AddSnd.ctx.state !== "running") AddSnd.unlock(); }, { capture: true, passive: true });
/* 窄屏：加歌成功且不在主页时，「主页」Tab 图标右上角出现蓝点（12-07 红改蓝），表示当前播放有变动；进主页后消失（12-03 用户要求）。
   12-07：每加一次，图标弹跳一次（挂 .pop 约 0.6 秒，CSS 动画）并响一声 */
let popTimer = 0;
function markHomeNew() {
  const h = document.querySelector('.tab-item[data-tab="home"]');
  if (!h || h.classList.contains("active") || !matchMedia("(max-width: 500px)").matches) return;   // 宽屏没有 Tab 栏
  document.querySelector(".tab-dot-fade")?.remove();   // 正在渐出的旧蓝点替身（views.js setTab）
  h.classList.add("has-new");
  h.classList.remove("pop"); void h.offsetWidth; h.classList.add("pop");   // 连续加歌：从头再跳
  clearTimeout(popTimer); popTimer = setTimeout(() => h.classList.remove("pop"), 650);
  AddSnd.play();
}
function checkAdding() {
  if (Adding.n || !Adding.until || !S.st) return;
  if (String(S.st.playlist_timestamp) !== Adding.ts || Date.now() > Adding.until) { Adding.until = 0; showAdding(false); }
}

function render() {
  const st = S.st;
  if (!st) return;
  const loop = st.playlist_loop || [];
  const curIdx = Number(st.playlist_cur_index);
  const cur = loop.find((x) => Number(x["playlist index"]) === curIdx) || null;
  S.cur = cur;
  const on = Number(st.power) === 1;
  const playing = st.mode === "play";
  const clr = playing ? "清除其他曲目（保留正在播放）" : "清除当前播放";
  if ($("btn-clear").title !== clr) { $("btn-clear").title = clr; $("btn-clear").setAttribute("aria-label", clr); }
  $("more-clear-sub").textContent = playing ? "保留正在播放的这首" : "";   // 三点菜单（窄屏）：正在播放时只清其他曲目
  $("more-clear-sub").hidden = !playing;

  $("player").classList.toggle("off", !on);
  $("btn-play").classList.toggle("playing", playing);   // 只切换显示哪个 SVG 图形，不写字符
  $("btn-play").setAttribute("aria-label", playing ? "暂停" : "播放");
  $("btn-shuffle").classList.toggle("on", Number(st["playlist shuffle"]) > 0);
  const rep = Number(st["playlist repeat"]);
  $("btn-repeat").classList.toggle("on", rep > 0);
  $("btn-repeat").classList.toggle("badge-one", rep === 1);
  // 喇叭键点开音量面板。网页静音 = 音量设 0（取消时恢复原音量）；音量为负数是 LMS 自带静音留下的状态，也算静音
  // 音量控制设为「固定输出」（digital_volume_control = 0）的播放器会忽略音量：喇叭键变灰，面板里的滑块灰掉不能拖
  const fixed = st.digital_volume_control !== undefined && Number(st.digital_volume_control) === 0;
  const vol = Number(st["mixer volume"]);
  const muted = !fixed && vol <= 0;
  const mb = $("btn-mute");
  mb.classList.toggle("fixed", fixed);
  mb.classList.toggle("muted", muted);
  mb.setAttribute("aria-label", fixed ? "音量（此设备为固定音量输出，不能调节）" : muted ? "音量（已静音）" : "音量");
  mb.title = fixed ? "此设备为固定音量输出，不能在这里调节音量" : "";
  renderVol(fixed, vol, muted);
  renderGroupVol(st);
  // 「当前播放设备」标题后显示设备名（灰色，只显示不能点）；用播放条的 AirPlay 换设备后，下一次刷新即更新
  const devName = st.player_name || "";
  if ($("cur-dev-name").textContent !== devName) {
    $("cur-dev-name").textContent = devName;
    $("cur-dev").title = devName ? "当前播放设备：" + devName + "（换设备请用播放条右侧的 AirPlay）" : "";
    $("cur-dev").hidden = $("cur-sep").hidden = !devName;
    $("cur-dev-btn-name").textContent = devName || "选择设备";   // 手机窄屏：标题栏中间的设备名
  }

  if (cur) {
    $("lcd-title").textContent = cur.title || "未知曲目";
    /* 第二行「艺人 — 专辑」分两段放：手机窄屏只显示专辑（.ls-art 由 style.css 隐藏） */
    const sub = $("lcd-sub"); sub.textContent = "";
    if (cur.artist) { const e = document.createElement("span"); e.className = "ls-art"; e.textContent = cur.artist + (cur.album ? " — " : ""); sub.append(e); }
    if (cur.album) { const e = document.createElement("span"); e.className = "ls-alb"; e.textContent = cur.album; sub.append(e); }
    const cid = coverOf(cur);
    const src = cid ? LMS.cover(cid, 100) : cdArt(cur);
    const img = $("lcd-cover");
    if (img.dataset.src !== src) { img.dataset.src = src; if (src) img.src = src; }
    img.hidden = !src;   // 没封面时隐藏图片，露出外框的灰色圆角方块
    img.parentNode.classList.toggle("cd-mark", isCd(cur) && !src);   // CD 曲目又没封面：方块里写「CD」
    const fm = src ? "" : fmtOfTrack(cur);                               // 普通曲目没封面：方块里写文件格式
    img.parentNode.classList.toggle("fmt-mark", !!fm);
    img.parentNode.dataset.fmt = fm;
  } else {
    $("lcd-title").textContent = loop.length ? "" : "未在播放";
    $("lcd-sub").textContent = "";
    $("lcd-cover").hidden = true;
    $("lcd-cover").parentNode.classList.remove("cd-mark", "fmt-mark");
  }
  renderFav(cur);
  renderTime();
  if (typeof Rhythm !== "undefined") Rhythm.setTrack(cur && !cur.qhidden ? cur.id : null);   // 补出来的「已不在」曲目没有曲库 id
  renderNowPlaying(cur);
  psSync();   // 窄屏播放页开着时跟着刷新
  renderQueue(loop, curIdx);
  if (typeof Views !== "undefined") Views.markRows(cur);
}

/* 本地插值让进度条每秒走动，轮询再校正 */
function renderTime() {
  const st = S.st;
  if (!st || S.seeking) return;
  const dur = Number(st.duration || (S.cur && S.cur.duration) || 0);
  let t = Number(st.time || 0);
  if (st.mode === "play") t += (Date.now() - S.polledAt) / 1000;
  if (dur) t = Math.min(t, dur);
  $("t-cur").textContent = fmtTime(t);
  $("t-left").textContent = dur ? "-" + fmtTime(dur - t) : "";
  $("bar-fill").style.width = dur ? (t / dur) * 100 + "%" : "0";
  psTime();
}

/* 音量面板：滑块位置、数值、静音键。--p 是已填充（蓝色）部分的长度，按圆钮中心算（圆钮 22px） */
function setVolUI(v) {
  const r = $("vol-range");
  r.value = v;
  r.style.setProperty("--p", `calc(11px + (100% - 22px) * ${v / 100})`);
  $("vol-num").textContent = v;
}
function renderVol(fixed, vol, muted) {
  const vm = $("vol-mute");
  $("vol-pop").classList.toggle("fixed", fixed);
  $("vol-range").disabled = vm.disabled = fixed;
  $("vol-note").hidden = !fixed;
  vm.classList.toggle("muted", muted);
  vm.setAttribute("aria-label", muted ? "取消静音" : "静音");
  if (!S.volDrag) setVolUI(fixed ? 100 : Number.isFinite(vol) ? Math.max(0, Math.round(vol)) : 0);
  if (fixed) $("vol-num").textContent = "";
}

/* ---------- 合并播放时的音量：面板里每台设备一行，各调各的 ----------
   组员来自 status 的 sync_master / sync_slaves；正在控制的那台用轮询的 S.st，其余面板开着时每 1.5 秒查一次 status。
   每行的喇叭键只静音这一台（和单台时一样：记住音量 → 设 0，再点恢复）。不改 LMS 的「同步音量」设置 */
const Grp = { ids: [], info: {}, at: 0, busy: false, drag: {}, cmdAt: {} };
function groupIds(st) {
  if (!st || !st.sync_master) return [];
  const all = [st.sync_master, ...String(st.sync_slaves || "").split(",")].filter(Boolean);
  return all.includes(LMS.playerId) ? [LMS.playerId, ...all.filter((x) => x !== LMS.playerId)] : [];   // 正在控制的排第一
}
const grpInfo = (st, id) => ({
  name: st.player_name || id,
  fixed: st.digital_volume_control !== undefined && Number(st.digital_volume_control) === 0,
  vol: Number(st["mixer volume"]),
});
function renderGroupVol(st) {
  const ids = groupIds(st), me = LMS.playerId;
  const changed = ids.join(",") !== Grp.ids.join(",");
  Grp.ids = ids;
  if (ids.length > 1 && !Grp.drag[me] && S.polledAt >= (Grp.cmdAt[me] || 0)) Grp.info[me] = grpInfo(st, me);
  // 面板开着每 1.5 秒查一次；关着每 10 秒（播放条喇叭键的灰 / 静音状态要看组里其他台）；组员变了马上查
  const every = $("vol-pop").hidden ? 10000 : 1500;
  if (ids.length > 1 && (changed || Date.now() - Grp.at > every)) refreshGroup();
  renderGroup();
}
async function refreshGroup() {
  if (Grp.busy) return;
  Grp.busy = true; Grp.at = Date.now();
  const sent = Date.now(), ids = Grp.ids.filter((x) => x !== LMS.playerId);
  try {
    const rs = await Promise.all(ids.map((id) => LMS.statusOf(id).catch(() => null)));
    rs.forEach((st, k) => {
      const id = ids[k];
      if (st && !Grp.drag[id] && sent >= (Grp.cmdAt[id] || 0)) Grp.info[id] = grpInfo(st, id);   // 拖动中 / 命令前发出的旧状态不用
    });
  } finally { Grp.busy = false; }
  renderGroup();
}
function setRowVol(row, v) {
  const r = row.querySelector(".vol-range");
  r.value = v;
  r.style.setProperty("--p", `calc(11px + (100% - 22px) * ${v / 100})`);
  row.querySelector(".vol-num").textContent = v;
}
function renderGroup() {
  const box = $("vol-group"), pop = $("vol-pop"), on = Grp.ids.length > 1;
  pop.classList.toggle("group", on);
  box.hidden = !on;
  if (!on) { box.dataset.key = ""; return; }
  const key = Grp.ids.join(",");
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    const ico = $("vol-mute").innerHTML;
    // 静音图标里的斜线缝是 SVG mask，id 不能重复（单台那一行此时隐藏，引用它的 mask 会画不出来）：每行换成自己的 id
    box.innerHTML = Grp.ids.map((id, k) => `<div class="vg-item" data-pid="${esc(id)}">
      <div class="vg-name"><span class="vg-nm"></span><small></small></div>
      <div class="vol-row"><button class="icon-btn mute-btn vol-mute">${ico.replace(/m-slash2/g, "m-slash-g" + k)}</button>
      <input class="vol-range" type="range" min="0" max="100" step="1" value="0"><span class="vol-num"></span></div></div>`).join("");
  }
  let anyCtl = false, allMuted = true;
  for (const row of box.querySelectorAll(".vg-item")) {
    const id = row.dataset.pid, i = Grp.info[id];
    const fixed = !i || i.fixed, vol = i ? i.vol : 0, muted = !fixed && vol <= 0;
    if (!fixed) { anyCtl = true; if (!muted) allMuted = false; }
    row.classList.toggle("fixed", fixed);
    row.querySelector(".vg-nm").textContent = i ? i.name : id;
    row.querySelector("small").textContent = !i ? "…" : fixed ? "固定输出" : "";
    const mb = row.querySelector(".vol-mute"), r = row.querySelector(".vol-range");
    mb.disabled = r.disabled = fixed;
    mb.classList.toggle("muted", muted);
    mb.setAttribute("aria-label", (muted ? "取消静音：" : "静音：") + (i ? i.name : id));
    r.setAttribute("aria-label", "音量：" + (i ? i.name : id));
    if (!Grp.drag[id]) setRowVol(row, fixed ? 100 : Number.isFinite(vol) ? Math.max(0, Math.round(vol)) : 0);
    if (fixed) row.querySelector(".vol-num").textContent = "";
  }
  // 播放条上的喇叭键：组里有能调的设备就不灰；能调的都静音了才显示静音
  const b = $("btn-mute");
  b.classList.toggle("fixed", !anyCtl);
  b.classList.toggle("muted", anyCtl && allMuted);
  b.setAttribute("aria-label", "音量（合并播放，每台单独调）");
  b.title = "";
}

/* 节奏灯对时：经 RaopBridge 的 AirPlay 设备出声约晚 2 秒，本机 D10s 约 0.1 秒 */
async function syncRhythmDelay() {
  try {
    const p = (await LMS.players()).find((x) => x.playerid === LMS.playerId);
    Rhythm.setDelay(p && /raop/i.test(p.modelname || "") ? 2.0 : 0.1);
  } catch (_) { /* 拿不到就沿用上次 */ }
}

/* ---------- 封面兜底 ----------
   有封面：LMS 的 coverid 已包含目录里的 cover 文件（扫描时关联），直接用；
   没有封面（coverart=0）：不请求，显示灰色圆角方块；
   请求失败（文件丢失、NAS 未开等）：换成透明图，露出图片自身的灰色圆角底色。 */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const isCd = (t) => !!t && /^cdplay:/.test(t.url || "");   // CDplayer 插件的曲目地址
const coverOf = (t) => (t && !isCd(t) && Number(t.coverart) !== 0 ? t.coverid || t.artwork_track_id || null : null);
/* CD 曲目的封面：CD 页查到封面后按光盘编号记在本机（views.js 的 cd()），这里取出来给播放条和「正在播放」用；没有就显示「CD」字样 */
const cdArt = (t) => { if (!isCd(t)) return ""; const m = /[?&]CDDBDiscid=([0-9a-f]+)/i.exec(t.url); try { return (m && localStorage.getItem("daphile.cdcover.id." + m[1])) || ""; } catch (_) { return ""; } };
document.addEventListener("error", (e) => {
  const img = e.target;
  // 只处理已在页面上的图片；文件夹行首的封面是加载成功才插入的，失败时保留光盘图标
  if (img.tagName === "IMG" && img.isConnected && img.src !== BLANK) img.src = BLANK;
}, true);

/* ---------- 播放条曲名后面的心形 ----------
   换歌时问一次 LMS 这首在不在喜爱里（favorites exists，只读）；在别处改了喜爱（选曲窗口的心形、「我的喜爱」删除 / 更新）
   由 views.js 调 S.favChanged() 重新问；另外每 30 秒顺带再问一次，兜住在其他设备上改的。
   点心形和选曲窗口里的一样：空心 → 加入喜爱；实心 → 移出喜爱。CD、曲库里已不在的曲目不显示 */
const Fav = { key: "", on: false, at: 0, seq: 0, busy: false };
/* 队列里的临时条目（tmp://）对回曲库（见 views.js libTracks）：已对上的直接顶替，没查过的在后台查，
   查到后让队列重绘，下一次轮询就有封面和心形。加喜爱用曲库里的 file:// 地址（libUrl） */
const Lib = { busy: false };
function libApply(st) {
  const loop = st && st.playlist_loop;
  if (!loop || !loop.some((t) => /^tmp:/.test(t.url || ""))) return st;
  const want = loop.filter((t) => Views.libWant(t.url)).map((t) => t.url);
  if (want.length && !Lib.busy) {
    Lib.busy = true;
    Views.libTracks(want).then((m) => { if (m.size) S.queueKey = ""; }).catch(() => {}).finally(() => { Lib.busy = false; });
  }
  return { ...st, playlist_loop: loop.map((t) => { const l = !t.libUrl && Views.libPeek(t.url); return l ? Views.libMerge(t, l) : t; }) };
}
const favable = (cur) => !!cur && !cur.qhidden && !isCd(cur) && Number(cur.id) > 0 && !!cur.url;
function paintFav() {
  const b = $("lcd-fav");
  b.classList.toggle("on", Fav.on);
  const t = Fav.on ? "移出喜爱" : "加入喜爱";
  if (b.title !== t) { b.title = t; b.setAttribute("aria-label", t); }
  psSync();
}
async function checkFav(force) {
  const cur = S.cur;
  if (!favable(cur)) return;
  const key = String(cur.id);
  if (!force && key === Fav.key && Date.now() - Fav.at < 30000) return;
  const seq = ++Fav.seq;
  Fav.at = Date.now();
  if (key !== Fav.key) { Fav.key = key; Fav.on = false; paintFav(); }   // 换歌：先灰，问到了再变
  try {
    const ex = await LMS.favExists(key);
    if (seq !== Fav.seq || !S.cur || String(S.cur.id) !== key) return;
    Fav.on = Number(ex.exists) > 0;
    paintFav();
  } catch (_) { /* 查不到就保持原样 */ }
}
function renderFav(cur) {
  const show = favable(cur);
  $("lcd-fav").hidden = !show;
  if (!show) { Fav.key = ""; return; }
  if (!Fav.busy) checkFav(false);
}
S.favChanged = () => { if (!Fav.busy) checkFav(true); };
async function toggleFav() {
  const cur = S.cur;
  if (!favable(cur) || Fav.busy) return;
  const b = $("lcd-fav"), key = String(cur.id), title = cur.title || "";
  Fav.busy = true; b.disabled = true; Fav.seq++;
  try {
    const ex = await LMS.favExists(key);
    if (Fav.on) {                                  // 实心红：再点即移出喜爱
      if (Number(ex.exists)) await LMS.favDelete(ex.index);
      Fav.on = false; toast(`已从喜爱移除：${title}`);
    } else if (Number(ex.exists)) {               // 其实已在喜爱里（别处加的）：只刷新成实心
      Fav.on = true; toast("已在喜爱列表中");
    } else {
      await LMS.favAdd(cur.libUrl || cur.url, title);
      Fav.on = true; toast(`已加入喜爱：${title}`);
    }
    Fav.key = key; Fav.at = Date.now();
    if (typeof Views !== "undefined" && Views.favChanged) Views.favChanged();   // 选曲窗口开着「我的喜爱」时跟着刷新
  } catch (e) { toast("喜爱操作失败：" + e.message); }
  Fav.busy = false; b.disabled = false;
  if (!S.cur || String(S.cur.id) !== key) Fav.key = "";   // 操作期间换了歌：下次刷新重新问
  paintFav();
}

/* 「正在播放」信息面板：只在换歌时重绘 */
const JUNK = new Set(["No Artist", "No Album", "No Genre", "0", ""]);
function renderNowPlaying(cur) {
  const key = cur ? String(cur.id) : "";
  if (key === S.npKey) return;
  S.npKey = key;
  const img = $("np-art");
  const coverId = coverOf(cur);   // 没封面时显示 #np-art-empty（灰色圆角方块）
  const art = coverId ? LMS.cover(coverId, 300) : cdArt(cur);
  img.hidden = !art;
  $("np-art-empty").hidden = !!art;
  const npFmt = !art && cur && !isCd(cur) ? fmtOfTrack(cur) : "";   // 没封面：灰色方块里写文件格式
  $("np-art-empty").textContent = isCd(cur) && !art ? "CD" : npFmt;
  $("np-art-empty").classList.toggle("fmt", !!npFmt);
  if (art) img.src = art;
  $("np-title").textContent = cur ? cur.title || "未知曲目" : "未在播放";
  $("np-artist").textContent = cur && !JUNK.has(cur.artist || "") ? cur.artist : "";
  $("np-fmt").innerHTML = cur ? fmtChips(cur).map((x) => `<span>${esc(x)}</span>`).join("") : "";
  if (!cur) { $("np-meta").innerHTML = ""; return; }
  const v = (x) => (x == null || JUNK.has(String(x)) ? "" : String(x));
  const rows = [
    ["专辑", v(cur.album)],
    ["专辑艺人", cur.albumartist && cur.albumartist !== cur.artist ? v(cur.albumartist) : ""],
    ["作曲", v(cur.composer)],
    ["指挥", v(cur.conductor)],
    ["乐团", v(cur.band)],
    ["流派", v(cur.genre)],
    ["年份", v(cur.year)],
    ["曲号", v(cur.tracknum)],
    ["时长", cur.duration ? fmtTime(cur.duration) : ""],
  ].filter((r) => r[1]);
  // 专辑名可点：选曲窗口滑入，直接打开这张专辑（全部曲目）
  const furl = [cur.libUrl, cur.url].find((u) => /^file:\/\//.test(u || "")) || "";   // 只有本地或网络盘上的文件才有文件夹
  $("np-meta").innerHTML = rows.map(([k, val]) => `<dt>${k}</dt><dd>${k === "专辑" && furl
    ? `<button class="np-link" data-folder="${esc(furl)}">${esc(val)}</button>` : esc(val)}</dd>`).join("");
}

/* ---------- 文件格式小标签：格式  位深  采样率（如 FLAC  16bit  44.1kHz），没有的项不显示 ----------
   LMS 的 type 是三字母代号；DSD 的 samplerate 是 1 bit 的位率（DSD64 = 2.8224 MHz = 64 × 44.1 kHz）。 */
const FMT_NAME = { flc: "FLAC", wav: "WAV", aif: "AIFF", alc: "ALAC", mp3: "MP3", aac: "AAC", mp4: "AAC", ogg: "Ogg",
  ops: "Opus", dsf: "DSD", dff: "DSD", wvp: "WavPack", ape: "APE", wma: "WMA" };
function fmtChips(t) {
  const type = String(t.type || "");
  const rate = Number(t.samplerate) || 0;
  const bits = Number(t.samplesize) || 0;
  return [
    FMT_NAME[type] || type.toUpperCase(),
    bits ? `${bits}bit` : "",
    !rate ? "" : rate >= 1e6 ? `${+(rate / 1e6).toFixed(1)}MHz` : `${+(rate / 1000).toFixed(1)}kHz`,
  ].filter(Boolean);
}
/* 没有封面时，缩略图里写文件格式。最多 4 个字母，32px 的小方块也放得下；
   t.type 是 LMS 的三字母代号，补出来的「已不在」曲目没有 type，就从文件名的扩展名取 */
const FMT_SHORT = { flc: "FLAC", flac: "FLAC", alc: "ALAC", aif: "AIFF", aiff: "AIFF", mp4: "AAC", ops: "OPUS", opus: "OPUS",
  dsf: "DSD", dff: "DSD", wvp: "WV", ogg: "OGG" };
const fmtShort = (x) => { const k = String(x || "").toLowerCase(); return FMT_SHORT[k] || k.toUpperCase().slice(0, 4); };
const fmtOfTrack = (t) => !t || isCd(t) ? ""
  : fmtShort(t.type || (/^file:/.test(t.url || "") ? Views.extOf(Views.fileOf(t.url)) : ""));

/* ---------- 确认弹窗：代替浏览器自带的 confirm，返回 true（确认）/ false（取消） ----------
   title 标题；msg 说明（\n 换行）；ok 确认按钮文字；danger 确认按钮和图标用红色；icon 图标（trash / restart）。
   点「取消」、点弹窗外的暗处或按 Esc 为取消；外接键盘按回车为确认。 */
const ASK_ICON = {
  trash: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5"/></svg>`,
  restart: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4.5v5h-5"/></svg>`,
  power: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v8"/><path d="M7.2 6.4a7.5 7.5 0 1 0 9.6 0"/></svg>`,
  speakers: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="8" height="16" rx="2"/><rect x="13" y="4" width="8" height="16" rx="2"/><circle cx="7" cy="14" r="2"/><circle cx="17" cy="14" r="2"/></svg>`,
};
function ask({ title, msg = "", ok = "确定", danger = false, icon = "" }) {
  const dlg = $("ask-dlg"), b = $("ask-ok"), ic = $("ask-icon");
  $("ask-title").textContent = title;
  $("ask-msg").textContent = msg;
  $("ask-msg").hidden = !msg;
  ic.innerHTML = ASK_ICON[icon] || "";
  ic.hidden = !ASK_ICON[icon];
  ic.classList.toggle("danger", danger);
  b.textContent = ok;
  b.classList.toggle("danger", danger);
  dlg.hidden = false;
  return new Promise((done) => {
    const close = (v) => { dlg.hidden = true; document.removeEventListener("keydown", key); done(v); };
    const key = (e) => {
      if (e.key === "Escape") close(false);
      else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); close(true); }
    };
    document.addEventListener("keydown", key);
    $("ask-cancel").onclick = () => close(false);
    b.onclick = () => close(true);
    dlg.onclick = (e) => { if (e.target === dlg) close(false); };
  });
}

/* ---------- 把当前播放存成播放列表（自定义弹窗） ----------
   顶上两个选项（11-25）：
   - 新建列表：输入名称；和已有列表同名时不让存，提示换名或改用「覆盖现有列表」。
     名称里文件名不允许的字符和冒号（冒号会被 LMS 当成「键:值」参数）换成「-」。
   - 覆盖现有列表：从已有播放列表里选一个，它原来的内容换成当前播放（红色「覆盖」）。
     当前播放是从某个播放列表载入的（status 带 playlist_name）时，预先选中它，并标「来源」。
   覆盖就是按同名再存一次（LMS 按文件地址更新同一个列表，编号不变），只写一次 .m3u，Daphile 只扫一次曲库。 */
const BAD_CH = /[\\/:*?"<>|]/;
const cleanName = (s) => s.replace(new RegExp(BAD_CH, "g"), "-").replace(/\s+/g, " ").trim();
async function saveQueue() {
  const loop = (S.st && S.st.playlist_loop) || [];
  const n = (S.st && Number(S.st.playlist_tracks)) || loop.length;
  if (!n) return toast("当前播放是空的，没有可保存的曲目");
  const d = new Date(), p2 = (x) => String(x).padStart(2, "0");
  const dlg = $("save-dlg"), inp = $("save-name"), ok = $("save-ok"), note = $("save-note");

  // 左边的封面：取队列里前 4 张不同的封面拼成 2×2；只有 1–3 张时用第一张；没有封面时显示列表图标
  const covers = [...new Set(loop.map(coverOf).filter(Boolean))];
  const art = $("save-art");
  art.classList.toggle("quad", covers.length >= 4);
  art.innerHTML = covers.length >= 4 ? covers.slice(0, 4).map((c) => `<img src="${LMS.cover(c, 80)}" alt="">`).join("")
    : covers.length ? `<img src="${LMS.cover(covers[0], 160)}" alt="">`
    : `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h12M4 12h12M4 17h8"/><circle cx="18.5" cy="17" r="2"/><path d="M20.5 17V9.5"/></svg>`;
  const sec = loop.reduce((s, x) => s + (Number(x.duration) || 0), 0);
  $("save-meta").textContent = [`${n} 首`, sec ? fmtTime(sec) : ""].filter(Boolean).join(" · ");

  let names = null;   // 已有播放列表名称；取到之前为 null
  let mode = "new", pick = "";
  const src = S.st && S.st.playlist_name ? String(S.st.playlist_name) : "";
  const seg = $("save-seg"), list = $("save-list"), field = $("save-input");
  const same = () => { const k = cleanName(inp.value).toLowerCase(); return names && names.find((x) => x.toLowerCase() === k); };
  const drawList = () => {
    list.innerHTML = !names ? `<li class="empty">读取中…</li>`
      : names.map((x, i) => `<li data-n="${i}" class="${x === pick ? "on" : ""}" role="radio" aria-checked="${x === pick}"><span class="rd"></span><span class="nm">${esc(x)}</span>${x === src ? `<span class="src">来源</span>` : ""}</li>`).join("");
    const on = list.querySelector("li.on");
    if (on) on.scrollIntoView({ block: "nearest" });
  };
  const check = () => {
    const over = mode === "over";
    seg.querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.m === mode); b.setAttribute("aria-checked", b.dataset.m === mode); });
    seg.querySelector('[data-m="over"]').disabled = !!names && !names.length;
    field.hidden = over;
    list.hidden = !over;
    let msg = "", warn = false;
    if (over) {
      ok.disabled = !pick;
      ok.textContent = "覆盖";
      ok.classList.add("danger");
      msg = pick ? `「${pick}」原来的内容会被当前播放的 ${n} 首替换。` : "选一个要覆盖的播放列表。";
      warn = !!pick;
    } else {
      const name = cleanName(inp.value), dup = name && same();
      ok.disabled = !name || !!dup;
      ok.textContent = "保存";
      ok.classList.remove("danger");
      $("save-clear").hidden = !inp.value;
      msg = dup ? `已有同名播放列表「${dup}」。换个名字，或改用「覆盖现有列表」。`
        : BAD_CH.test(inp.value) ? `名称里的 \\ / : * ? " < > | 会换成「-」。` : "";
      warn = !!dup;
    }
    note.textContent = msg;
    note.hidden = !msg;
    note.classList.toggle("warn", warn);
  };
  const setMode = (m) => {
    mode = m;
    if (m === "over") { if (!pick && names && names.includes(src)) pick = src; drawList(); inp.blur(); }
    check();
    if (m === "new") inp.focus();
  };
  const loaded = LMS.playlists().then((r) => { names = (r.playlists_loop || []).map((x) => String(x.playlist)); })
    .catch(() => { names = []; }).then(() => { if (mode === "over") drawList(); check(); });

  inp.value = `当前播放 ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}`;
  mode = "new"; pick = "";
  check();
  dlg.hidden = false;
  inp.focus();
  inp.select();

  const name = await new Promise((done) => {
    const close = (v) => { dlg.hidden = true; document.removeEventListener("keydown", key); inp.blur(); done(v); };
    const submit = async () => {
      if (ok.disabled) return;
      if (mode === "over") return close(pick);
      if (!names) {   // 名称还没取回：先等它，若发现同名就停在弹窗里显示提示
        await loaded;
        if (same()) return check();
      }
      close(cleanName(inp.value));
    };
    // 中文输入法选字时的回车不算提交
    const key = (e) => {
      if (e.key === "Escape") close(null);
      else if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); }
    };
    document.addEventListener("keydown", key);
    inp.oninput = check;
    seg.onclick = (e) => { const b = e.target.closest("button[data-m]"); if (b && !b.disabled && b.dataset.m !== mode) setMode(b.dataset.m); };
    list.onclick = (e) => { const li = e.target.closest("li[data-n]"); if (!li) return; pick = names[li.dataset.n]; drawList(); check(); };
    $("save-clear").onclick = () => { inp.value = ""; check(); inp.focus(); };
    $("save-cancel").onclick = () => close(null);
    ok.onclick = submit;
    dlg.onclick = (e) => { if (e.target === dlg) close(null); };   // 点弹窗外的暗处 = 取消
  });
  if (!name) return;
  await act(async () => {
    const r = await LMS.savePlaylist(name);
    if (r && Number(r.writeError)) throw new Error("曲库正在扫描，稍后再存");
    toast(`${mode === "over" ? "已覆盖播放列表" : "已存为播放列表"}：${name}（${n} 首）`);
    if (typeof Views !== "undefined" && Views.refreshPlaylists) Views.refreshPlaylists();
  }, "保存失败");
}

/* 队列里当前曲目的标记：播放 ▶、暂停 ❙❙、停止 ■。用 SVG 画，避免 iOS 把符号显示成彩色 emoji */
/* ---------- 当前播放：曲目文件被删除 / 换了格式 ----------
   当前播放列表只记着当初加进来的那个文件。文件被删、改名，或 .wav 换成了 .flac，
   这一首就放不出来；曲库重扫后，LMS 的 status 甚至不再列出它（但队列里还占着位置，
   后面曲目的「playlist index」会整体错一位，点歌、删除都会对不上）。
   所以：
   1. status 列出的首数少于 playlist_tracks 时，逐个问「playlist path」取真实地址，按真实位置重排（fixLoop）；
   2. 到磁盘上核对每首的文件还在不在（和「我的喜爱」同一套，只读目录，NAS 整个读不到时不标）；
   3. 有异动才在标题栏出现「更新（N）」：换了格式的原位换成新文件，已不在的移出当前播放。
   每次队列变化（playlist_timestamp）核对一次，之后每分钟再看一次（文件变化不会改队列时间戳）。 */
const QF = { tried: "", at: 0, busy: false, ts: "", paths: null, gone: new Map(), ver: 0 };
const stemOf = (u) => { const f = (typeof Views !== "undefined" && Views.fileOf(u)) || ""; return f.slice(f.lastIndexOf("/") + 1).replace(/\.[^.]+$/, ""); };
function fixLoop(st) {
  const n = Number(st.playlist_tracks) || 0, loop = st.playlist_loop || [];
  if (!QF.paths || QF.ts !== String(st.playlist_timestamp) || QF.paths.length !== n || loop.length >= n) return st;
  const out = []; let j = 0;
  for (let i = 0; i < n; i++) {
    const v = loop[j], url = QF.paths[i];
    if (v && v.url === url) { out.push({ ...v, "playlist index": i }); j++; }
    else out.push({ id: "q-hidden-" + i, title: stemOf(url) || "（未知曲目）", url, "playlist index": i, qhidden: 1 });
  }
  return { ...st, playlist_loop: out };
}
async function checkQueue() {
  const st = S.st;
  if (!st || QF.busy || typeof Views === "undefined") return;
  const ts = String(st.playlist_timestamp), n = Number(st.playlist_tracks) || 0;
  QF.busy = true; QF.tried = ts; QF.at = Date.now();
  try {
    let paths = null;
    if ((st.playlist_loop || []).length < n && n <= 500) {   // status 最多取 500 首；更长的队列不逐首问，免得太慢
      paths = new Array(n);
      for (let i = 0; i < n; i += 8) {   // 8 个一批并发问，几百首也只要一两秒
        await Promise.all(Array.from({ length: Math.min(8, n - i) }, (_, k) => LMS.queuePath(i + k).then((u) => { paths[i + k] = u; })));
      }
    }
    if (!S.st || String(S.st.playlist_timestamp) !== ts) return;   // 核对期间队列又变了：下次再查
    QF.ts = ts; QF.paths = paths;
    const loop = fixLoop(S.st).playlist_loop || [];
    const seen = new Map();
    for (const t of loop) if (t.url && !seen.has(t.url)) seen.set(t.url, { url: t.url });
    const items = [...seen.values()];
    await Views.checkFiles(items);
    if (!S.st || String(S.st.playlist_timestamp) !== ts) return;
    const gone = new Map(items.filter((x) => x.gone).map((x) => [x.url, x.gone]));
    const key = (m) => [...m].map(([u, g]) => u + ">" + (g.twin || "")).join("|");
    if (key(gone) !== key(QF.gone) || paths) { QF.gone = gone; QF.ver++; S.queueKey = ""; S.st = libApply(fixLoop(S.st)); render(); }
  } catch (_) { /* 查不到就当没变化，下次再查 */ }
  finally { QF.busy = false; }
}
/* 有异动的曲目：[{i, url, gone}]，按队列位置 */
function queueGone() {
  const loop = (S.st && S.st.playlist_loop) || [];
  return loop.filter((t) => QF.gone.has(t.url)).map((t) => ({ i: Number(t["playlist index"]), url: t.url, title: t.title, gone: QF.gone.get(t.url) }));
}
function renderQfix() {
  const b = $("btn-qfix"), n = queueGone().length;
  b.hidden = !n;
  b.textContent = n ? `更新（${n}）` : "";
  b.title = n ? `有 ${n} 首的文件被删除或换了格式，点这里处理` : "";
}
/* 处理：换了格式的原位换成新文件（加到末尾 → 移到它后面 → 删掉旧的），已不在的移出当前播放。
   从后往前做，前面的位置不受影响。正在播放 / 暂停的那首不动（删掉它会打断播放）；随机打开时不做（位置对不上） */
async function fixQueue(picks) {
  const st = S.st || {};
  if (Number(st["playlist shuffle"]) > 0) return toast("随机播放打开时没法按原位置更新，请先关掉随机");
  const cur = Number(st.playlist_cur_index), busy = st.mode !== "stop";
  const keep = busy ? picks.filter((p) => p.i === cur) : [];
  picks = picks.filter((p) => !keep.includes(p));
  if (!picks.length) return toast("正在播放的这首先不动，停止后再更新");
  const tw = picks.filter((p) => p.gone.twin), del = picks.length - tw.length;
  const one = picks.length === 1 ? picks[0] : null;
  const msg = one
    ? (one.gone.twin ? `「${one.title}」原来的文件已不在，同一文件夹里有「${one.gone.twin}」。\n换成新文件（位置不变）？`
                     : `「${one.title}」的文件找不到了，可能被删除、改名或移动过，放不出来。\n从当前播放移除？（不会删除任何音乐文件）`)
    : [tw.length ? `${tw.length} 首换成同一文件夹里的新格式文件（位置不变）` : "", del ? `${del} 首文件已不在，移出当前播放` : ""].filter(Boolean).join("；") + "。\n不会删除任何音乐文件。";
  const kept = keep.length ? "\n正在播放的那首先不动，停止后再更新。" : "";
  if (!await ask({ title: one && !one.gone.twin ? "文件已不在" : "更新当前播放？", msg: msg + kept,
    ok: one && !one.gone.twin ? "移除" : "更新", danger: !tw.length, icon: tw.length ? "" : "trash" })) return;
  S.queueKey = "";
  act(async () => {
    // 动手前再核对一次：位置上还是那个文件才改，免得别处刚改过队列
    for (const p of picks) if ((await LMS.queuePath(p.i)) !== p.url) throw new Error("当前播放刚刚有变化，请再点一次");
    const dirs = new Map();
    for (const p of tw) {
      const d = p.url.slice(0, p.url.lastIndexOf("/"));
      if (!dirs.has(d)) dirs.set(d, ((await LMS.folderFiles(d)).folder_loop || []));
      const hit = dirs.get(d).find((x) => x.type === "track" && x.id && Views.fileOf(x.url).endsWith("/" + p.gone.twin));
      p.newId = hit ? hit.id : null;
    }
    let cnt = Number(st.playlist_tracks) || 0, rep = 0, rm = 0, miss = 0;
    for (const p of [...picks].sort((a, b) => b.i - a.i)) {
      if (p.gone.twin && !p.newId) { miss++; continue; }   // 新文件还没进曲库：先不动
      if (p.newId) {
        await LMS.addTracks([p.newId]);                         // 加到末尾（停着时不会自动开始放）
        if (cnt !== p.i + 1) await LMS.move(cnt, p.i + 1);      // 移到旧的那首后面
        await LMS.deleteAt(p.i);                                // 删掉旧的，新的就到了原位置
        rep++;
      } else { await LMS.deleteAt(p.i); cnt--; rm++; }
    }
    QF.tried = ""; QF.gone = new Map(); QF.ver++;
    toast([rep ? `已换成新文件 ${rep} 首` : "", rm ? `已移除 ${rm} 首` : "", miss ? `${miss} 首的新文件还没进曲库，稍后再试` : ""].filter(Boolean).join("，") || "没有可更新的曲目");
  }, "更新失败");
}

const QMARK = {
  play: `<svg class="qmark" viewBox="0 0 12 12" aria-label="播放中"><path d="M2.5 1.5v9l8-4.5z"/></svg>`,
  pause: `<svg class="qmark" viewBox="0 0 12 12" aria-label="已暂停"><rect x="2" y="1.5" width="3" height="9" rx=".8"/><rect x="7" y="1.5" width="3" height="9" rx=".8"/></svg>`,
  stop: `<svg class="qmark" viewBox="0 0 12 12" aria-label="已停止"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>`,
};

function renderQueue(loop, curIdx) {
  if (S.dragging) return;   // 拖动排序时不重绘，松手后再刷新
  const mode = QMARK[S.st.mode] ? S.st.mode : "stop";
  const key = Number(S.st.playlist_timestamp) + ":" + curIdx + ":" + mode + ":" + QF.ver;   // 播放 / 暂停切换时也要重绘标记
  if (key === S.queueKey) return;
  S.queueKey = key;
  renderQfix();
  const box = $("cur-list");
  $("cur-count").textContent = loop.length ? loop.length + " 首" : "";
  $("btn-save").disabled = !loop.length;   // 空队列不能保存
  $("btn-clear").disabled = !loop.length;  // 空队列不能清除：灰色不可点
  $("more-save").disabled = $("more-clear").disabled = !loop.length;   // 三点菜单里的两项同样灰掉
  document.body.classList.toggle("q-empty", !loop.length);   // 空列表加入中：转圈放列表中间，标题行不重复显示
  if (!loop.length) {
    box.innerHTML = `<div class="empty"><span class="e-msg"><svg class="e-ico" viewBox="0 0 64 64" aria-hidden="true"><path d="M24 46V14l28-6v32"/><circle cx="17" cy="46" r="7"/><circle cx="45" cy="40" r="7"/><path d="M24 22l28-6"/></svg><span class="e-t1">当前播放列表为空。</span><span class="e-t2">从资料库里选择您想听的曲目，点击加入。</span></span><span class="e-add"><svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>正在加入…</span></div>`;
    return;
  }
  // 列表重排动画：重画前记下各行位置（按曲目认行），重画后从旧位置滑到新位置；新加的行淡入
  const old = new Map(flipSnap([...box.querySelectorAll("tbody tr[data-k]")]).map(([tr, top]) => [tr.dataset.k, top]));
  const seen = {};
  box.innerHTML = `<table class="tracks cur-table"><thead><tr>
      <th class="num">#</th><th class="cv"></th><th>标题</th><th>艺人</th><th>专辑</th><th class="dur">时长</th>
    </tr></thead><tbody>${loop.map((t) => {
    const i = Number(t["playlist index"]);
    const cls = i === curIdx ? "playing" : i < curIdx ? "past" : "";
    const cid = coverOf(t);
    const cd = isCd(t);   // CD 曲目：封面位置换成醒目的「CD」标记
    const g = QF.gone.get(t.url);
    const note = g ? `<span class="q-note">${g.twin ? `已换成 ${esc(Views.extOf(g.twin))}` : "文件已不在"}</span>` : "";
    const k0 = String(t.id ?? t.url), k = k0 + ":" + (seen[k0] = (seen[k0] || 0) + 1);   // 同一首出现多次时按第几次区分
    return `<tr class="${cls}${cd ? " is-cd" : ""}${g ? " q-gone" : ""}" data-idx="${i}" data-k="${esc(k)}">
      <td class="num">${i === curIdx ? QMARK[mode] : i + 1}</td>
      <td class="cv">${i === curIdx ? `<span class="cv-box">` : ""}${cd ? `<span class="ph cd-tag" aria-label="CD 曲目">CD</span>` : cid ? `<img src="${LMS.cover(cid, 100)}" alt="" loading="lazy">` : (() => { const f = fmtOfTrack(t); return `<span class="ph${f ? " fmt" : ""}">${esc(f)}</span>`; })()}${i === curIdx ? `<span class="cv-mark">${QMARK[mode]}</span></span>` : ""}</td>
      <td class="q-ttl">${note ? `<div class="q-cell"><span class="q-tt">${esc(t.title)}</span>${note}</div>` : esc(t.title)}<span class="q-alb">${esc(t.album || "")}</span></td><td class="q-art">${esc(t.artist || "")}</td><td class="q-albc">${esc(t.album || "")}</td>
      <td class="dur">${t.duration ? fmtTime(t.duration) : ""}</td>
    </tr>`;
  }).join("")}</tbody></table>`;
  if (old.size) {
    const rows = [...box.querySelectorAll("tbody tr[data-k]")];
    flipPlay(rows.filter((tr) => old.has(tr.dataset.k)).map((tr) => [tr, old.get(tr.dataset.k)]));
    const fresh = rows.filter((tr) => !old.has(tr.dataset.k));
    if (fresh.length && fresh.length <= 30 && !flipOff()) fresh.forEach((tr) => tr.classList.add("q-in"));
  }
}

/* 轮询：同一时间只发一个 status 请求（正在等回复时又被叫到，就等这次回来后立刻再查一次）。
   发出时间早于最近一次按键命令的回复一律丢掉——那是命令生效前的旧状态，
   套用上去会让刚按下的播放 / 暂停键先跳回原样，下一秒才变过来，看起来像「滞后」。 */
async function poll() {
  clearTimeout(poll._t);
  if (poll.busy) { poll.again = true; return; }
  poll.busy = true; poll.again = false;
  const sentAt = Date.now();
  try {
    const st = await LMS.status();
    S.fails = 0;
    if (sentAt >= S.cmdAt) {
      S.st = libApply(fixLoop(Resume.apply(st)));
      S.polledAt = Date.now();
      // status 在扫描期间带 rescan:1：页面开着时别处发起的扫描（LMS 设置页、定时插件、自动重扫）也显示进度
      if (Number(st.rescan) === 1 && !Scan.on && !Scan.probe) { Scan.probe = true; scanTick().finally(() => { Scan.probe = false; }); }
      render();
      checkAdding();
      const n = Number(S.st.playlist_tracks) || 0;
      if (!n) { if (QF.gone.size) { QF.gone = new Map(); QF.ver++; } QF.tried = ""; }
      else if (QF.tried !== String(S.st.playlist_timestamp) || Date.now() - QF.at > 60000) checkQueue();
    }
  } catch (e) {
    S.fails++;
    if (S.fails === 3 && !Upd.since && !Halt.since) { toast("与 Daphile 失去连接，正在重试…"); }   // 重启 LMS、关机期间不提示
  }
  poll.busy = false;
  // 页面在后台时降低频率
  poll._t = setTimeout(poll, poll.again ? 0 : document.hidden ? 5000 : 1000);
}

/* ---------- 插件更新提示（侧栏左下，主题开关上方） ----------
   LMS 下载好插件更新后，serverstatus 返回 needsrestart:1，newplugins 末尾括号里是插件名；要重启 LMS 才会装上。
   每分钟查一次；点提示框确认后发 restartserver，等 LMS 重新上线、不再需要重启时刷新页面，载入新版。 */
const Upd = { since: 0, t: 0 };
/* 提示框小字「插件名 · 点此重启 LMS 安装」：「 LMS 」单独一段，手机窄屏由 style.css 藏掉，一行放得下（12-07）；textContent 与原文相同 */
function updSub(name) {
  const s = $("upd-sub"), e = document.createElement("span");
  e.className = "upd-lms"; e.textContent = " LMS ";
  s.textContent = (name ? name + " · " : "") + "点此重启"; s.append(e, "安装");
}
async function checkUpdate() {
  clearTimeout(Upd.t);
  let r = null;
  try { r = await LMS.serverStatus(); } catch (_) { /* 连不上：下次再查 */ }
  const box = $("upd-box");
  if (Upd.since) {
    const waited = Date.now() - Upd.since;
    if (r && !Number(r.needsrestart) && waited > 5000) return location.reload();
    if (waited > 180000) {
      Upd.since = 0;
      box.classList.remove("busy");
      $("upd-title").textContent = "插件更新已就绪";
      updSub("");
      toast("LMS 没有按时重启完成，请到 Daphile 设置页查看");
    } else { Upd.t = setTimeout(checkUpdate, 3000); return; }
  }
  const ready = !!r && Number(r.needsrestart) === 1 && !Number(r.pluginsdownloading);
  if (ready) {
    const m = /\(([^()]*)\)\s*$/.exec(r.newplugins || "");
    updSub(m ? m[1] : "");
  }
  box.hidden = !ready;
  $("btn-set").classList.toggle("has-upd", ready);   // 手机窄屏：齿轮右上角蓝点（style.css），菜单关着也知道有更新
  Upd.t = setTimeout(checkUpdate, document.hidden ? 300000 : 60000);
}
function bindUpdate() {
  $("upd-box").onclick = async () => {
    if (Upd.since) return;
    const playing = S.st && S.st.mode === "play";
    const what = $("upd-sub").textContent.replace(/\s*·?\s*点此重启 LMS 安装$/, "");   // 如「DaphileTouch 0.4.1」
    if (!await ask({
      title: "重启 LMS 安装插件更新？", icon: "restart", ok: "重启", danger: playing,
      msg: [what && "要安装：" + what, playing && "正在播放的音乐会中断。", "重启约需一分钟，完成后页面自动刷新。"].filter(Boolean).join("\n"),
    })) return;
    if (Upd.since) return;   // 弹窗开着时已被别处触发
    Upd.since = Date.now();
    $("upd-box").classList.add("busy");
    $("upd-title").textContent = "正在重启…";
    try { await LMS.restartServer(); } catch (_) { /* 重启时连接常被直接断开，属正常 */ }
    Upd.t = setTimeout(checkUpdate, 5000);
  };
}

/* 「当前播放」拖动排序：按住 0.3 秒提起整行，上下拖动，松手后用 playlist move 写回 LMS。
   按住前手指/鼠标移动超过 8px 视为滚动，不提起。 */
function bindReorder() {
  const box = $("cur-list");
  const HOLD_MS = 300, SLOP = 8, EDGE = 60;
  let timer = null, drag = null, sx = 0, sy = 0, pid = null, lastY = 0, raf = 0;

  const rows = () => [...box.querySelectorAll("tbody tr[data-idx]")];

  function lift(tr) {
    timer = null;
    drag = { tr, from: Number(tr.dataset.idx), baseY: sy + box.scrollTop };
    S.dragging = true;
    tr.classList.add("lifted");
    box.classList.add("reordering");
    try { box.setPointerCapture(pid); } catch (e) { /* 忽略 */ }
    if (navigator.vibrate) navigator.vibrate(10);
    tick();
  }

  // 跟随指针移动；越过相邻行的一半就和它交换位置
  function follow() {
    const tr = drag.tr;
    let dy = lastY + box.scrollTop - drag.baseY;
    let next = tr.nextElementSibling, prev = tr.previousElementSibling;
    // 被越过的行滑到让出来的位置（FLIP），不再瞬间跳过去
    while (next && dy > next.offsetHeight / 2) {
      const s = flipSnap([next]); next.after(tr); flipPlay(s);
      drag.baseY += next.offsetHeight; dy -= next.offsetHeight; next = tr.nextElementSibling;
    }
    while (prev && dy < -prev.offsetHeight / 2) {
      const s = flipSnap([prev]); prev.before(tr); flipPlay(s);
      drag.baseY -= prev.offsetHeight; dy += prev.offsetHeight; prev = tr.previousElementSibling;
    }
    tr.style.transform = `translateY(${dy}px)`;
  }

  // 拖到列表上下边缘时自动滚动
  function tick() {
    if (!drag) return;
    const r = box.getBoundingClientRect();
    // 窄屏列表铺到 Tab 条下面：下边缘按播放条上沿算
    const bot = matchMedia("(max-width: 500px)").matches ? Math.min(r.bottom, $("player").getBoundingClientRect().top) : r.bottom;
    const v = lastY < r.top + EDGE ? -(r.top + EDGE - lastY) / 4 : lastY > bot - EDGE ? (lastY - (bot - EDGE)) / 4 : 0;
    if (v) { box.scrollTop += Math.max(-20, Math.min(20, v)); follow(); }
    raf = requestAnimationFrame(tick);
  }

  function finish(commit) {
    cancelAnimationFrame(raf);
    const { tr, from } = drag;
    const to = rows().indexOf(tr);
    const s = flipSnap([tr]);   // 松手：从手指处落回空位
    tr.classList.remove("lifted");
    tr.style.transform = "";
    flipPlay(s);
    box.classList.remove("reordering");
    drag = null;
    S.dragging = false;
    S.justDragged = true;
    setTimeout(() => { S.justDragged = false; }, 80);
    S.queueKey = "";   // 强制按 LMS 的新顺序重绘
    if (commit && to >= 0 && to !== from) act(() => LMS.move(from, to), "调整顺序失败");
    else if (S.st) render();
  }

  box.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || e.target.closest("[data-del]")) return;
    const tr = e.target.closest("tbody tr[data-idx]");
    if (!tr) return;
    sx = e.clientX; sy = lastY = e.clientY; pid = e.pointerId;
    clearTimeout(timer);
    timer = setTimeout(() => lift(tr), HOLD_MS);
  });
  box.addEventListener("pointermove", (e) => {
    if (timer) {
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) { clearTimeout(timer); timer = null; }
      return;
    }
    if (!drag) return;
    e.preventDefault();
    lastY = e.clientY;
    follow();
  });
  const end = (commit) => () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (drag) finish(commit);
  };
  box.addEventListener("pointerup", end(true));
  box.addEventListener("pointercancel", end(false));
  // 触屏：提起后阻止页面滚动；长按不弹系统菜单
  box.addEventListener("touchmove", (e) => { if (drag) e.preventDefault(); }, { passive: false });
  box.addEventListener("contextmenu", (e) => { if (drag || timer) e.preventDefault(); });
}

/* 滑动删除后松手会产生一次 click，吞掉它，免得被当成「播放这首」或「进入」 */
function swallowClick(box) {
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  box.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => box.removeEventListener("click", stop, true), 400);
}

/* 向左滑动删除（当前播放列表）：横向拖动整行，右边露出红色按钮（最宽 76px，垃圾篓居中）。
   拉到按钮露满（72px 起，变深红）松手即删除，不够就弹回；之后几乎不再变长（最多 +4px 弹性）。
   rowSel：可滑动的行；onDelete(row) 负责删除并重绘（可返回 Promise）。拖动排序进行中不触发。 */
function bindSwipe(box, rowSel, onDelete) {
  const THRESH = 72, MAX = 76, ELASTIC = 4, START = 10;
  let sw = null;
  const back = (row) => {
    row.classList.remove("sw-move", "swipe-arm", "sw-del");
    row.style.setProperty("--sx", "0px");
    setTimeout(() => { if (!row.classList.contains("sw-move")) { row.classList.remove("swiping"); row.style.removeProperty("--sx"); } }, 220);
  };
  const remove = (row) => {
    row.classList.remove("sw-move");
    row.classList.add("sw-del");   // 停在原位淡出，不再整行滑出（否则会露出整条红底）
    Promise.resolve(onDelete(row)).catch(() => {})
      .finally(() => setTimeout(() => { if (row.isConnected) back(row); }, 2500));   // 删除失败或未重绘就弹回
  };
  box.addEventListener("pointerdown", (e) => {
    sw = null;
    if (e.button > 0 || S.dragging) return;
    const row = e.target.closest(rowSel);
    if (row && box.contains(row)) sw = { row, x: e.clientX, y: e.clientY, dx: 0, on: false, id: e.pointerId };
  });
  box.addEventListener("pointermove", (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (!sw.on) {
      if (S.dragging || Math.abs(dy) > START) { sw = null; return; }   // 竖向移动是滚动或排序
      if (dx > -START) return;   // 只认左滑
      sw.on = true;
      sw.row.classList.add("swiping", "sw-move");
      try { box.setPointerCapture(sw.id); } catch (_) { /* 忽略 */ }
    }
    e.preventDefault();
    const pull = Math.max(0, -dx);   // 行向左移的距离
    // 超过 MAX 后只有很小的弹性余量，最多再多出 ELASTIC
    const shown = pull <= MAX ? pull : MAX + ELASTIC * (1 - 1 / (1 + (pull - MAX) / 60));
    sw.dx = -Math.round(shown);
    sw.row.style.setProperty("--sx", sw.dx + "px");
    sw.row.classList.toggle("swipe-arm", -sw.dx >= THRESH);   // 变深红 = 松手就删
  });
  const end = (ok) => (e) => {
    if (!sw || e.pointerId !== sw.id) return;
    const { row, on, dx } = sw;
    sw = null;
    if (!on) return;
    swallowClick(box);
    if (!ok || -dx < THRESH) return back(row);
    remove(row);
  };
  box.addEventListener("pointerup", end(true));
  box.addEventListener("pointercancel", end(false));
}

/* 左下角深浅界面开关：默认跟随系统（iPad「自动」深浅色到点就切换）。
   手动拨开关只临时盖过系统：记成「主题@当时的系统主题」，系统下次切换时作废，重新跟随系统；
   拨回与系统相同的主题也等于恢复跟随。 */
function bindTheme() {
  const KEY = "daphile.themeOverride", root = document.documentElement, btn = $("btn-theme");
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const sysTheme = () => (mq.matches ? "dark" : "light");
  const sync = () => {
    const dark = root.dataset.theme === "dark";
    btn.setAttribute("aria-checked", String(dark));
    btn.title = dark ? "切换到浅色界面" : "切换到深色界面";
  };
  const apply = (t) => {
    root.classList.add("theme-anim");
    root.dataset.theme = t;
    clearTimeout(apply._t);
    apply._t = setTimeout(() => root.classList.remove("theme-anim"), 350);
    sync();
  };
  /* 手机窄屏：12-03 晚用户改主意，顶栏齿轮右边也放开关，规则同 iPad（手动临时盖过系统，系统切换时恢复跟随） */
  btn.onclick = () => {
    const t = root.dataset.theme === "dark" ? "light" : "dark", sys = sysTheme();
    try {
      if (t === sys) localStorage.removeItem(KEY);       // 与系统一致：回到跟随系统
      else localStorage.setItem(KEY, t + "@" + sys);
    } catch (e) { /* 存不了就只对本次有效 */ }
    apply(t);
  };
  const onSys = () => {
    try { localStorage.removeItem(KEY); } catch (_) { /* 忽略 */ }
    apply(sysTheme());
  };
  if (mq.addEventListener) mq.addEventListener("change", onSys);
  else if (mq.addListener) mq.addListener(onSys);         // 老版 Safari（iOS 13 及以前）
  /* 跨 500px 断点（转屏、拉窗口）时按本机记忆重算一次：记忆作废（系统已换色）就跟随系统 */
  const narrow = matchMedia("(max-width: 500px)");
  const fit = () => {
    let o = null;
    try { o = (localStorage.getItem(KEY) || "").split("@"); } catch (_) { /* 忽略 */ }
    const sys = sysTheme(), t = o && o[1] === sys && (o[0] === "dark" || o[0] === "light") ? o[0] : sys;
    if (root.dataset.theme !== t) apply(t);
  };
  if (narrow.addEventListener) narrow.addEventListener("change", fit);
  else if (narrow.addListener) narrow.addListener(fit);
  sync();
}

function bindPlayer() {
  $("btn-play").onclick = () => {
    // 先在界面上切换（按键图标、进度走停、频谱），不等 LMS 回复；命令失败时下一次轮询会改回真实状态
    const st = S.st;
    const wasOff = st && Number(st.power) !== 1, wasStop = st && st.mode === "stop";
    const r = st && st._resume; if (r) st._resume = null;   // 记住的进度只用一次（连按两下不会再跳一次）
    if (st && !wasOff && (S.cur || wasStop)) {
      const now = Date.now();
      if (st.mode === "play") st.time = Number(st.time || 0) + (now - S.polledAt) / 1000;
      S.polledAt = now;
      st.mode = st.mode === "play" ? "pause" : "play";
      S.cmdAt = now;                // 在这之前发出、还没回来的轮询作废
      render();
    }
    act(async () => {
      if (wasOff) await LMS.power(1);
      if (r) { Resume.set(LMS.playerId, null); await LMS.resumeAt(r.idx, r.t); }   // 暂停时转过来的：从记住的位置接着放
      else await (wasStop ? LMS.play() : LMS.toggle());
    });
  };
  // 静音不用 LMS 的 muting（RaopBridge 1.8.12 下 AirPlay 设备会出错），改为：记住音量 → 设 0；取消时恢复。按钮在音量面板里
  const toggleMute = () => act(async () => {
    const key = "daphile.mutevol." + LMS.playerId;
    const vol = Number(S.st && S.st["mixer volume"]);
    if (vol < 0) return LMS.mute(0);   // LMS 自带静音留下的状态：直接解除，音量自动恢复
    if (vol > 0) {
      try { localStorage.setItem(key, String(vol)); } catch (_) { /* 忽略 */ }
      return LMS.volume(0);
    }
    let back = 0;
    try { back = Number(localStorage.getItem(key)) || 0; } catch (_) { /* 忽略 */ }
    return LMS.volume(back > 0 ? back : 50);   // 没记录时恢复到 50
  }, "静音切换失败");
  $("btn-prev").onclick = () => act(LMS.prev);
  $("btn-next").onclick = () => act(LMS.next);
  $("btn-shuffle").onclick = () => act(() => LMS.shuffle(Number(S.st?.["playlist shuffle"]) > 0 ? 0 : 1));
  $("btn-repeat").onclick = () => act(() => LMS.repeat((Number(S.st?.["playlist repeat"]) + 1) % 3));
  // 捕获阶段：在按键自己的 onclick 改图标之前读状态。只在手机窄屏；播放页开着时不显示（播放页按键也是转点这里）
  $("player").addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("#btn-shuffle, #btn-play, #btn-next");
    if (b && !b.disabled && psNarrow.matches && $("ps-sheet").hidden) tapHud(b);
    // 按键音（12-07）：手机窄屏播放条的随机 / 播放暂停 / 下一首 / 封面心形；播放页开着时不响
    const k = e.target.closest && e.target.closest("#btn-shuffle, #btn-play, #btn-next, #lcd-fav");
    if (k && !k.disabled && psNarrow.matches && $("ps-sheet").hidden) AddSnd.click();
  }, true);
  bindTheme();
  // iOS Safari 只有页面上挂了 touchstart 监听时，手指按住才会触发 :active（行被点时的加深底色）
  document.addEventListener("touchstart", () => {}, { passive: true });
  /* 右侧曲目详情（正在播放信息）：按钮开关；点当前播放列表的空白处，或在详情上向右滑，都会向右收起 */
  const q = $("queue");
  const setQueue = (open) => {
    q.hidden = !open;
    q.classList.remove("closing");
    q.style.transition = q.style.transform = "";
    $("app").classList.toggle("queue-open", open);
    $("btn-queue").classList.toggle("on", open);
  };
  /* 向右收起：先滑出去（.closing 动画），动画结束再真正隐藏；from 为当前已拖出的距离 */
  const closeQueue = (from = 0) => {
    if (q.hidden || q.classList.contains("closing")) return;
    q.style.transition = "transform .2s ease-in";
    q.style.transform = `translateX(${from}px)`;
    q.classList.add("closing");
    requestAnimationFrame(() => { q.style.transform = "translateX(100%)"; });
    setTimeout(() => setQueue(false), 210);
  };
  /* 详情和左侧窗口（选曲页、CD 页等）不同时开着，谁后打开谁留下：
     - 打开详情时左侧窗口开着：先让详情出来，停一下再把左侧窗口缩回；
     - 详情开着时从左侧边栏打开一个页面：先让左侧窗口出来，停一下再把详情收起（S.pickerOpened，views.js 调用）。
     这样看得出是「新的来了、旧的走了」，而不是两边同时在动。两种情况共用一个计时器，后点的作废先点的 */
  let swapTimer = 0;
  const qOpen = () => !q.hidden && !q.classList.contains("closing");
  $("btn-queue").onclick = () => {
    clearTimeout(swapTimer);
    if (!q.hidden) return closeQueue();
    setQueue(true);
    if (typeof Views !== "undefined" && Views.pickerOpen())
      swapTimer = setTimeout(() => { if (qOpen() && Views.pickerOpen()) Views.closePicker(); }, 280);
  };
  S.pickerOpened = () => {
    clearTimeout(swapTimer);
    if (qOpen()) swapTimer = setTimeout(() => { if (qOpen() && Views.pickerOpen()) closeQueue(); }, 280);
  };
  S.closeQueue = closeQueue;   // fitPlayer 在窗口太窄放不下详情时调用
  /* 在详情上向右滑：面板跟着手指右移，拉过面板宽度 1/4（或快速一甩）松手即收起，不够就弹回；竖向移动留给滚动 */
  {
    const START = 12;
    let g = null;
    q.addEventListener("pointerdown", (e) => {
      g = null;
      if (e.button > 0 || q.hidden || q.classList.contains("closing")) return;
      g = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, dx: 0, v: 0, t: e.timeStamp };
    });
    q.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.on) {
        if (Math.abs(dy) > START) { g = null; return; }            // 竖向：是滚动
        if (dx < START || dx < Math.abs(dy) * 1.5) return;          // 还没确定是向右横滑
        g.on = true;
        q.style.transition = "none";
        try { q.setPointerCapture(g.id); } catch (_) { /* 忽略 */ }
      }
      e.preventDefault();
      const x = Math.max(0, dx - START);                           // 扣掉起步的 12px，面板不会突然一跳
      g.v = (x - g.dx) / Math.max(8, e.timeStamp - g.t);           // 速度 px/ms
      g.dx = x; g.t = e.timeStamp;
      q.style.transform = `translateX(${x}px)`;
    });
    const end = (ok) => (e) => {
      if (!g || e.pointerId !== g.id) return;
      const { on, dx, v } = g;
      g = null;
      if (!on) return;
      S.justSwiped = Date.now();                                   // 滑完松手产生的点击不当作点按
      if (ok && (dx > q.offsetWidth / 4 || (v > 0.6 && dx > 30))) return closeQueue(dx);
      q.style.transition = "transform .2s ease";
      q.style.transform = "";
      setTimeout(() => { if (!q.style.transform) q.style.transition = ""; }, 220);
    };
    q.addEventListener("pointerup", end(true));
    q.addEventListener("pointercancel", end(false));
    q.addEventListener("click", (e) => { if (Date.now() - (S.justSwiped || 0) < 300) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  // 正在播放时只清除其他曲目，当前这首保留并继续播放；暂停或停止时清除整个队列
  $("btn-clear").onclick = async () => {
    const st = S.st || {};
    const n = Number(st.playlist_tracks) || 0;
    if (st.mode === "play" && S.cur) {
      if (n <= 1) return toast("只有正在播放的这一首，没有其他曲目可清除");
      if (!await ask({ title: "清除其他曲目？", icon: "trash", ok: "清除", danger: true,
        msg: `保留正在播放的「${S.cur.title || "当前曲目"}」，清除其余 ${n - 1} 首。` })) return;
      S.queueKey = "";
      return act(async () => { const k = await LMS.clearOthers(); toast(`已清除 ${k} 首，正在播放的保留`); }, "清除失败");
    }
    if (await ask({ title: "清除当前播放？", icon: "trash", ok: "清除", danger: true,
      msg: `当前播放的 ${n} 首会全部移出列表（曲库里的文件不受影响）。` })) act(LMS.clear, "清除失败");
  };
  $("btn-save").onclick = saveQueue;
  $("lcd-fav").onclick = (e) => { e.stopPropagation(); toggleFav(); };
  $("btn-qfix").onclick = () => fixQueue(queueGone());
  $("np-meta").onclick = (e) => { const b = e.target.closest("[data-folder]"); if (b) Views.openFolder(b.dataset.folder); };
  bindReorder();
  // 当前播放：向左滑动一行即从队列移除
  bindSwipe($("cur-list"), "tbody tr[data-idx]", (row) => {
    S.queueKey = "";   // 下一次轮询按 LMS 的新队列重绘
    return act(() => LMS.deleteAt(row.dataset.idx), "移除失败");
  });
  /* 选曲窗口打开时，在当前播放列表里按下任何地方（鼠标或手指）：选曲窗口缩回。
     这一下只用来收起窗口，不播放、不开始拖动或滑动删除，免得误点切歌；收起后再点才生效 */
  $("cur-list").addEventListener("pointerdown", (e) => {
    if (typeof Views === "undefined" || !Views.pickerOpen()) return;
    Views.closePicker();
    S.pickerClosedAt = Date.now();
    e.stopPropagation();
  }, true);
  $("cur-list").addEventListener("click", (e) => {
    if (Date.now() - (S.pickerClosedAt || 0) < 800) { e.stopPropagation(); e.preventDefault(); S.pickerClosedAt = 0; }
  }, true);
  $("cur-list").onclick = (e) => {
    if (S.justDragged) return;   // 刚拖完松手产生的点击，不当作「播放这首」
    const tr = e.target.closest("tr[data-idx]");
    if (!tr) {                   // 点在列表的空白处（不在任何一行上）：收起右侧详情
      if (!e.target.closest("button, a, input, th")) closeQueue();
      return;
    }
    if (tr.classList.contains("q-gone")) {   // 文件已不在 / 已换格式：放不出来，改为问要不要更新这一首
      const p = queueGone().find((x) => String(x.i) === tr.dataset.idx);
      if (p) return fixQueue([p]);
    }
    act(async () => {
      if (S.st && Number(S.st.power) !== 1) await LMS.power(1);
      await LMS.jump(tr.dataset.idx);
    });
  };

  /* 播放设备：列出网络上的 LMS 播放器，打勾的是当前控制的设备 */
  const SPEAKER = `<svg viewBox="0 0 24 24" width="22" height="22"><rect x="6" y="2.5" width="12" height="19" rx="2.5" fill="currentColor"/><circle cx="12" cy="14.5" r="3.4" fill="var(--bar-solid)"/><circle cx="12" cy="7" r="1.6" fill="var(--bar-solid)"/></svg>`;
  /* 把播放器列表填进播放条的 AirPlay 弹窗 */
  async function fillDevices(ul, quiet = false) {
    const multi = SyncOut.on;
    ul.classList.toggle("multi", multi);
    ul.setAttribute("aria-multiselectable", String(multi));
    $("dev-hint").hidden = !multi;
    if (!quiet) ul.innerHTML = `<li class="dev-empty">正在查找设备…</li>`;
    try {
      // 多选模式：当前设备 + 和它同组的设备打勾
      const [list, buddies] = await Promise.all([LMS.players(), multi ? LMS.syncedWith().catch(() => []) : []]);
      // 多选模式下只剩一台勾着：它的勾变灰、不能点（至少要留一台在放）
      const isOn = (p) => p.playerid === LMS.playerId || buddies.includes(p.playerid);
      const onCount = list.filter((p) => isOn(p) && Number(p.connected) === 1).length;
      ul.innerHTML = list.length ? list.map((p) => {
        const online = Number(p.connected) === 1;
        const cur = p.playerid === LMS.playerId;
        const on = isOn(p);
        const last = multi && on && online && onCount <= 1;
        const cls = [cur ? "cur" : "", multi && on ? "on" : "", online ? "" : "offline", last ? "last" : ""].join(" ");
        return `<li data-pid="${esc(p.playerid)}" class="${cls}" role="option" aria-selected="${multi ? on : cur}"${last ? ` aria-disabled="true" title="至少要勾选一台设备"` : ""}>
          <span class="dev-ico">${SPEAKER}</span>
          <span class="dev-name">${esc(p.name)}${online ? "" : `<small>离线</small>`}</span>
          <span class="dev-chk"></span></li>`;
      }).join("") : `<li class="dev-empty">没有找到播放设备</li>`;
    } catch (err) { ul.innerHTML = `<li class="dev-empty">查找失败：${esc(err.message)}</li>`; }
  }
  const devName = (li) => li.querySelector(".dev-name").firstChild.textContent.trim();
  /* 网页改为控制另一台设备（AirPlay 转移完成后调用） */
  function switchPlayer(li, msg = "已切换到 ") {
    const pid = li.dataset.pid;
    if (pid === LMS.playerId) return;
    LMS.setPlayer(pid);
    try { localStorage.setItem("daphile.player", pid); } catch (err) { /* 忽略 */ }
    S.queueKey = ""; S.npKey = null;
    S.cmdAt = Date.now();          // 切换前发出、还没回来的旧设备轮询作废（否则会拿旧设备的状态核对新设备记住的进度）
    toast(msg + devName(li));
    poll();
    syncRhythmDelay();
  }
  /* 播放条上的 AirPlay：把正在放的声音转到另一台设备（队列、当前曲目、进度一起带过去），
     原设备暂停，网页随后控制新设备 */
  async function transferTo(li) {
    const pid = li.dataset.pid;
    if (pid === LMS.playerId || transferTo.busy) return;
    transferTo.busy = true;
    toast("正在转到 " + devName(li) + "…");
    try {
      // 当前设备若是「暂停时转过来、停着」的，LMS 报不出进度，用网页记住的位置
      const r = S.st && S.st._resume;
      const { resume } = await LMS.transfer(LMS.playerId, pid, r ? r.t : null);
      Resume.set(pid, resume);
      if (r) Resume.set(LMS.playerId, null);
      switchPlayer(li, "已转到 ");
    } catch (err) {
      toast(err.message === "当前播放列表是空的" ? "当前没有正在播放的内容，无需转移" : "转移失败：" + err.message);
    } finally { transferTo.busy = false; }
  }
  const pickedDevice = (e) => {
    const li = e.target.closest("li[data-pid]");
    return li && !li.classList.contains("offline") ? li : null;   // 离线设备点了不响应
  };

  // 播放条上的 AirPlay 弹窗：把正在播放的内容转到另一台设备（切换喇叭）
  const devBox = $("devices");
  const closeDevices = () => { devBox.hidden = true; devBox.classList.remove("from-top"); volHome(); $("btn-devices").classList.remove("on"); $("cur-dev-btn").classList.remove("on"); };
  // top：手机窄屏从标题栏中间的设备名打开，弹窗改从顶部往下出（同一个列表、同样的点选逻辑）
  const openDevices = (top) => {
    closeVol(); closeSet(); closeMore();
    devBox.classList.toggle("from-top", !!top);
    devBox.hidden = false;
    $(top ? "cur-dev-btn" : "btn-devices").classList.add("on");
    fillDevices($("device-list"));
    /* 手机窄屏没有喇叭键（12-03）：音量面板整块搬进设备下拉的底部，收起时搬回播放条 */
    if (top) {
      const vb = $("vol-pop");
      devBox.append(vb); vb.classList.add("in-dev"); vb.hidden = false;
      if (Grp.ids.length > 1) refreshGroup();
    }
    popIn(devBox, $(top ? "cur-dev-btn" : "btn-devices"));
  };
  const volHome = () => {
    const vb = $("vol-pop");
    if (!vb.classList.contains("in-dev")) return;
    vb.classList.remove("in-dev"); vb.hidden = true; S.volDrag = false;
    document.querySelector(".player .vol-wrap").append(vb);
  };
  $("btn-devices").onclick = (e) => {
    e.stopPropagation();
    if (!devBox.hidden) return closeDevices();
    openDevices(false);
  };
  $("cur-dev-btn").onclick = (e) => {
    e.stopPropagation();
    if (!devBox.hidden) return closeDevices();
    openDevices(true);
  };
  $("device-list").onclick = (e) => {
    const li = pickedDevice(e); if (!li) return;
    if (SyncOut.on) return li.classList.contains("last") ? undefined : toggleSync(li);   // 最后一台：灰勾，点了不响应
    closeDevices(); transferTo(li);
  };
  /* 合并输出：勾上 = 开机（不自动续播它自己的列表）后加入当前设备的组，跟着放同一首；
     取消 = 退出组（那台停止，其余照常）。每台都能取消，但至少留一台：
     取消的是正在控制的设备时，网页改为控制组里还勾着的一台，音乐在那边接着放（LMS 会把播放列表交给它） */
  async function toggleSync(li) {
    const pid = li.dataset.pid, ul = $("device-list");
    if (ul.querySelector("li.busy")) return;
    const join = !li.classList.contains("on");
    const rest = [...ul.querySelectorAll("li.on[data-pid]")].filter((x) => x !== li && !x.classList.contains("offline"));
    if (!join && !rest.length) return toast("至少要勾选一台设备");
    li.classList.add("busy");
    await act(async () => {
      if (join) { await LMS.powerOf(pid, 1); await LMS.syncTo(pid, LMS.playerId); }
      else await LMS.unsync(pid);
      if (!join && pid === LMS.playerId) return switchPlayer(rest[0], `已退出：${devName(li)}，现在控制 `);
      toast((join ? "已加入：" : "已退出：") + devName(li));
    }, join ? "加入失败" : "退出失败");
    if (!devBox.hidden) await fillDevices(ul, true);
    else li.classList.remove("busy");
  }
  window.refreshDevices = () => { if (!devBox.hidden) fillDevices($("device-list"), true); };
  document.addEventListener("click", (e) => {
    if (!devBox.hidden && !e.target.closest(".dev-wrap") && !e.target.closest("#cur-dev-btn")) closeDevices();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDevices(); closeVol(); closeMore(); } });

  /* 播放条上的音量面板：点喇叭键打开（与 AirPlay 弹窗互斥）。能调音量的设备拖滑块调；固定输出的设备滑块灰掉、不能拖 */
  const volBox = $("vol-pop"), volRange = $("vol-range");
  const closeVol = () => { volBox.hidden = true; $("btn-mute").classList.remove("on"); S.volDrag = false; };
  $("btn-mute").onclick = (e) => {
    e.stopPropagation();
    if (!volBox.hidden) return closeVol();
    closeDevices(); closeSet();
    volBox.hidden = false;
    $("btn-mute").classList.add("on");
    popIn(volBox, $("btn-mute"));
    if (Grp.ids.length > 1) refreshGroup();   // 合并播放：打开时马上查一次各台音量
  };
  $("vol-mute").onclick = toggleMute;
  document.addEventListener("click", (e) => {
    if (!volBox.hidden && !volBox.classList.contains("in-dev") && !e.target.closest(".vol-wrap")) closeVol();
  });
  /* 小窗口（AirPlay、音量、齿轮菜单）开着时，按在小窗口外面：这一下只用来关小窗口，
     不播放、不加歌、不开始拖动或滑动删除（和选曲窗口开着时点当前播放一样）。
     小窗口自己、打开它们的按键（点了是切换）、确认弹窗不算外面 */
  /* 三点菜单（手机窄屏顶栏右上，12-03）：保存播放列表 / 清除播放列表。
     菜单项直接点原来的「存为列表」和垃圾桶键（窄屏隐藏但节点还在），存列表弹窗、清除确认、正在播放只清其他曲目等逻辑都不变 */
  const moreBox = $("more-pop"), moreBtn = $("btn-more");
  const closeMore = () => { moreBox.hidden = true; moreBtn.classList.remove("on"); moreBtn.setAttribute("aria-expanded", "false"); };
  S.closeMore = closeMore;   // 齿轮菜单、Tab 切换时也收起
  S.closeDevices = closeDevices; S.closeVol = closeVol;   // 播放页打开时收起这些弹窗
  moreBtn.onclick = (e) => {
    e.stopPropagation();
    if (!moreBox.hidden) return closeMore();
    closeDevices(); closeVol(); closeSet();
    moreBox.hidden = false;
    const r = moreBtn.getBoundingClientRect();
    moreBox.style.top = (r.bottom + 6) + "px"; moreBox.style.bottom = "auto";
    moreBox.style.left = Math.max(8, Math.min(r.right - moreBox.offsetWidth, innerWidth - moreBox.offsetWidth - 8)) + "px";
    moreBtn.classList.add("on"); moreBtn.setAttribute("aria-expanded", "true");
    popIn(moreBox, moreBtn);
  };
  moreBox.onclick = (e) => {
    const it = e.target.closest("[data-v]");
    if (!it || it.disabled) return;
    closeMore();
    $(it.dataset.v === "save" ? "btn-save" : "btn-clear").click();
  };
  const POPS = ".dev-wrap, .vol-wrap, #set-pop, #btn-set, #ask-dlg, #more-pop, #btn-more";
  const popOpen = () => !devBox.hidden || !volBox.hidden || !$("set-pop").hidden || !moreBox.hidden;
  document.addEventListener("pointerdown", (e) => {
    if (!popOpen() || e.target.closest(POPS)) return;
    closeDevices(); closeVol(); closeSet(); closeMore();
    S.popClosedAt = Date.now();
    e.stopPropagation();
  }, true);
  document.addEventListener("click", (e) => {
    if (Date.now() - (S.popClosedAt || 0) < 800) { e.stopPropagation(); e.preventDefault(); S.popClosedAt = 0; }
  }, true);
  /* 拖动中每 150ms 最多发一条 mixer volume（不节流的话一次拖动会发出上百条，AirPlay 设备跟不上），松手时补发最后的值。
     拖动期间（S.volDrag）轮询照常，但不把滑块拨回旧值；松手的命令回来后（act 作废之前发出的轮询）才恢复跟随 */
  const VOL_GAP = 150;
  let volAt = 0, volTimer = 0, volSent = -1, volP = null;
  const volSend = (v) => {
    const neg = Number(S.st?.["mixer volume"]) < 0;   // LMS 自带静音留下的负数音量：先解除再设
    volAt = Date.now(); volSent = v;
    if (S.st) S.st["mixer volume"] = v;
    volP = (async () => { if (neg) await LMS.mute(0); await LMS.volume(v); })().catch((err) => toast("调节音量失败：" + err.message));
    return volP;
  };
  volRange.addEventListener("input", () => {
    const v = Number(volRange.value);
    S.volDrag = true;
    setVolUI(v);
    clearTimeout(volTimer);
    const wait = VOL_GAP - (Date.now() - volAt);
    if (wait <= 0) volSend(v);
    else volTimer = setTimeout(() => volSend(Number(volRange.value)), wait);
  });
  volRange.addEventListener("change", () => {
    clearTimeout(volTimer);
    const v = Number(volRange.value);
    act(async () => { if (v !== volSent) volSend(v); await volP; }).then(() => {
      // 等命令期间可能套上了命令生效前发出的轮询（旧音量），先写回松手的值再放开，滑块不会弹回去一下
      if (S.st) S.st["mixer volume"] = v;
      S.volDrag = false; render();
    });
  });

  /* 合并播放时每台一行：拖滑块只调这一台（同样每 150ms 最多一条，松手补发最后的值）；点这一行的喇叭键只静音这一台 */
  const gbox = $("vol-group"), gs = {};   // gs[pid] = { at, timer, sent, p }
  const gSet = (pid, v) => {
    const g = gs[pid] || (gs[pid] = { at: 0, timer: 0, sent: -1, p: null });
    const neg = Number(Grp.info[pid]?.vol) < 0;
    g.at = Date.now(); g.sent = v;
    if (Grp.info[pid]) Grp.info[pid].vol = v;
    if (pid === LMS.playerId && S.st) S.st["mixer volume"] = v;
    g.p = (async () => { if (neg) await LMS.muteOf(pid, 0); await LMS.volumeOf(pid, v); })()
      .catch((err) => toast("调节音量失败：" + err.message));
    return g.p;
  };
  const gRow = (e) => e.target.closest(".vg-item");
  gbox.addEventListener("input", (e) => {
    const row = gRow(e); if (!row || !e.target.matches(".vol-range")) return;
    const pid = row.dataset.pid, v = Number(e.target.value), g = gs[pid] || (gs[pid] = { at: 0, timer: 0, sent: -1, p: null });
    Grp.drag[pid] = true;
    if (pid === LMS.playerId) S.volDrag = true;
    setRowVol(row, v);
    clearTimeout(g.timer);
    const wait = VOL_GAP - (Date.now() - g.at);
    if (wait <= 0) gSet(pid, v);
    else g.timer = setTimeout(() => gSet(pid, Number(e.target.value)), wait);
  });
  gbox.addEventListener("change", async (e) => {
    const row = gRow(e); if (!row || !e.target.matches(".vol-range")) return;
    const pid = row.dataset.pid, v = Number(e.target.value), g = gs[pid];
    clearTimeout(g && g.timer);
    if (!g || v !== g.sent) gSet(pid, v);
    await gs[pid].p;
    Grp.cmdAt[pid] = Date.now(); S.cmdAt = Date.now();   // 命令回来之前发出的查询作废，滑块不弹回
    if (Grp.info[pid]) Grp.info[pid].vol = v;
    if (pid === LMS.playerId && S.st) S.st["mixer volume"] = v;
    Grp.drag[pid] = false;
    if (pid === LMS.playerId) S.volDrag = false;
    renderGroup();
  });
  // 静音不用 LMS 的 muting（AirPlay 设备会出错）：记住音量 → 设 0；再点恢复（没记录时 50）
  gbox.addEventListener("click", async (e) => {
    const mb = e.target.closest(".vol-mute"), row = gRow(e);
    if (!mb || !row || mb.disabled) return;
    const pid = row.dataset.pid, key = "daphile.mutevol." + pid, vol = Number(Grp.info[pid]?.vol);
    let v;
    if (vol < 0) { await LMS.muteOf(pid, 0).catch((err) => toast("静音切换失败：" + err.message)); Grp.at = 0; return refreshGroup(); }
    if (vol > 0) { try { localStorage.setItem(key, String(vol)); } catch (_) { /* 忽略 */ } v = 0; }
    else { let back = 0; try { back = Number(localStorage.getItem(key)) || 0; } catch (_) { /* 忽略 */ } v = back > 0 ? back : 50; }
    await gSet(pid, v);
    Grp.cmdAt[pid] = Date.now(); S.cmdAt = Date.now();
    if (Grp.info[pid]) Grp.info[pid].vol = v;
    if (pid === LMS.playerId && S.st) S.st["mixer volume"] = v;
    renderGroup();
  });

  /* 「时间 + 进度条 + 剩余时间」整组与频谱共用一格：点一下整组切换；进度条模式下在进度条上按住左右拖动才是跳转；
     频谱模式下按住往上拖，拉出播放条上方的大频谱（这一格随即换回进度条） */
  const bar = $("bar"), box = $("lcd-time"), big = $("vu-big");
  const PULL = 90;                     // 往上拖满 90px 视为完全拉出；松手时超过 40% 就打开
  const ratio = (e) => {
    const r = bar.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  /* 拖动中让大频谱跟手：p 为 0（收起）到 1（完全展开） */
  const follow = (p) => {
    big.classList.add("dragging");
    big.style.opacity = p;
    big.style.transform = `translateY(${(1 - p) * 40}px) scale(${0.96 + 0.04 * p})`;
  };
  const settle = () => { big.classList.remove("dragging"); big.style.opacity = big.style.transform = ""; };
  box.addEventListener("pointerdown", (e) => {
    const x0 = e.clientX, y0 = e.clientY, vu = Rhythm.on && !Rhythm.big;
    const dur = Number(S.st?.duration || 0);
    const canSeek = !vu && e.target.closest("#bar") && dur && Number(S.st?.can_seek);
    let dragging = false, pulling = false, p = 0;
    box.setPointerCapture(e.pointerId);
    const show = (ev) => {
      const t = ratio(ev) * dur;
      $("bar-fill").style.width = ratio(ev) * 100 + "%";
      $("t-cur").textContent = fmtTime(t);
      $("t-left").textContent = "-" + fmtTime(dur - t);
    };
    box.onpointermove = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (vu) {
        if (!pulling && (dy > -8 || Math.abs(dy) < Math.abs(dx))) return;   // 往上为主、超过 8px 才算拉
        pulling = true;
        p = Math.min(1, Math.max(0, -dy / PULL));
        follow(p);
        return;
      }
      if (!canSeek) return;
      if (!dragging && Math.abs(dx) < 6) return;   // 6px 以内算点按，不算拖动
      dragging = S.seeking = true;
      show(ev);
    };
    box.onpointerup = box.onpointercancel = (ev) => {
      box.onpointermove = box.onpointerup = box.onpointercancel = null;
      if (pulling) {
        const open = ev.type === "pointerup" && p > 0.4;
        if (open) Rhythm.setBig(true);
        settle();                        // 去掉跟手样式，靠 CSS 过渡落到打开或收起的位置
        return;
      }
      if (!dragging) { if (ev.type === "pointerup" && !Rhythm.big) Rhythm.setOn(!Rhythm.on); return; }   // 大频谱开着时点按不切换
      const t = ratio(ev) * dur;
      S.st.time = t; S.polledAt = Date.now();
      S.seeking = false;
      const r = S.st._resume;
      if (r) { r.t = Math.round(t * 10) / 10; Resume.set(LMS.playerId, r); return; }   // 停着的设备：只改记住的位置，按播放时从这里放
      act(() => LMS.seek(t));
    };
  });

  /* 大频谱：按住往下滑收回（超过 40px 松手即关闭，这一格保持进度条）；点按不做任何事 */
  big.addEventListener("pointerdown", (e) => {
    if (!Rhythm.big) return;
    const y0 = e.clientY;
    let d = 0;
    big.setPointerCapture(e.pointerId);
    big.onpointermove = (ev) => {
      d = Math.max(0, ev.clientY - y0);
      if (d < 4) return;
      big.classList.add("dragging");
      big.style.opacity = Math.max(0, 1 - d / 140);
      big.style.transform = `translateY(${d}px)`;
    };
    big.onpointerup = big.onpointercancel = (ev) => {
      big.onpointermove = big.onpointerup = big.onpointercancel = null;
      if (ev.type === "pointerup" && d > 40) Rhythm.setBig(false);
      settle();
    };
  });
}

/* 播放条变窄时逐级隐藏中间部分：先隐藏「时间 + 进度条（频谱）」，再隐藏封面。
   播放条宽度随窗口和右侧详情开关变化，所以不用媒体查询，而是量出中间那段（.lcd）能分到的宽度：
   可用宽度 = 播放条内宽 − 左侧播放按钮组 − 右侧工具按钮组 − 两处间距 */
function fitPlayer() {
  const p = $("player"), tr = p.querySelector(".transport"), tl = p.querySelector(".tools"), txt = p.querySelector(".lcd-text");
  const COVER = 44, TINY_GAP = 4, TINY_PADR = 8;   // 最小状态（.tiny）的间距和右内边距，与 style.css 一致
  const NEED_TIME = COVER + 10 + 56 + 28 + 10 + 140;   // 封面 + 间距 + 文字至少 56 + 心形（含间距）+ 间距 + 时间/进度条至少 140，才显示时间组
  const NEED_TITLE = COVER + 10 + 28;             // 封面 + 间距 + 曲名至少一个字和省略号，才显示曲名
  const NEED_FAV = NEED_TITLE + 28;               // 再加文字右边的心形；放不下时先藏心形（.nofav），曲名留着
  /* 量之前先去掉 .tiny/.mini，按正常间距量（否则收紧间距后空间又「够了」→ 去掉 → 又不够 → 来回闪）；另留 8px 回差。
     左侧播放按钮、右侧工具按钮的宽度都不随这些状态变化，只有中间那段在变 */
  const HYS = 8;
  const ttl = $("lcd-title"), mc = document.createElement("canvas").getContext("2d");
  const oneChar = () => {
    const t = (ttl.textContent || "").trim(); if (!t) return 0;
    const cs = getComputedStyle(ttl); mc.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    return Math.ceil(mc.measureText(Array.from(t)[0]).width + mc.measureText("\u2026").width);
  };
  /* 播放条最小状态 = 播放按钮 + 封面 + 工具按钮（.tiny）。若打开详情后连这个最小状态都放不下，
     就收起详情并隐藏详情按钮（.noq）；窗口放宽到能放下时再显示。按「详情打开时」的播放条宽度算，
     用未隐藏时的详情按钮宽度，判断不受 .noq / 详情开关本身影响；同样留 8px 回差 */
  const qb = $("btn-queue"), qp = $("queue");
  let qbW = qb.offsetWidth || 36;
  const fitQueue = (cs, trW, tlW) => {
    const had = p.classList.contains("noq");
    if (!had && qb.offsetWidth) qbW = qb.offsetWidth;
    const qw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--queue-w")) || 260;
    const open = !qp.hidden && !qp.classList.contains("closing");
    const openW = p.clientWidth - (open ? 0 : qw);                       // 详情打开时播放条的内框宽
    const need = parseFloat(cs.paddingLeft) + TINY_PADR
      + trW + TINY_GAP + COVER + TINY_GAP + tlW + (had ? qbW : 0) + 1;   // +1 抵消小数取整
    const noq = openW < need + (had ? HYS : 0);
    p.classList.toggle("noq", noq);
    if (noq && open && S.closeQueue) S.closeQueue();
  };
  const fit = () => {
    const was = { narrow: p.classList.contains("narrow"), nofav: p.classList.contains("nofav"), tiny: p.classList.contains("tiny"), mini: p.classList.contains("mini") };
    p.classList.remove("tiny", "mini");
    const cs = getComputedStyle(p);
    const inner = p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const gap = parseFloat(cs.columnGap || cs.gap) || 12;
    const trW = tr.offsetWidth, tlW = tl.offsetWidth;
    const room = inner - trW - tlW - gap * 2;                            // 中间那段（.lcd）能分到的宽度
    const roomTiny = room + (gap - TINY_GAP) * 2 + (parseFloat(cs.paddingRight) - TINY_PADR);   // 收紧间距和右内边距后能分到的宽度
    p.classList.toggle("narrow", room < NEED_TIME + (was.narrow ? HYS : 0));
    p.classList.toggle("nofav", room < NEED_FAV + (was.nofav ? HYS : 0));
    p.classList.toggle("tiny", room < NEED_TITLE + (was.tiny ? HYS : 0));
    p.classList.toggle("mini", roomTiny < COVER + (was.mini ? HYS : 0));
    fitQueue(cs, trW, tlW);
    /* 曲名被挤到最后一个字也显示不出（标题宽度 < 首字 + 省略号，或曲名已隐藏）时，大频谱也关掉 */
    if (Rhythm.big && (p.classList.contains("tiny") || ttl.clientWidth < oneChar())) Rhythm.setBig(false);
  };
  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(p);
  else window.addEventListener("resize", fit);
}

/* 鼠标悬停高亮：鼠标在列表里移动时，指到的那一行出现一块圆角浅底，并随鼠标在行间平滑滑动（仿 macOS）。
   每个滚动区域放一块 .hover-glow（绝对定位，盖在行上、半透明、不挡点击），按行的位置移动；
   列表重绘把它冲掉时，下次移动再放回去。只响应鼠标 / 触控板（pointerType = mouse），手指触摸不显示。 */
function bindHoverGlow() {
  const AREAS = [
    ["cur-list", "tbody tr[data-idx]"],                                   // 当前播放
    ["content", ".tracks tbody tr, .list li, .grid .card"],               // 选曲窗口右栏：曲目表、各种列表、专辑网格
    ["pick-list", "li"],                                                  // 选曲窗口左栏
    ["sidebar", ".nav-item"],                                             // 左侧分类
    ["device-list", "li:not(.offline)"],                                  // AirPlay 设备弹窗
  ];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  AREAS.forEach(([id, sel]) => {
    const box = $(id); if (!box) return;
    const glow = document.createElement("div");
    glow.className = "hover-glow"; glow.setAttribute("aria-hidden", "true");
    let row = null, mx = 0, my = 0, shown = false, tm = 0;
    const hide = () => { clearTimeout(tm); tm = 0; row = null; shown = false; glow.classList.remove("on"); };
    /* 经过行与行之间的空隙（分组标题、间距）时稍等一下再隐藏，鼠标很快进入下一行就直接滑过去，不闪 */
    const hideSoon = () => { if (!tm && shown) tm = setTimeout(hide, 140); else if (!shown) hide(); };
    const place = (el, instant) => {
      clearTimeout(tm); tm = 0;
      if (glow.parentNode !== box) { box.appendChild(glow); shown = false; }
      const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
      const x = r.left - b.left + box.scrollLeft, y = r.top - b.top + box.scrollTop;
      const jump = !shown || instant || still.matches;
      if (jump) glow.classList.add("jump");                                      // 第一次出现：直接在原地淡入，不从别处滑过来
      glow.style.width = r.width + "px"; glow.style.height = r.height + "px";
      glow.style.transform = `translate(${x}px, ${y}px)`;
      if (jump) { void glow.offsetWidth; glow.classList.remove("jump"); }
      glow.classList.add("on"); shown = true; row = el;
    };
    const update = () => {
      const t = document.elementFromPoint(mx, my);
      const el = t && box.contains(t) ? t.closest(sel) : null;
      if (S.dragging || (el && el.closest(".swiping"))) return hide();
      if (!el) return hideSoon();
      if (el !== row || glow.parentNode !== box) place(el);
    };
    box.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX; my = e.clientY; update();
    });
    box.addEventListener("pointerleave", hide);
    box.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") hide(); });
    box.addEventListener("scroll", () => { if (shown) { row = null; update(); } }, { passive: true });   // 滚轮滚动时，换成鼠标下面的新一行
    /* 列表变宽 / 变窄（选曲窗口缩回或打开、改窗口大小、拖分隔条）时，鼠标不动也要重新量：
       立刻贴合鼠标下那一行的新位置和宽度（不做滑动动画），鼠标下已没有行就隐藏 */
    new ResizeObserver(() => {
      if (!shown || glow.parentNode !== box) return;
      const t = document.elementFromPoint(mx, my);
      const el = t && box.contains(t) ? t.closest(sel) : null;
      if (el && !S.dragging) place(el, true); else hide();
    }).observe(box);
  });
}

/* 「支持合并输出」开关（存在本机浏览器里）：打开后 AirPlay 弹窗变成方框多选，勾上的设备加入当前设备的同步组 */
const SyncOut = {
  get on() { try { return localStorage.getItem("daphile.syncOut") === "1"; } catch (_) { return false; } },
  set on(v) { try { v ? localStorage.setItem("daphile.syncOut", "1") : localStorage.removeItem("daphile.syncOut"); } catch (_) { /* 忽略 */ } },
};

/* ---------- 侧栏左下的齿轮：设置菜单（重新扫描曲库 · 支持合并输出 · 关机） ----------
   菜单放在 body 下、position:fixed，按齿轮的位置往上弹；与 AirPlay 弹窗、音量面板互斥。 */
const closeSet = () => { $("set-pop").hidden = true; $("btn-set").classList.remove("on"); $("btn-set").setAttribute("aria-expanded", "false"); fixOpts(false); };
/* 「重新扫描曲库」右边三个点：展开 / 收起附属选项「修复曲库」。
   收起（含关菜单）时取消勾选，免得看不见的勾让下次扫描变成清库；修复进行中不动它（勾选项本来就灰着） */
function fixOpts(on) {
  if (!on && Scan.on && Scan.fix) return;
  $("set-fix-row").hidden = !on;
  $("set-more").setAttribute("aria-expanded", String(!!on));
  if (!on) $("set-fix").checked = false;
}
/* 弹出菜单展开动画（12-03 第 6 步①，规范见 dt-work/notes/mobile-animation.md「Pop-up menu」）：
   面板从触发按钮所在的角缩放展开，菜单项在面板基本展开后依次淡入、间隔 25ms。
   只用 opacity 和独立的 scale 属性（不碰 transform，窄屏设备下拉靠 transform 居中）；收起照旧立即消失。
   动画跑完摘掉 .pop-in，免得列表刷新（如设备列表）时再动一遍 */
function popIn(pop, btn) {
  if (!pop || !btn || pop.hidden) return;
  const p = pop.getBoundingClientRect(), b = btn.getBoundingClientRect();
  const ox = Math.max(0, Math.min(p.width, b.left + b.width / 2 - p.left));
  // 纵向用百分比：设备列表打开后才异步填满、面板会长高，原点要跟着贴在靠按钮那条边上
  const oy = b.top + b.height / 2 < p.top + p.height / 2 ? "0%" : "100%";
  pop.style.setProperty("--pop-o", `${Math.round(ox)}px ${oy}`);
  // 设备列表的行是异步重画的，序号由 CSS nth-child 给；这里只排直接子项（列表算一个，排在第 0 位）
  const items = [...pop.children].filter((el) => el.offsetParent !== null);
  items.forEach((el, i) => el.style.setProperty("--pop-i", i));
  pop.classList.remove("pop-in"); void pop.offsetWidth; pop.classList.add("pop-in");
  clearTimeout(pop._popT);
  pop._popT = setTimeout(() => pop.classList.remove("pop-in"), 700 + items.length * 25);
}
/* 列表重排动画（12-03 第 6 步②，FLIP）：先记下各行原来的屏幕位置（flipSnap），改完 DOM 后（flipPlay）
   让每行从旧位置用 translate 补间回新位置。表格行把 translate 加在各单元格上（tr 上的变形旧 Safari 不认）。
   只动屏幕里看得见的行；减弱动态效果时不动。窄屏 400ms、宽屏约 2/3（270ms） */
const flipMs = () => matchMedia("(max-width: 500px)").matches ? 400 : 270;
const flipOff = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const flipBox = (el) => (el.tagName === "TR" && [...el.children].find((c) => c.getClientRects().length)) || el;   // 表格行量第一个看得见的格子（位移在格子上；窄屏序号列是隐藏的）
const flipSnap = (els) => els.map((el) => [el, flipBox(el).getBoundingClientRect().top]);   // 看得见的位置（含进行中的位移）
let flipSeq = 0;
function flipPlay(pairs) {
  if (flipOff() || !pairs.length) return;
  const H = innerHeight, mv = [];
  const cellsOf = (el) => (el.tagName === "TR" ? [...el.children] : [el]);
  for (const [el] of pairs) if (el.isConnected) for (const c of cellsOf(el)) { c.style.transition = "none"; c.style.translate = ""; }   // 上一段没走完的先清掉，再量新位置
  for (const [el, top] of pairs) {
    if (!el.isConnected) continue;
    const r = flipBox(el).getBoundingClientRect(), dy = top - r.top;
    if (Math.abs(dy) < 1 || !r.height) continue;
    if ((top > H && r.top > H) || (top + r.height < 0 && r.bottom < 0)) continue;   // 前后都在屏幕外
    mv.push([cellsOf(el), dy]);
  }
  if (!mv.length) return;
  const id = ++flipSeq, ms = flipMs();
  for (const [cs, dy] of mv) for (const c of cs) { c._flip = id; c.style.transition = "none"; c.style.translate = `0 ${dy}px`; }
  void document.body.offsetWidth;
  for (const [cs] of mv) for (const c of cs) { c.style.transition = `translate ${ms}ms cubic-bezier(.32, .72, 0, 1)`; c.style.translate = ""; }
  setTimeout(() => { for (const [cs] of mv) for (const c of cs) if (c._flip === id) { c.style.transition = ""; delete c._flip; } }, ms + 60);
}
function placeSet() {
  const r = $("btn-set").getBoundingClientRect(), pop = $("set-pop");
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + "px";
  // 手机窄屏（12-03 第 5 步）：齿轮在左上角，菜单往下弹；宽屏齿轮在侧栏底部，照旧往上弹
  const down = r.top < innerHeight / 2;
  pop.classList.toggle("drop", down);
  if (down) { pop.style.bottom = "auto"; pop.style.top = (r.bottom + 6) + "px"; }
  else { pop.style.top = "auto"; pop.style.bottom = Math.max(8, innerHeight - r.top + 6) + "px"; }
}

/* 重新扫描曲库：发 rescan（增量扫描，不清空曲库），每 2 秒查一次 rescanprogress 画进度圆。
   LMS 分几步扫描（查找文件、读取标签、整理数据库……），步骤数事先不知道，所以进度圆显示「当前这一步」的百分比；
   这一步总数未知（-1）时进度圆转圈。扫描完 toast 一句，并刷新开着的播放列表一览。 */
const Scan = { t: 0, on: false, seen: false, since: 0, fix: false };
/* 修复曲库（wipecache）：清空曲库后全部重读。期间整个资料库停用（Views.setLocked），扫完自动恢复、取消勾选。
   别处发起的扫描（LMS 设置页、定时插件）分不出是不是清库：记下平时的曲目数，扫描中曲目数掉到一半以下就当作清库 */
const LIB_N = "daphile.libCount";
const libCountSaved = () => { try { return Number(localStorage.getItem(LIB_N)) || 0; } catch (_) { return 0; } };
async function libCountSave() {
  try { const n = await LMS.trackCount(); if (n > 0) localStorage.setItem(LIB_N, String(n)); } catch (_) { /* 记不住就算了 */ }
}
async function looksWiped() {
  const old = libCountSaved();
  if (!old) return false;
  try { return (await LMS.trackCount()) < old / 2; } catch (_) { return false; }
}
function fixMode(on) {
  Scan.fix = !!on;
  if (typeof Views !== "undefined") Views.setLocked(on);
  if (on) S.queueKey = "";   // 队列马上重画：已对回曲库的临时条目换回原样（旧 id 清库后作废）
}
const SCAN_STEP = [   // 步骤名取自 LMS strings.txt 的 *_PROGRESS
  [/^discovering/i, "查找文件"], [/_deleted$/i, "移除已删除的"], [/_new$|_media$/i, "读取新文件"], [/_changed$/i, "读取改动的文件"],
  [/^playlist/i, "播放列表"], [/^mergeva/i, "合并群星专辑"], [/artwork/i, "封面"], [/^cleanup/i, "清理数据库"],
  [/^dboptimize/i, "整理数据库"], [/^releasetypes/i, "专辑类型"], [/^virtuallibraries/i, "资料库视图"],
];
const scanStepName = (s) => (SCAN_STEP.find(([re]) => re.test(s)) || [0, "处理中"])[1];
function scanShow(r) {
  const item = $("set-scan"), ring = item.querySelector(".scan-ring"), sub = $("scan-sub");
  const on = !!r;
  item.classList.toggle("scanning", on);
  $("btn-set").classList.toggle("scanning", on);
  $("scan-title").textContent = on ? (Scan.fix ? "正在修复曲库…" : "正在扫描曲库…") : "重新扫描曲库";
  // 扫描期间「修复曲库」勾选项灰掉不能改；扫完取消勾选（不记住，每次要用再勾）
  const fix = $("set-fix");
  fix.disabled = on; $("set-fix-row").classList.toggle("off", on);
  if (!on) fixOpts(false);   // 扫完收起「修复曲库」并取消勾选
  sub.hidden = !on;
  if (!on) return;
  const steps = String(r.steps || "").split(",").filter(Boolean);
  const cur = steps.find((s) => Number(r[s]) < 100) || steps[steps.length - 1];
  const pct = cur === undefined ? -1 : Number(r[cur]);
  const known = pct >= 0;
  ring.classList.toggle("spin", !known);
  $("scan-fg").style.setProperty("--sp", known ? Math.min(100, pct) : 0);
  sub.textContent = cur === undefined ? "正在准备…"
    : `第 ${steps.indexOf(cur) + 1} 步 · ${scanStepName(cur)}${known ? " · " + Math.min(100, pct) + "%" : ""}`;
}
async function scanTick() {
  clearTimeout(Scan.t);
  let r = null;
  try { r = await LMS.rescanProgress(); } catch (_) { /* 连不上：下次再查 */ }
  if (r && Number(r.rescan) === 1) {
    // 不是本页发起的扫描（打开页面时已在扫、或别处刚发起）：看曲目数判断是不是清库重扫
    if (!Scan.on && !Scan.fix && await looksWiped()) fixMode(true);
    Scan.on = Scan.seen = true;
    scanShow(r);
  } else if (r && Scan.on) {
    // 刚发出 rescan 时扫描程序还没起来，会先报 rescan:0；10 秒内没见到过「扫描中」就继续等
    if (!Scan.seen && Date.now() - Scan.since < 10000) { Scan.t = setTimeout(scanTick, 1000); return; }
    const fixed = Scan.fix;
    Scan.on = false;
    if (fixed) fixMode(false);
    scanShow(null);
    toast(r.lastscanfailed ? (fixed ? "曲库修复失败：" : "曲库扫描失败：") + r.lastscanfailed : fixed ? "曲库修复完成" : "曲库扫描完成");
    if (fixed) S.queueKey = "";   // 临时条目重新对回曲库（新 id）
    if (typeof Views !== "undefined") Views.refreshPlaylists();
    libCountSave();
    return;
  }
  if (r && !Scan.on) libCountSave();   // 打开页面时没在扫描：记下平时的曲目数
  if (Scan.on) Scan.t = setTimeout(scanTick, document.hidden ? 10000 : 2000);
}
async function startScan() {
  if (Scan.on) return toast(Scan.fix ? "正在修复曲库，请稍候" : "正在扫描曲库，请稍候");
  const fix = $("set-fix").checked;
  const yes = await ask(fix ? {
    title: "修复曲库？", icon: "restart", ok: "修复", danger: true,
    msg: "先清空曲库，再把所有文件重新读一遍，比普通扫描慢得多。\n"
      + "修复期间资料库不能使用，只能控制正在播放的音乐；当前播放列表会保留，封面和心形要等修复完才恢复。\n"
      + "存好的播放列表和「我的喜爱」不受影响。",
  } : {
    title: "重新扫描曲库？", icon: "restart", ok: "扫描",
    msg: "只查找新增、改动和删除的文件，不会清空曲库。\n扫描期间可以照常播放；曲库很大时需要几分钟。",
  });
  if (!yes) { $("set-fix").checked = false; return; }   // 取消：勾选也一并取消，免得下次误点成修复
  if (Scan.on) return;
  Scan.on = true; Scan.seen = false; Scan.since = Date.now();
  if (fix) { await libCountSave(); fixMode(true); }
  scanShow({});          // 先出进度圆（转圈），等 LMS 报出步骤
  try { await (fix ? LMS.wipecache() : LMS.rescan()); }
  catch (err) { Scan.on = false; if (fix) fixMode(false); scanShow(null); return toast((fix ? "修复" : "扫描") + "没能开始：" + err.message); }
  Scan.t = setTimeout(scanTick, 1500);
}

/* 关机：确认后向 Daphile 系统网页（80 端口）发关机请求，整页盖上「正在关机」。
   之后每 5 秒查一次 LMS：先连不上（已关）、后来又连上（按电源键开机了）就刷新页面。
   90 秒内 LMS 一直连得上，说明关机没生效（比如这台不是 Daphile 系统），撤掉遮罩并提示。 */
const Halt = { since: 0, t: 0, down: false, wait: 90000 };
async function haltTick() {
  clearTimeout(Halt.t);
  let up = false;
  try { await LMS.serverStatus(); up = true; } catch (_) { /* 连不上 = 已关机或正在关 */ }
  if (!up) {   // 连不上了：改成「已关机」，一直等到再开机
    if (!Halt.down) {
      Halt.down = true;
      $("halt-title").textContent = "Daphile 已关机";
      $("halt-msg").textContent = "按主机电源键即可再开机；开机后此页会自动恢复。";
    }
  }
  else if (Halt.down) return location.reload();   // 关过机、又连上了：重新载入
  else if (Date.now() - Halt.since > Halt.wait) {
    Halt.since = 0; $("halt").hidden = true;
    return toast("Daphile 没有关机，请到 Daphile 系统页面操作");
  }
  Halt.t = setTimeout(haltTick, 5000);
}
async function shutdownDaphile() {
  closeSet();
  const playing = S.st && S.st.mode === "play";
  if (!await ask({
    title: "关闭 Daphile？", icon: "power", ok: "关机", danger: true,
    msg: [playing && "正在播放的音乐会停止。", "关机后只能按主机上的电源键再开机。"].filter(Boolean).join("\n"),
  })) return;
  Halt.since = Date.now(); Halt.down = false;
  try { await LMS.shutdown(); }
  catch (err) {
    // 关机过程中连接常被直接断开，属正常；只有「不知道主机地址」这种还没发出去的才算失败
    if (/主机的地址/.test(err.message)) { Halt.since = 0; return toast("关机失败：" + err.message); }
  }
  $("halt-title").textContent = "Daphile 正在关机"; $("halt-msg").textContent = "请稍候…";
  $("halt").hidden = false;
  Halt.t = setTimeout(haltTick, 5000);
}

function bindSettings() {
  const pop = $("set-pop"), btn = $("btn-set");
  btn.onclick = () => {
    if (!pop.hidden) return closeSet();
    if (S.closeMore) S.closeMore();
    pop.hidden = false;
    btn.classList.add("on"); btn.setAttribute("aria-expanded", "true");
    placeSet();
    popIn(pop, btn);
  };
  $("set-scan").onclick = startScan;
  $("set-more").onclick = () => fixOpts($("set-fix-row").hidden);
  $("set-off").onclick = shutdownDaphile;
  const chk = $("set-sync");
  chk.checked = SyncOut.on;
  chk.onchange = async () => {
    if (chk.checked) { SyncOut.on = true; toast("已打开合并输出：在 AirPlay 里勾选要一起播放的设备"); return window.refreshDevices(); }
    // 关掉时还有设备在组里：问一下是否让它们退出（退出的设备停止，正在控制的设备照常播放）
    let buddies = [];
    try { buddies = await LMS.syncedWith(); } catch (_) { /* 查不到就当没有 */ }
    if (buddies.length && !await ask({
      title: "关闭合并输出？", ok: "关闭", icon: "speakers",
      msg: `还有 ${buddies.length} 台设备在一起播放，关闭后它们会停止，只留正在控制的设备继续播放。`,
    })) { chk.checked = true; return; }
    SyncOut.on = false;
    if (buddies.length) await act(() => Promise.all(buddies.map((b) => LMS.unsync(b))), "退出合并输出失败");
    window.refreshDevices();
  };
  // 点菜单外关闭；确认弹窗是从菜单里打开的，点它不算「外面」（扫描开始后菜单留着，看得到进度圆）
  document.addEventListener("click", (e) => {
    if (!pop.hidden && !e.target.closest("#set-pop, #btn-set, #ask-dlg")) closeSet();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("ask-dlg").hidden) closeSet(); });
  addEventListener("resize", () => { if (!pop.hidden) placeSet(); });
  $("sidebar").addEventListener("scroll", () => { if (!pop.hidden) placeSet(); }, { passive: true });
  // 打开页面时 LMS 已经在扫描（别处发起的、或上次没扫完）：也显示进度
  scanTick();
}

/* ---------- 手机窄屏播放页（12-03 第 3 步） ----------
   点播放条的封面或曲名：播放页从底部升到顶，迷你封面放大成大封面，底层页面缩到 0.94、变暗 30%；
   按住把手或大封面往下拖 1:1 跟手，松手按距离 / 速度决定收起还是弹回；点把手收起。动画中途可以打断，从当前位置续走。
   播放页上的按键都转去点播放条原来的按键，进度、喜爱沿用原有逻辑，不另发命令。 */
const PS = { p: 0, open: false, raf: 0, from: null, to: null };
const psNarrow = matchMedia("(max-width: 500px)");
const psStill = matchMedia("(prefers-reduced-motion: reduce)");
/* cubic-bezier(.32,.72,0,1)：和 Tab 胶囊同一条曲线，用二分法由 x 求 y */
function psEase(x) {
  const bz = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 18; i++) { t = (lo + hi) / 2; if (bz(.32, 0, t) < x) lo = t; else hi = t; }
  return bz(.72, 1, t);
}
function psSync() {
  if ($("ps-sheet").hidden) return;
  const cur = S.cur;
  $("ps-title").textContent = $("lcd-title").textContent || "未在播放";
  $("ps-sub").textContent = cur ? [cur.artist, cur.album].filter(Boolean).join(" — ") : "";
  const art = $("ps-art"), img = $("ps-cover");
  const cid = cur && coverOf(cur);
  const src = cur ? (cid ? LMS.cover(cid, 600) : cdArt(cur)) : "";
  if (img.dataset.src !== src) { img.dataset.src = src; if (src) img.src = src; }
  img.hidden = !src;
  art.classList.toggle("cd-mark", !!cur && isCd(cur) && !src);
  const fm = cur && !src ? fmtOfTrack(cur) : "";
  art.classList.toggle("fmt-mark", !!fm);
  art.dataset.fmt = fm || "";
  const lf = $("lcd-fav"), pf = $("ps-fav");
  pf.hidden = lf.hidden; pf.disabled = lf.disabled;
  pf.classList.toggle("on", lf.classList.contains("on"));
  pf.setAttribute("aria-label", lf.getAttribute("aria-label") || "加入喜爱");
  for (const b of $("ps-ctl").querySelectorAll("[data-src]")) {
    const o = $(b.dataset.src);
    for (const c of ["on", "badge-one", "playing"]) b.classList.toggle(c, o.classList.contains(c));
    b.disabled = o.disabled;
    b.setAttribute("aria-label", o.getAttribute("aria-label") || "");
  }
  psTime();
}
function psTime() {
  if ($("ps-sheet").hidden || $("ps-bar").classList.contains("drag")) return;
  $("ps-cur").textContent = $("t-cur").textContent;
  $("ps-left").textContent = $("t-left").textContent;
  $("ps-fill").style.width = $("bar-fill").style.width || "0";
}
/* 按进度 p（0 收起 ~ 1 展开）摆放：播放页位移、底层缩放变暗、封面从迷你封面位置放大、文字和按键后半程淡入 */
function psApply(p) {
  PS.p = p;
  const sh = $("ps-sheet"), app = $("app"), H = innerHeight;
  const y = (1 - p) * H;
  sh.style.transform = `translateY(${y}px)`;
  $("ps-dim").style.opacity = 0.3 * p;
  app.style.transform = `scale(${1 - 0.06 * p})`;
  app.style.borderRadius = 12 * p + "px";
  const f = Math.max(0, Math.min(1, (p - 0.5) / 0.4));
  for (const e of sh.querySelectorAll(".ps-fade")) e.style.opacity = f;
  const art = $("ps-art"), m = PS.mini, fin = PS.fin;
  if (m && fin) {
    /* 目标位置 = 迷你封面与大封面最终位置之间按 p 插值；减去播放页自身的位移得到封面要补的平移 */
    const L = m.left + (fin.left - m.left) * p, T = m.top + (fin.top - m.top) * p;
    const s = (m.width + (fin.width - m.width) * p) / fin.width;
    art.style.transform = `translate(${L - fin.left}px, ${T - (fin.top + y)}px) scale(${s})`;
    art.style.borderRadius = 6 / s + (12 - 6) * p + "px";
  }
}
function psMeasure() {
  const sh = $("ps-sheet"), art = $("ps-art");
  const keep = [sh.style.transform, art.style.transform];
  sh.style.transform = art.style.transform = "none";
  PS.fin = art.getBoundingClientRect();
  sh.style.transform = keep[0]; art.style.transform = keep[1];
  const mc = document.querySelector(".player .lcd-cover").getBoundingClientRect();
  PS.mini = mc.width ? mc : null;
}
function psStop() { cancelAnimationFrame(PS.raf); PS.raf = 0; }
function psDone() {
  psStop();
  const sh = $("ps-sheet"), app = $("app");
  if (PS.open) { psApply(1); return; }
  sh.hidden = $("ps-dim").hidden = true;
  if (typeof Rhythm !== "undefined" && Rhythm.setSheet) Rhythm.setSheet(false);
  sh.style.transform = sh.style.opacity = app.style.transform = app.style.borderRadius = "";
  app.classList.remove("ps-under");
  document.querySelector(".player .lcd-cover").style.visibility = $("lcd-fav").style.visibility = "";
}
/* 从当前 p 走到目标：全程 500ms，按剩余距离缩短（至少 200ms），中途再调用即从当前位置续走 */
function psAnimate(to) {
  psStop();
  if (psStill.matches) {   // 减弱动态效果：直接到位，只做 150ms 淡入淡出
    const sh = $("ps-sheet");
    psApply(1); PS.p = to;
    const a = sh.animate([{ opacity: to ? 0 : 1 }, { opacity: to ? 1 : 0 }], { duration: 150, easing: "ease", fill: "forwards" });
    a.onfinish = () => { a.cancel(); psDone(); };
    return;
  }
  const p0 = PS.p, d = Math.max(200, 500 * Math.abs(to - p0)), t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / d);
    psApply(p0 + (to - p0) * psEase(k));
    if (k < 1) PS.raf = requestAnimationFrame(step); else psDone();
  };
  PS.raf = requestAnimationFrame(step);
}
function psOpen() {
  if (!psNarrow.matches || PS.open) return;
  PS.open = true;
  for (const f of [S.closeMore, S.closeDevices, S.closeVol]) if (f) f();
  if (typeof closeSet === "function") closeSet();
  const sh = $("ps-sheet");
  const fresh = sh.hidden;
  sh.hidden = $("ps-dim").hidden = false;
  $("app").classList.add("ps-under");
  psSync();
  if (typeof Rhythm !== "undefined" && Rhythm.setSheet) Rhythm.setSheet(true);   // 播放页频谱开始取数
  if (fresh) { psMeasure(); psApply(0); }
  document.querySelector(".player .lcd-cover").style.visibility = $("lcd-fav").style.visibility = "hidden";   // 封面上的心形跟封面一起藏（12-03 晚）
  psAnimate(1);
}
function psClose() {
  if ($("ps-sheet").hidden) return;
  PS.open = false;
  psAnimate(0);
}
S.psOpen = psOpen; S.psClose = psClose;
function bindSheet() {
  /* 心形（HTML 里已在最左，12-06 用户要求替掉随机）+ 4 个控制键：从播放条原按键复制图形，点击时转去点原按键 */
  const ctl = $("ps-ctl");
  for (const n of ["prev", "play", "next", "repeat"]) {
    const o = $("btn-" + n), b = document.createElement("button");
    b.className = "icon-btn ps-" + n; b.dataset.src = o.id; b.innerHTML = o.innerHTML;
    b.onclick = () => { o.click(); setTimeout(psSync, 0); };
    ctl.append(b);
  }
  $("ps-fav").onclick = () => $("lcd-fav").click();
  /* 点开播放页（12-03 晚用户要求加大范围）：播放条上「随机」键左边整块都算（封面、文字、空白、内边距），心形等按键除外 */
  $("player").addEventListener("click", (e) => {
    const t = e.target;
    // 设备下拉、音量面板、大频谱也挂在 #player 里（fixed 浮层），点它们不算；按键（心形等）也不算
    if (!psNarrow.matches || t.closest("button, input, label, .devices, .vol-pop, .vu-big")) return;
    if (t.closest(".player .lcd")) { psOpen(); return; }     // 封面、文字
    const r = $("player").getBoundingClientRect(), sx = $("btn-shuffle").getBoundingClientRect().left;
    if (e.clientX >= r.left && e.clientX < sx && e.clientY >= r.top && e.clientY <= r.bottom) psOpen();   // 空白、内边距：必须落在播放条框内
  });
  $("ps-dim").addEventListener("click", psClose);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && PS.open) psClose(); });
  psNarrow.addEventListener("change", () => { if (!psNarrow.matches && !$("ps-sheet").hidden) { PS.open = false; psDone(); } });
  addEventListener("resize", () => { if (!$("ps-sheet").hidden && !PS.raf) { psMeasure(); psApply(PS.p); } });

  /* 往下拖收起：播放页任何位置按住往下拖都行（12-03 晚用户要求，原来只有把手和封面），1:1 跟手；
     松手时拖过 25% 屏高或速度够快（>0.5px/ms）就收起，否则弹回。
     进度条是左右拖动跳转，不参与；按键上按下后没拖动照常是点按，拖动了就吞掉这次点按 */
  const drag = (e) => {
    if (!PS.open && !PS.raf) return;
    if (e.button > 0) return;
    const el = e.currentTarget;
    if (el.id === "ps-sheet" && e.target.closest("#ps-grab, #ps-bar")) return;   // 把手有自己的处理；进度条留给跳转
    const x0 = e.clientX, y0 = e.clientY, p0 = PS.p, H = innerHeight, pid = e.pointerId;
    let moved = false, last = [{ y: y0, t: e.timeStamp }];
    if (el.id === "ps-grab") { try { el.setPointerCapture(pid); } catch (_) { /* 指针已失效时照样跟手 */ } }
    el.onpointermove = (ev) => {
      if (ev.pointerId !== pid) return;
      const dy = ev.clientY - y0;
      if (!moved && (Math.abs(dy) < 6 || Math.abs(dy) < Math.abs(ev.clientX - x0))) return;   // 先判定是竖向拖
      if (!moved) {
        moved = true; psStop();
        try { el.setPointerCapture(pid); } catch (_) { /* 忽略 */ }   // 确定是拖动才捕获，免得按键收不到点按
        PS.dragAt = Date.now();   // 拖动结束后紧跟的那次 click 不当点按（见下面 ps-sheet 的 click 捕获）
      }
      psApply(Math.max(0, Math.min(1, p0 - dy / H)));
      last.push({ y: ev.clientY, t: ev.timeStamp }); if (last.length > 5) last.shift();
    };
    el.onpointerup = el.onpointercancel = (ev) => {
      if (ev.pointerId !== pid) return;
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
      if (moved) PS.dragAt = Date.now();
      if (!moved) { if (el.id === "ps-grab" && ev.type === "pointerup") psClose(); return; }
      const a = last[0], b = last[last.length - 1];
      const v = b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;
      const shut = v > 0.5 || (v > -0.3 && (1 - PS.p) > 0.25);
      PS.open = !shut;
      psAnimate(shut ? 0 : 1);
    };
  };
  $("ps-grab").addEventListener("pointerdown", drag);
  $("ps-sheet").addEventListener("pointerdown", drag);
  $("ps-sheet").addEventListener("click", (c) => { if (PS.dragAt && Date.now() - PS.dragAt < 500) { PS.dragAt = 0; c.stopPropagation(); c.preventDefault(); } }, true);

  /* 进度条：左右拖动跳转，松手才发命令（停着的设备只改记住的位置），与播放条进度条同一规则 */
  const bar = $("ps-bar");
  bar.addEventListener("pointerdown", (e) => {
    const dur = Number(S.st?.duration || 0);
    if (!dur || !Number(S.st?.can_seek)) return;
    const ratio = (ev) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)); };
    const show = (ev) => {
      const t = ratio(ev) * dur;
      $("ps-fill").style.width = ratio(ev) * 100 + "%";
      $("ps-cur").textContent = fmtTime(t); $("ps-left").textContent = "-" + fmtTime(dur - t);
    };
    try { bar.setPointerCapture(e.pointerId); } catch (_) { /* 指针已失效时照样跟手 */ }
    bar.classList.add("drag"); S.seeking = true; show(e);
    bar.onpointermove = show;
    bar.onpointerup = bar.onpointercancel = (ev) => {
      bar.onpointermove = bar.onpointerup = bar.onpointercancel = null;
      bar.classList.remove("drag"); S.seeking = false;
      if (ev.type !== "pointerup") { renderTime(); return; }
      const t = ratio(ev) * dur;
      S.st.time = t; S.polledAt = Date.now();
      const r = S.st._resume;
      if (r) { r.t = Math.round(t * 10) / 10; Resume.set(LMS.playerId, r); renderTime(); return; }
      act(() => LMS.seek(t));
      renderTime();
    };
  });
}

async function start() {
  if (!start.bound) { bindPlayer(); bindUpdate(); bindSettings(); bindHoverGlow(); bindSheet(); start.bound = true; }   // 连接失败重试时不重复绑定事件
  try {
    await LMS.findPlayer();
  } catch (e) {
    toast("连接 Daphile 失败：" + e.message);
    setTimeout(start, 5000);
    return;
  }
  poll();
  checkUpdate();
  setInterval(renderTime, 500);
  Rhythm.attach($("vu"), () => {
    const st = S.st;
    if (!st || !S.cur || S.seeking) return null;
    const playing = st.mode === "play";
    return { pos: Number(st.time || 0) + (playing ? (Date.now() - S.polledAt) / 1000 : 0), playing };
  }, $("vu-big-cv"));
  if (Rhythm.attachSheet) Rhythm.attachSheet($("ps-vu-cv"));
  syncRhythmDelay();
  fitPlayer();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
  if (typeof Views !== "undefined") Views.init();
  // CD播放器入口：LMS 装了 CDplayer 插件才显示（只读查询，查不到就一直不显示）
  LMS.cdHas().then((has) => {
    $("nav-cd").hidden = !has;
    if (S.segCd) S.segCd(has);   // 手机「我的喜爱」三段切换：没装插件只剩两段
    if (!has) return;
    // 没接 CD 机时侧栏图标变灰。上次记着「接着光驱」就先不查（有盘时查一次会让光驱读盘），点开 CD 页时自然会更新
    Views.onDrive((d) => $("nav-cd").classList.toggle("nodrv", d === false));
    let last = null; try { last = localStorage.getItem("daphile.cddrive"); } catch (_) { /* 读不到就查 */ }
    if (last === "0") $("nav-cd").classList.add("nodrv");   // 先按上次的样子显示，查到结果再改
    if (last !== "1") Views.cdProbe();
  }).catch(() => {});
}

start();
