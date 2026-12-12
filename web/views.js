/* 资料库视图：专辑网格/详情、最近添加、艺人、歌曲、文件夹、播放列表、喜爱、搜索 */
const Views = (() => {
  const PAGE = 60;
  const content = () => document.getElementById("content");
  const stack = [];          // 返回栈：{view, arg, title}
  let current = null;
  let pager = null;          // 当前分页加载器
  let filterTimer = null;

  const art = (id, size = 300, fmt = "") => id ? `<img class="art" src="${LMS.cover(id, size)}" alt="" loading="lazy">`
    : `<div class="art${fmt ? " fmt-ph" : ""}">${esc(fmt)}</div>`;   // 没有封面：方块里写文件格式
  const thumb = (id, fmt) => id ? `<img class="thumb" src="${LMS.cover(id, 100)}" alt="" loading="lazy">`
    : `<div class="thumb${fmt ? " fmt-ph" : ""}">${esc(fmt || "")}</div>`;   // 没有封面：方块里写文件格式
  /* 详情标题行：既没有返回箭头、也没有标题时整行隐藏（如搜索页） */
  function syncHead() {
    const back = document.getElementById("btn-back");
    const title = document.getElementById("view-title").textContent.trim();
    const head = document.querySelector(".detail-head");
    head.hidden = back.hidden && !title;
  }
  /* 数量：和名称分开，灰色靠右。分类总数放窗口顶部（setCount），详情里的数量放详情标题行（setTitle 第二个参数） */
  const UNIT = { albums: "张", recent: "张", artists: "位", songs: "首",
    folders: "项", playlists: "个", favorites: "项", cd: "首" };
  const fmtCount = (n, unit) => (n === undefined || n === null || n === "") ? "" : `${n} ${unit || ""}`.trim();
  const setCount = (n, unit) => {
    document.getElementById("pick-count").textContent = fmtCount(n, unit || UNIT[rootView]);
  };
  const setTitle = (t, n, unit) => {
    document.getElementById("view-title").textContent = t;
    document.getElementById("view-count").textContent = t ? fmtCount(n, unit) : "";
    syncHead();
  };
  const empty = (msg) => `<div class="empty">${esc(msg)}</div>`;

  /* ---------- 分栏：艺人用两栏（左列条目、右列详情），其余只用一栏 ---------- */
  const pickList = () => document.getElementById("pick-list");
  const TWO = new Set();   // 两栏的分类；11-25 起艺人也改为单栏（列表 → 点进专辑页 → ‹ 返回），现在没有两栏分类了
  const FIND = new Set(["artists", "albums", "songs"]);   // 有本分类查找框的分类
  const findTerm = () => FIND.has(rootView) ? document.getElementById("filter").value.trim() : "";
  const noHit = (t) => t ? `没有找到“${t}”` : "没有内容";
  const CAT = { albums: "专辑", recent: "最近添加", artists: "艺人", songs: "歌曲",
    folders: "文件夹", playlists: "播放列表", favorites: "我的喜爱", search: "搜索", cd: "CD播放器", libhome: "资料库" };
  let listPager = null;      // 左栏的分页加载器
  let pickedAt = -1;         // 最近一次在左栏点选条目的时刻（performance.now）
  const cols = () => document.querySelector(".picker-cols");
  /* 两栏状态：浏览（左栏宽，默认 3/5）↔ 详情（选中条目后左栏让位，右栏默认 3/5） */
  const setDetail = (on) => { cols().classList.toggle("detail", on); if (!on) cols().classList.remove("deep"); };
  function setCols(view) {
    cols().classList.toggle("one", !TWO.has(view));
    setDetail(false);
    document.getElementById("pick-cat").textContent = CAT[view] || "";
    document.getElementById("pick-count").textContent = "";
    // 从侧栏「搜索」进来时，搜索框加长放到顶部正中；其他分类里输入查找时不跟着跳位置
    document.getElementById("picker").classList.toggle("is-search", rootView === "search");
    // 艺人、专辑、歌曲：右上角有查找框，只在本分类里查（11-25 用户要求）
    const fb = document.getElementById("filter");
    document.getElementById("picker").classList.toggle("has-find", FIND.has(rootView));
    fb.placeholder = FIND.has(rootView) ? "查找" + CAT[rootView] : rootView === "search" && isNarrow() ? "艺人、专辑、歌曲" : "查找";   // 窄屏搜索 Tab 才用新占位字，iPad 宽屏照旧「查找」
    if (listPager) { listPager.stop(); listPager = null; }
    pickList().innerHTML = "";
    pickList().scrollTop = 0;
  }
  /* 左栏点选：高亮当前项，右栏换成它的详情（右栏不保留返回栈） */
  function pickLeft(li, view, arg) {
    pickList().querySelectorAll("li.on").forEach((x) => x.classList.remove("on"));
    li.classList.add("on");
    pickedAt = performance.now();
    setDetail(true);                       // 左栏向左缩，给右栏的详情让出位置
    stack.length = 0;
    current = null;
    go(view, arg);
  }

  /* ---------- 分页：滚动到底部自动加载下一页（root 为滚动容器，默认右栏） ---------- */
  function paged(fetchPage, renderItems, container, countLabel, root = content(), after = null, none = "没有内容") {
    let start = 0, total = Infinity, busy = false, dead = false;
    const sentinel = document.createElement("div");
    sentinel.className = "more-sentinel";
    container.after(sentinel);
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) more(); }, { root, rootMargin: "600px" });
    async function more() {
      if (busy || start >= total) return;
      busy = true;
      try {
        const r = await fetchPage(start, PAGE);
        if (dead) return;   // 这一页回来时已经换到别的页面了：不要把这里的数量写到别的页面的标题栏上
        total = Number(r.count || 0);
        if (countLabel) countLabel(total);
        const html = renderItems(r, start);
        container.insertAdjacentHTML("beforeend", html);
        if (after) after(container);
        markRows(S.cur);   // 新加载的一页也标出正在播放、已加入的曲目
        start += PAGE;
        if (!total) container.outerHTML = empty(none);
      } catch (e) { toast("加载失败：" + e.message); }
      busy = false;
    }
    io.observe(sentinel);
    const first = more();
    // fill(n)：一直往下加载到至少 n 条（返回列表时恢复滚动位置用）
    const fill = async (n) => { await first; while (!dead && start < total && container.isConnected && container.children.length < n) { const s0 = start; await more(); if (start === s0) break; } };
    return { stop: () => { dead = true; io.disconnect(); }, fill };
  }

  function reset(html) {
    if (pager) { pager.stop(); pager = null; }
    content().innerHTML = html;
    content().scrollTop = 0;
  }

  /* ---------- 专辑网格（专辑 / 最近添加 / 艺人下的专辑） ---------- */
  /* title 为空：分类首页（专辑、最近添加），数量放窗口顶部；否则是艺人下的专辑，数量放详情标题行 */
  function albumGrid(title, extra) {
    reset(`<div class="grid" id="grid"></div>`);
    setTitle(title);
    const grid = document.getElementById("grid");
    const fmts = cardFmts();
    const pg = paged((s, n) => LMS.albums(s, n, extra), (r) => (r.albums_loop || []).map((a) => `
      <button class="card" data-album="${a.id}">
        ${a.artwork_track_id ? art(a.artwork_track_id) : `<div class="art fmt-ph" data-fmtalbum="${a.id}"></div>`}
        <div class="t1">${esc(a.album)}</div><div class="t2">${esc(a.artist || "")}</div>
      </button>`).join(""), grid,
      (n) => (title ? setTitle(title, n, "张") : setCount(n)), content(), (box) => fmts.watch(box), title ? "没有内容" : noHit(findTerm()));
    pager = { stop: () => { pg.stop(); fmts.stop(); }, fill: pg.fill };   // fill：资料库回到原位时先加载够再滚
    grid.onclick = (e) => { const c = e.target.closest("[data-album]"); if (c) open("album", c.dataset.album); };
  }

  /* 没有封面的专辑卡片：滚动到眼前时取第一首的格式写进方块（最多 4 个并发；结果记住，下次不再问） */
  const fmtCache = new Map();   // album_id -> "FLAC"
  function cardFmts() {
    const queue = [];
    let running = 0, stopped = false;
    const paint = (el, f) => { el.textContent = f; };
    const pump = () => {
      while (!stopped && running < 4 && queue.length) {
        const el = queue.shift(), id = el.dataset.fmtalbum;
        running++;
        LMS.albumFmt(id).then((f) => { fmtCache.set(id, f); if (!stopped) paint(el, f); })
          .catch(() => {}).finally(() => { running--; pump(); });
      }
    };
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        const id = e.target.dataset.fmtalbum;
        if (fmtCache.has(id)) paint(e.target, fmtCache.get(id)); else queue.push(e.target);
      });
      pump();
    }, { root: content(), rootMargin: "300px" });
    return {
      watch: (box) => box.querySelectorAll("[data-fmtalbum]:not([data-w])").forEach((el) => { el.dataset.w = "1"; io.observe(el); }),
      stop: () => { stopped = true; io.disconnect(); },
    };
  }

  /* ---------- 专辑详情 ---------- */
  async function albumDetail(albumId) {
    reset(empty("加载中…"));
    const [info, tr] = await Promise.all([LMS.albums(0, 1, ["album_id:" + albumId]), LMS.albumTracks(albumId)]);
    const a = (info.albums_loop || [])[0] || {};
    const tracks = tr.titles_loop || [];
    const coverId = a.artwork_track_id || (tracks[0] && (tracks[0].coverid || tracks[0].artwork_track_id));
    const totalSec = tracks.reduce((s, t) => s + Number(t.duration || 0), 0);
    setTitle(a.album || "专辑");
    content().innerHTML = `
      <div class="album-head">
        ${art(coverId, 300, fmtShort((tracks[0] || {}).type))}
        <div style="min-width:0">
          <h2>${esc(a.album || "未知专辑")}</h2>
          <div class="artist">${esc(a.artist || "未知艺人")}</div>
          <div class="meta">${[a.year && a.year !== 0 ? a.year : "", tracks.length + " 首", fmtTime(totalSec)].filter(Boolean).join(" · ")}</div>
          ${fmtChips(tracks[0])}
          ${tracks.length ? playAddBtns() : ""}
        </div>
      </div>
      ${trackTable(tracks, { num: true })}`;
    bindTracks((e) => {
      const pb = e.target.closest("[data-playall]");
      if (pb) return playNow(pb, a.album || "这张专辑", "这张专辑", () => LMS.loadAlbum(albumId, "load"));
      if (e.target.closest("[data-addall]")) {
        addOnce(e.target.closest("[data-addall]"), async () => { await LMS.loadAlbum(albumId, "add"); toast(`已把整张专辑（${tracks.length} 首）加到当前播放末尾`); });
      }
    });
    markRows(S.cur);
  }

  /* 详情页顶部的整体操作按钮：黑色「▶ 播放」+ 灰色「＋ 加入」（专辑页、专辑目录；播放列表的标题行也用这两个，见 plBtnsNamed）。
     「播放」= 清空当前播放换成这一组并从第一首开始放（先问）；「加入」= 加到当前播放末尾、不自动播放。
     播放列表一览每行是它们的简化圆钮（鼠标停留提示「全部播放」「加入播放列表」） */
  const selectAllBtn = (extra = "") => extra ? `<div class="actions">${extra}</div>` : "";
  const playAddBtns = (pa = "data-playall", aa = "data-addall") => selectAllBtn(
    `<button class="pill pill-play" ${pa}>${PLAY}播放</button><button class="pill pill-add" ${aa}>${PLUS}加入</button>`);

  /* 行尾的「＋」：点一下把这一首（或这一项）加到当前播放末尾 */
  const PLUS = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 2.5v11M2.5 8h11" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`;
  const PLAY = `<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M5.5 3.3v9.4L13 8z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  const CHECK = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const plusBtn = (attr) => `<button class="add-btn" ${attr} aria-label="加入当前播放">${PLUS}</button>`;
  /* 加入成功后「＋」短暂变成蓝色「✓」 */
  function flashDone(btn) {
    btn.classList.add("done");
    btn.innerHTML = CHECK;
    setTimeout(() => { btn.classList.remove("done"); btn.innerHTML = PLUS; }, 1200);
  }

  /* 整张 / 整个 / 目录「＋」加入：请求进行中按钮变灰、不能再点，防止重复加入；当前播放标题行同时转圈 */
  function addOnce(btn, fn) {
    if (!btn || btn.dataset.busy) return;
    btn.dataset.busy = "1";
    btn.classList.add("busy");
    const pill = btn.classList.contains("pill"), label = btn.innerHTML;
    if (pill) btn.textContent = "正在加入…";
    return Promise.resolve(addAct(fn)).finally(() => {
      delete btn.dataset.busy;
      btn.classList.remove("busy");
      if (pill) btn.innerHTML = label;
    });
  }

  /* ---------- 喜爱：曲目行「＋」前面的心形 ----------
     进入列表时一律灰色空心；点击先问 LMS：已在喜爱里 → 提示「已在喜爱列表中」并变成实心红；
     不在 → 加入，这一行的心形变成实心红。实心红再点一次 → 移出喜爱，变回空心。
     成批移出喜爱在「我的喜爱」页标题栏的「删除」键（见 favorites()）。 */
  const HEART = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2C6.9 16.4 3.6 13.4 3.6 9.5 3.6 7 5.5 5.1 8 5.1c1.6 0 3.1.8 4 2.1.9-1.3 2.4-2.1 4-2.1 2.5 0 4.4 1.9 4.4 4.4 0 3.9-3.3 6.9-8.4 10.7z"/></svg>`;
  const favBtn = () => `<button class="fav-btn" data-fav aria-label="加入喜爱">${HEART}</button>`;
  function addFav(btn) {
    const row = btn.closest("[data-id]");
    if (!row || btn.disabled) return;
    const id = row.dataset.id;
    btn.disabled = true;
    Promise.resolve(act(async () => {
      const ex = await LMS.favExists(id);
      if (btn.classList.contains("on")) {   // 已是实心红：再点即取消喜爱，变回空心灰
        if (Number(ex.exists)) await LMS.favDelete(ex.index);
        btn.classList.remove("on");
        return toast(`已从喜爱移除：${row.dataset.title || ""}`);
      }
      if (Number(ex.exists)) {   // 已在喜爱里：提示，并把心形刷新成实心红
        btn.classList.add("on");
        return toast("已在喜爱列表中");
      }
      const t = await LMS.trackUrl(id);
      if (!t.url) throw new Error("找不到这首歌的文件地址");
      await LMS.favAdd(t.url, t.title || row.dataset.title || "");
      btn.classList.add("on");
      toast(`已加入喜爱：${row.dataset.title || t.title || ""}`);
    }, "加入喜爱失败")).finally(() => { btn.disabled = false; if (S.favChanged) S.favChanged(); });   // 播放条的心形跟着刷新
  }

  /* 歌曲表格：点整行加入当前播放；最右一列是心形 */
  function trackTable(tracks, opt = {}) {
    if (!tracks.length) return empty("没有歌曲");
    return `<table class="tracks${opt.grayOnly ? " gray-only" : ""}"><thead><tr>
      ${opt.num ? `<th class="num">#</th>` : ""}${opt.cover ? `<th class="cv"></th>` : ""}<th>标题</th><th class="dur">时长</th><th class="fav"></th>
    </tr></thead><tbody>${tracks.map((t, i) => trackRow(t, i, opt)).join("")}</tbody></table>`;
  }
  /* 单曲行首的缩略图：有封面显示封面，没有写文件格式（专辑页、专辑目录顶上已有大封面，不加） */
  const trackArt = (t) => Number(t.coverart) !== 0 && (t.coverid || t.artwork_track_id)
    ? `<img src="${LMS.cover(t.coverid || t.artwork_track_id, 100)}" alt="" loading="lazy">`
    : (() => { const f = fmtShort(t.type || (t.url ? extOf(fileOf(t.url)) : "")); return `<span class="ph${f ? " fmt" : ""}">${esc(f)}</span>`; })();
  const trackRow = (t, i, opt) => `<tr data-i="${i}" data-id="${t.id}" data-title="${esc(t.title)}">
      ${opt.num ? `<td class="num">${esc(t.tracknum || i + 1)}</td>` : ""}${opt.cover ? `<td class="cv">${trackArt(t)}</td>` : ""}
      <td class="ttl">${esc(t.title)}${opt.artist ? `<div class="sub">${esc([t.artist, t.album].filter(Boolean).join(" — "))}</div>` : ""}</td>
      <td class="dur">${t.duration ? fmtTime(t.duration) : ""}</td>
      <td class="fav">${favBtn()}</td></tr>`;

  /* ---------- 选曲：点单曲那一行，把它加到当前播放末尾 ----------
     加入成功后整行闪一下强调色；请求进行中再点同一行不重复加入 */
  function flashRow(row) {
    row.classList.remove("added");
    void row.offsetWidth;            // 连续点同一行时让动画重新开始
    row.classList.add("added");
    setTimeout(() => row.classList.remove("added"), 900);
  }
  function addRow(row, add, title) {
    if (row.dataset.busy) return;
    row.dataset.busy = "1";
    Promise.resolve(addAct(async () => {
      await add();
      toast(`已加入：${title || "1 首"}`);
      flashRow(row);
      if (row.dataset.id || row.dataset.qid) row.classList.add("queued");   // 不等下一次刷新，立即打上圆标
    })).finally(() => { delete row.dataset.busy; });
  }
  /* 选曲窗口里的点击：心形加入喜爱；单曲行加入当前播放；other 处理其余点击（进入目录、目录和整张的「＋」） */
  function bindTracks(other) {
    content().onclick = (e) => {
      const h = e.target.closest("[data-fav]");
      if (h) return addFav(h);
      if (!e.target.closest("[data-add], [data-addall]")) {
        const row = e.target.closest("tr[data-id], li[data-id]");
        if (row) return addRow(row, () => LMS.addTracks([row.dataset.id]), row.dataset.title);
      }
      if (other) other(e);
    };
  }

  /* ---------- 歌曲（全部，分页） ---------- */
  function songs(extra = []) {
    reset(`<table class="tracks"><thead><tr><th class="cv"></th><th>标题</th><th class="dur">时长</th><th class="fav"></th></tr></thead><tbody id="tb"></tbody></table>`);
    setTitle("");   // 顶部已有「歌曲」
    const tb = document.getElementById("tb");
    pager = paged((s, n) => LMS.songs(s, n, extra), (r, s) => (r.titles_loop || []).map((t, i) => trackRow(t, s + i, { artist: true, cover: true })).join(""),
      tb, (n) => setCount(n), content(), null, noHit(findTerm()));
    bindTracks();
  }

  /* ---------- 通用列表 ---------- */
  function list(title, items, onPick) {
    // it.track：单曲（行尾心形，点整行加入）；it.add：
    //   目录（it.more，文件夹/收藏夹）→ 行尾「＋」整个加入，点行进入；
    //   单项（喜爱里的曲目）→ 没有「＋」，点整行加入
    const single = (it) => !it.track && it.add && !it.more;
    reset(items.length ? `<ul class="list" id="ls">${items.map((it, i) => `
      <li data-i="${i}"${it.track ? ` data-id="${it.id}" data-title="${esc(it.name)}"` : ""}>
        ${it.lead || (it.thumb !== undefined ? thumb(it.thumb, it.fmt) : "")}
        <div class="grow">${esc(it.name)}${it.sub ? `<div class="sub">${esc(it.sub)}</div>` : ""}</div>
        ${it.track ? favBtn() : it.add && it.more ? plusBtn(`data-add="${i}"${it.addHidden ? " hidden" : ""}`) : ""}
        ${it.more ? `<span class="chev">›</span>` : ""}
      </li>`).join("")}</ul>` : empty("没有内容"));
    // title 为空：分类首页（文件夹、收藏），数量放窗口顶部；否则是子目录，数量放详情标题行
    if (title) setTitle(title, items.length, "项");
    else { setTitle(""); setCount(items.length); }
    bindTracks((e) => {
      const ab = e.target.closest("[data-add]");
      if (ab) return addOnce(ab, async () => { await items[ab.dataset.add].add(); toast(`已加入：${items[ab.dataset.add].name}`); flashDone(ab); });
      const li = e.target.closest("li[data-i]");
      if (!li) return;
      const it = items[li.dataset.i];
      if (it.tap) return it.tap(li);   // 例如喜爱里文件已不在的行：点了问怎么处理，不再加入
      if (single(it)) return addRow(li, it.add, it.name);
      onPick(it, li);
    });
    markRows(S.cur);
  }

  /* 左栏条目（艺人 / 播放列表）：data-k 存条目 id，点选后右栏显示详情 */
  const leftItem = (id, name, icon = "") => `<li data-k="${id}" data-name="${esc(name)}">${icon}<div class="grow">${esc(name)}</div></li>`;
  function leftList(hint, fetchPage, loopKey, nameKey, detailView) {
    reset(empty(hint));
    setTitle("");
    pickList().innerHTML = `<ul class="list" id="pl"></ul>`;
    const pl = document.getElementById("pl");
    listPager = paged(fetchPage, (r) => (r[loopKey] || []).map((x) => leftItem(x.id, x[nameKey])).join(""),
      pl, (n) => setCount(n), pickList(), null, noHit(findTerm()));
    pl.onclick = (e) => {
      const li = e.target.closest("li[data-k]");
      if (li) pickLeft(li, detailView, { id: li.dataset.k, name: li.dataset.name });
    };
  }

  /* 艺人：单栏列表（11-25 用户要求，原来是左栏艺人 + 右栏专辑）。点一位进入他的专辑页，顶部「‹ 艺人名  N 张」，返回回到原来的位置。
     term：右上角查找框的内容，只列名字里含它的艺人（LMS artists search:，不分大小写，中文也行） */
  let artMemo = null;   // { term, n, top }：进入某位艺人前列表加载了几条、滚到哪
  function artists(term) {
    const ex = term ? ["search:" + term] : [];
    reset(`<ul class="list art-list" id="al"></ul>`);
    setTitle("");
    const al = document.getElementById("al");
    const pg = paged((s, n) => LMS.artists(s, n, ex), (r) => (r.artists_loop || []).map((a) =>
      `<li data-k="${a.id}" data-name="${esc(a.artist)}">${lead("artist")}<div class="grow">${esc(a.artist)}</div><span style="color:var(--text3)">›</span></li>`).join(""),
      al, (n) => setCount(n), content(), null, noHit(findTerm()));
    pager = pg;
    const memo = artMemo; artMemo = null;
    if (memo && memo.term === (term || "")) {   // 从艺人专辑页返回：加载到原来的条数，再滚回原处
      const me = current;
      pg.fill(memo.n).then(() => { if (current === me) content().scrollTop = memo.top; });
    }
    al.onclick = (e) => {
      const li = e.target.closest("li[data-k]");
      if (!li) return;
      artMemo = { term: term || "", n: al.children.length, top: content().scrollTop };
      open("artist", { id: li.dataset.k, name: li.dataset.name });
    };
  }

  /* ---------- 文件夹：行首图标区分 磁盘 / 网络盘 / 目录 / 专辑目录 / 曲目 ---------- */
  const ICO = {
    drive: '<rect x="2.75" y="6.5" width="18.5" height="11" rx="2.5"/><path d="M6.5 12h6"/><circle cx="17" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
    net: '<rect x="3" y="3" width="18" height="9.5" rx="2.25"/><path d="M6.75 7.75h5.5M12 12.5v6M3.5 20.5h6.5M14 20.5h6.5"/><circle cx="12" cy="20.5" r="2"/>',
    folder: '<path d="M3 7.25A1.75 1.75 0 0 1 4.75 5.5h4.1l2 2.25h8.4A1.75 1.75 0 0 1 21 9.5v8.25a1.75 1.75 0 0 1-1.75 1.75H4.75A1.75 1.75 0 0 1 3 17.75z"/><path d="M3 10.25h18"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 6.2a5.8 5.8 0 0 1 5.8 5.8M6.2 12a5.8 5.8 0 0 0 5.8 5.8"/>',
    track: '<path d="M10 17.5V4.5l9-1.75v3.5L10 8"/><circle cx="7.25" cy="17.6" r="2.75"/>',
    playlist: '<path d="M3.5 6h12M3.5 10.5h12M3.5 15h7.5M18.5 17.5V8.25l3-0.9"/><circle cx="16.25" cy="17.6" r="2.25"/>',
    other: '<path d="M6 2.75h8l4.5 4.5v14H6zM14 2.75v4.5h4.5"/>',
    artist: '<rect x="9" y="2.75" width="6" height="11.5" rx="3"/><path d="M5.75 11a6.25 6.25 0 0 0 12.5 0M12 17.25v3.5M8.75 20.75h6.5"/>',
    song: '<path d="M9 17.5V5.2l10-2.2v12.3"/><circle cx="6.6" cy="17.6" r="2.5"/><circle cx="16.6" cy="15.4" r="2.5"/>',
  };
  const svgOf = (k) => `<svg class="row-ico" viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;
  const lead = (k, probe) => `<span class="lead lead-${k}"${probe ? ` data-probe="${probe}"` : ""}>${svgOf(k)}</span>`;

  /* 普通目录滚动到眼前时读一下它的内容：里面直接有曲目就是专辑目录（最后一级）→ 换成光盘图标、露出行尾「＋」，
     封面加载成功再换成封面。LMS 不保证目录在前、曲目在后（实测有「曲目…目录…曲目」），所以要看全部，不能只看第一项 */
  const peekCache = new Map();   // folder_id -> { album, cover }
  async function peek(id) {
    if (peekCache.has(id)) return peekCache.get(id);
    const r = await LMS.folderPeek(id);
    const ts = (r.folder_loop || []).filter((f) => f.type === "track");
    const p = ts.length ? { album: true, cover: (ts.find((f) => f.coverid) || {}).coverid || "" } : { album: false };
    peekCache.set(id, p);
    return p;
  }
  function paintLead(el, p) {
    if (!p.album) return;
    const plus = el.parentNode && el.parentNode.querySelector(".add-btn[hidden]");
    if (plus) plus.hidden = false;
    el.className = "lead lead-disc";
    el.innerHTML = svgOf("disc");
    if (!p.cover) return;
    const img = new Image();
    img.alt = "";
    img.onload = () => { el.innerHTML = ""; el.appendChild(img); el.classList.add("has-art"); };   // 失败就保持光盘图标
    img.src = LMS.cover(p.cover, 100);
  }
  function probeFolders(box) {
    const queue = [];
    let running = 0, stopped = false;
    const pump = () => {
      while (!stopped && running < 4 && queue.length) {   // 最多 4 个并发，别压垮 Daphile
        const el = queue.shift();
        running++;
        peek(el.dataset.probe).then((p) => { if (!stopped) paintLead(el, p); })
          .catch(() => {}).finally(() => { running--; pump(); });
      }
    };
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); } });
      pump();
    }, { root: content(), rootMargin: "300px" });
    box.querySelectorAll(".lead[data-probe]").forEach((el) => io.observe(el));
    return { stop: () => { stopped = true; io.disconnect(); } };
  }

  /* 点文件夹：先在原页面读目录（NAS 可能要几秒），读完再进下一层（12-11 用户选小样 A）。
     读取期间整页锁住防误点；超过 150ms 还没读完，被点那一行的 › 换成转圈、底色加深，其他行变淡 */
  const SPIN = `<svg class="spin" viewBox="0 0 24 24" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<line x1="12" y1="3" x2="12" y2="7" opacity="${(0.25 + i * 0.75 / 7).toFixed(2)}" transform="rotate(${i * 45} 12 12)"/>`).join("")}</svg>`;
  const folderPre = new Map();   // 已读好的目录，folders() 取用一次
  let folderBusy = false;
  async function folderTap(li, arg) {
    if (folderBusy) return;
    folderBusy = true;
    const box = content(), me = current;
    box.classList.add("folder-lock");
    const chev = li && li.querySelector(".chev"), old = chev ? chev.innerHTML : "";
    const show = setTimeout(() => {
      if (!li) return;
      li.classList.add("loading"); box.classList.add("folder-busy");
      if (chev) chev.innerHTML = SPIN;
    }, 150);
    let r = null;
    try { r = await LMS.folder(arg.id); } catch (e) { toast("读取失败：" + e.message); }
    clearTimeout(show);
    box.classList.remove("folder-lock", "folder-busy");
    if (li) li.classList.remove("loading");
    if (chev) chev.innerHTML = old;
    folderBusy = false;
    if (!r || current !== me || !pickerOpen()) return;   // 读的时候已离开这一页：不再跳
    folderPre.set(arg.id, r);
    open("folder", arg);
  }

  /* ---------- 专辑目录（目录里直接有曲目）：顶部封面 + 专辑信息 + 「▶ 播放」「＋ 加入」，下面是曲目表 ---------- */
  const FMT = { flc: "FLAC", wav: "WAV", aif: "AIFF", alc: "ALAC", mp3: "MP3", aac: "AAC", mp4: "AAC", ogg: "Ogg",
    ops: "Opus", dsf: "DSD", dff: "DSD", wvp: "WavPack", ape: "APE", wma: "WMA" };
  const secOf = (d) => typeof d === "number" ? d : String(d || "").split(":").reduce((s, x) => s * 60 + Number(x || 0), 0);
  /* 格式小标签：和曲目信息面板一样，FLAC  16bit  44.1kHz 各占一块 */
  function fmtChips(i) {
    if (!i) return "";
    const kind = FMT[i.type] || (i.type ? String(i.type).toUpperCase() : "");
    const r = Number(i.samplerate) || 0, b = Number(i.samplesize) || 0;
    const rate = !r ? "" : r >= 1e6 ? `${+(r / 1e6).toFixed(1)}MHz` : `${+(r / 1000).toFixed(1)}kHz`;
    const list = [kind, b ? `${b}bit` : "", rate].filter(Boolean);
    return list.length ? `<div class="np-fmt">${list.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : "";
  }
  async function albumFolder(folderId, name, loop, depth, net) {
    reset(empty("加载中…"));
    const files = loop.filter((f) => f.type === "track");
    const others = loop.filter((f) => f.type !== "track");
    // 第一首的标签给出专辑名、艺人、年份、格式；再按 album_id 取干净的曲名和曲序（目录里给的是文件名）
    const info = await LMS.songInfo(files[0].id).catch(() => ({}));
    const byId = new Map();
    if (info.album_id) {
      const tr = await LMS.albumTracks(info.album_id).catch(() => ({}));
      (tr.titles_loop || []).forEach((t) => byId.set(String(t.id), t));
    }
    const tracks = files.map((f) => byId.get(String(f.id))
      || { id: f.id, title: f.filename.replace(/\.[^.]+$/, ""), duration: secOf(f.duration) });
    const cover = (files.find((f) => f.coverid) || {}).coverid || info.coverid || "";
    const total = tracks.reduce((s, t) => s + secOf(t.duration), 0);
    const year = Number(info.year) ? info.year : "";
    const meta = [year, tracks.length + " 首", total ? fmtTime(total) : ""].filter(Boolean).join(" · ");
    // 目录里混了别的专辑的曲目（如合辑、榜单）：标题用目录名，艺人写「多位艺人」，免得把第一首的专辑当成整个目录
    const mixed = files.some((f) => !byId.has(String(f.id)));
    const albumName = mixed ? (name || info.album) : (info.album || name);
    const artistName = mixed ? "多位艺人" : (info.albumartist || info.artist);
    setTitle(name || info.album || "", tracks.length, "首");
    content().innerHTML = `
      <div class="album-head">
        ${art(cover, 300, fmtShort(info.type || (files[0] && extOf(files[0].filename))))}
        <div style="min-width:0">
          <h2>${esc(albumName || "未知专辑")}</h2>
          <div class="artist">${esc(artistName || "未知艺人")}</div>
          <div class="meta">${esc(meta)}</div>
          ${fmtChips(info)}
          ${playAddBtns()}
        </div>
      </div>
      ${trackTable(tracks, { num: true })}
      ${others.length ? `<ul class="list album-extra" id="ls">${others.map((f, i) => {
        const dir = f.type === "folder";
        return `<li data-o="${i}">
          ${lead(dir ? "folder" : f.type === "playlist" ? "playlist" : "other", dir ? f.id : "")}
          <div class="grow">${esc(f.filename)}</div>
          ${dir ? plusBtn(`data-add="${i}" hidden`) + `<span class="chev">›</span>` : ""}
        </li>`; }).join("")}</ul>` : ""}`;
    bindTracks((e) => {
      const pb = e.target.closest("[data-playall]");
      if (pb) return playNow(pb, albumName || name || "这个文件夹", "这个文件夹", () => LMS.loadFolder(folderId, "load"));
      if (e.target.closest("[data-addall]")) {
        return addOnce(e.target.closest("[data-addall]"), async () => { await LMS.loadFolder(folderId, "add"); toast(`已把整张专辑（${tracks.length} 首）加到当前播放末尾`); });
      }
      const ab = e.target.closest("[data-add]");
      if (ab) {
        const o = others[ab.dataset.add];
        return addOnce(ab, async () => { await LMS.loadFolder(o.id, "add"); toast(`已加入：${o.filename}`); flashDone(ab); });
      }
      const li = e.target.closest("li[data-o]");
      const o = li && others[li.dataset.o];
      if (o && o.type === "folder") folderTap(li, { id: o.id, name: o.filename, depth: depth + 1, net });
    });
    const box = document.getElementById("ls");
    if (box) pager = probeFolders(box);
    markRows(S.cur);
  }

  /* depth 是正在打开的这一层：0 = 文件夹首页（列出 Internal/Network/RAM Drives），1 = 打开磁盘（列出卷），
     2 = 打开卷本身（如 Daphile_Music、NAS），3 起才是卷里的文件夹。磁盘和卷不显示「＋」 */
  async function folders(folderId, name, depth = 0, net = false) {
    const r = folderPre.get(folderId) || await LMS.folder(folderId);
    folderPre.delete(folderId);
    // 卷里的文件夹直接放着曲目 → 当作专辑显示；卷本身（根目录散放几首歌也一样）仍按文件夹列出
    if (depth >= 3 && (r.folder_loop || []).some((f) => f.type === "track")) {
      return albumFolder(folderId, name, r.folder_loop, depth, net);
    }
    const items = (r.folder_loop || []).map((f) => {
      const isDir = f.type === "folder";
      const sys = isDir && depth <= 1;                       // 磁盘或卷
      const isNet = net || (depth === 0 && /network/i.test(f.filename));
      const kind = sys ? (isNet ? "net" : "drive")
        : isDir ? "folder" : f.type === "track" ? "track" : f.type === "playlist" ? "playlist" : "other";
      return {
        // 曲目去掉扩展名；musicfolder 给的时长是「6:40」这样的文字，要先换成秒
        name: f.type === "track" ? f.filename.replace(/\.[^.]+$/, "") : f.filename,
        id: f.id, type: f.type, more: isDir, net: isNet,
        // 曲目：有封面显示封面，没有封面写文件格式（ct 是 LMS 的格式代号，如 flc、mp3）
        lead: f.type === "track" ? (f.coverid ? `<span class="lead"><img src="${LMS.cover(f.coverid, 100)}" alt="" loading="lazy"></span>`
          : `<span class="lead lead-fmt">${esc(fmtShort(f.ct || extOf(f.filename)))}</span>`) : lead(kind, isDir && !sys ? f.id : ""),
        sub: f.type === "track" && secOf(f.duration) ? fmtTime(secOf(f.duration)) : "",
        track: f.type === "track",
        add: isDir && !sys ? () => LMS.loadFolder(f.id, "add") : null,
        addHidden: isDir && !sys,   // 「＋」只给最后一级（直接放着曲目的）目录：先藏起来，probeFolders 看过里面有曲目才露出
      };
    });
    list(name || "", items, (f, li) => {
      if (f.type === "folder") folderTap(li, { id: f.id, name: f.name, depth: depth + 1, net: f.net });
    });
    const box = document.getElementById("ls");
    if (box) pager = probeFolders(box);   // 换页面时 reset() 会停掉它
  }

  /* ---------- 「播放 ⌄」的小菜单（12-02，喜爱与将来别处共用） ----------
     样式沿用齿轮菜单（.set-pop / .set-item），贴在按键下方右对齐，放不下时往上挪。
     items: [{ v, ico, title, sub }]；返回选中的 v；点菜单外、按 Esc、换页时返回 null */
  const CHEV = `<svg class="pm-chev" viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M4 6.5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const PLAY_ICO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13L18.5 12z"/></svg>`;
  const SHUF_ICO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7h3.2c2 0 3.2 1 4.3 2.6l2.1 3.2c1 1.6 2.3 2.6 4.3 2.6h3"/><path d="M3.5 17h3.2c1.4 0 2.4-.5 3.2-1.4M13.6 8.4c.8-.9 1.8-1.4 3.2-1.4h3.6"/><path d="M18 4.5L20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5"/></svg>`;
  function favPlayMenu(btn, items) {
    let pop = document.getElementById("fav-pm-pop");
    if (!pop) { pop = document.createElement("div"); pop.id = "fav-pm-pop"; pop.className = "set-pop fav-pm-pop"; pop.setAttribute("role", "menu"); document.body.appendChild(pop); }
    pop.innerHTML = items.map((it) => `<button class="set-item" role="menuitem" data-v="${it.v}"><span class="set-ico">${it.ico}</span><span class="set-txt"><span class="set-title">${esc(it.title)}</span><span class="set-sub">${esc(it.sub)}</span></span></button>`).join("");
    pop.hidden = false;
    const r = btn.getBoundingClientRect();
    pop.style.bottom = "auto";
    pop.style.top = Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8) + "px";
    pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + "px";
    btn.setAttribute("aria-expanded", "true"); btn.classList.add("on");
    if (typeof popIn === "function") popIn(pop, btn);   // 展开动画（app.js）
    const me = current;
    return new Promise((done) => {
      const close = (v) => {
        pop.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.classList.remove("on");
        document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", key); clearInterval(watch);
        done(v);
      };
      // 按在菜单外：只关菜单，这一下不再触发别的（和齿轮菜单一样）
      // 菜单开着时再点「播放」也只是关菜单。紧跟的那次 click 在 800ms 内吞掉（拖动没产生 click 时不误吞下一次）
      const out = (e) => { if (pop.contains(e.target)) return; e.stopPropagation(); swallow(); close(null); };
      const swallow = () => { const t0 = Date.now();
        const eat = (e) => { document.removeEventListener("click", eat, true); if (Date.now() - t0 < 800) { e.stopPropagation(); e.preventDefault(); } };
        document.addEventListener("click", eat, true); setTimeout(() => document.removeEventListener("click", eat, true), 800); };
      const key = (e) => { if (e.key === "Escape") close(null); };
      const watch = setInterval(() => { if (current !== me || !btn.isConnected) close(null); }, 300);
      pop.onclick = (e) => { const it = e.target.closest("[data-v]"); if (it) close(it.dataset.v); };
      setTimeout(() => { document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", key); }, 0);
    });
  }
  /* ---------- 窗口标题栏的「删除」（喜爱、播放列表一览、播放列表里的曲目共用） ----------
     平时只有一个浅红色「删除」键；点它进入选择状态：点行打勾，标题栏变成「全选」「取消」「删除（N）」，
     点「删除（N）」弹窗确认后才删。没有「一键全部删除」，要全删就先点「全选」。
     opt.items 条目数组；opt.el 列表元素（加 selecting 类）；opt.rowSel 可勾选的行（带 data-i）；
     opt.ask(picks, all) 返回 ask() 的参数；opt.remove(picks) 执行删除并返回条数；opt.done(n) 提示文字；opt.reload() 删后重读；
     opt.tools() 可选：平时在「删除」前面多放的键（html，键上带 data-favtool），点了调 opt.tool(btn)。返回 draw()，供外部重画标题栏。
     opt.sync() 可选：每次重画标题栏前调用（按专辑时用来按单曲的勾选算专辑行是全勾 / 部分 / 没勾）；
     opt.selClick(e) 可选：接管选择状态下的点击（按专辑时专辑行一次勾整张、箭头展开）。 */
    const TRASH = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5"/></svg>`;
  function selDelete(opt) {
    const me = current, mine = () => current === me;
    const box = document.getElementById("fav-tools"), el = opt.el, act0 = document.getElementById("view-act");
    let selecting = false, busy = false;
    const rows = () => (el ? [...el.querySelectorAll(opt.rowSel)] : []);
    const picked = () => rows().filter((r) => r.classList.contains("sel")).map((r) => opt.items[r.dataset.i]);
    const draw = () => {
      if (opt.sync) opt.sync();   // 例如按专辑时：按单曲的勾选算专辑行是「全勾 / 部分勾 / 没勾」
      const n = picked().length;
      const all = !!opt.items.length && n === opt.items.length;
      box.innerHTML = selecting
        ? `<button class="pill fav-b" data-favpickall ${busy ? "disabled" : ""}>${all ? "全不选" : "全选"}</button>
           <button class="pill fav-b" data-favcancel ${busy ? "disabled" : ""}>取消</button>
           <button class="pill fav-main fav-del" data-favdo ${busy || !n ? "disabled" : ""}>${TRASH}删除${n ? `（${n}）` : ""}</button>`
        : `${opt.tools ? opt.tools() : ""}${opt.del === false ? ""   // del:false：不出删除键（播放列表里面，11-25 用户要求取消）
          : opt.round   // round：只放垃圾桶图标的浅红正圆键
          ? `<button class="pill fav-main fav-round" data-favsome aria-label="删除" title="删除" ${busy || !opt.items.length ? "disabled" : ""}>${TRASH}</button>`
          : `<button class="pill fav-main" data-favsome ${busy || !opt.items.length ? "disabled" : ""}>${TRASH}删除</button>`}`;
    };
    const select = (on) => {
      selecting = on;
      if (el) { el.classList.toggle("selecting", on); if (!on) rows().forEach((r) => r.classList.remove("sel")); }
      act0.hidden = on;   // 选择时先收起标题行里的「加入」「播放」，免得误点
      draw();
    };
    box.onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled || !mine()) return;
      if (b.hasAttribute("data-favsome")) return select(true);
      if (b.hasAttribute("data-favtool")) return opt.tool && opt.tool(b);
      if (b.hasAttribute("data-favcancel")) return select(false);
      if (b.hasAttribute("data-favpickall")) {   // 全选；已经全选时再点就是全不选
        const rs = rows(), on = rs.some((r) => !r.classList.contains("sel"));
        rs.forEach((r) => r.classList.toggle("sel", on));
        return draw();
      }
      if (b.hasAttribute("data-favdo")) {
        const picks = picked();
        if (!picks.length) return;
        if (!await ask(opt.ask(picks, picks.length === opt.items.length)) || !mine()) return;
        busy = true; draw();
        try { const n = await opt.remove(picks); toast(opt.done(n)); } catch (err) { toast("删除失败：" + err.message); }
        busy = false;
        if (mine()) await opt.reload();   // 删后整页重读
      }
    };
    // 选择状态下点一行只打勾，不加入当前播放、不进入下一层
    const base = content().onclick;
    content().onclick = (e) => {
      if (!selecting) return base && base(e);
      if (busy) return;
      if (opt.selClick) { opt.selClick(e); return draw(); }   // 自定义勾法（按专辑：专辑行一次勾整张，箭头展开）
      const r = e.target.closest(opt.rowSel);
      if (!r) return;
      r.classList.toggle("sel");
      draw();
    };
    draw();
    return draw;
  }
  const whatOf = (picks, all, unit) => picks.length === 1 ? `「${picks[0].name}」` : all ? `全部 ${picks.length} ${unit}` : `选中的 ${picks.length} ${unit}`;

  /* ---------- 播放列表：单列，每行「加入」「播放」；删除在窗口标题栏 ----------
     「播放」：清空当前播放、换成这个列表并从第一首开始放（先弹窗提示会清掉当前播放里的曲目）；
     确定播放后关闭选曲窗口，回到「当前播放」。「加入」：加到当前播放末尾，不自动播放，窗口不关。点行的其他地方进入列表看曲目，标题行同样有这两个键。 */
  // 和其他页面一致的圆钮：「播放」深灰圆 + 白三角，「加入」灰圆 + 「＋」（同专辑、目录行的加入键）
  const plBtns = (id, name) => `<span class="pl-acts" data-plid="${esc(id)}" data-plname="${esc(name)}">
      <button class="add-btn pl-play" data-plplay aria-label="全部播放" title="全部播放">${PLAY}</button>
      <button class="add-btn" data-pladd aria-label="加入播放列表" title="加入播放列表">${PLUS}</button></span>`;
  // 进入播放列表后标题行右边：同样两个键的带名称版（同专辑页）
  const plBtnsNamed = (id, name) => `<span class="pl-acts named" data-plid="${esc(id)}" data-plname="${esc(name)}">
      <button class="pill pill-play" data-plplay>${PLAY}播放</button><button class="pill pill-add" data-pladd>${PLUS}加入</button></span>`;
  async function plAct(e) {
    const b = e.target.closest("[data-pladd], [data-plplay]");
    if (!b || b.disabled || b.dataset.busy) return !!b;
    const box = b.closest("[data-plid]"), id = box.dataset.plid, name = box.dataset.plname;
    // 进行中：这一组键都不能再点（「加入」键自己由 addOnce 变灰，成功后短暂变成蓝色「✓」）
    const busy = (on, self = true) => box.querySelectorAll("button").forEach((x) => { if (x !== b || self) x.disabled = on; });
    if (b.hasAttribute("data-pladd")) {
      busy(true, false);
      await addOnce(b, async () => { await LMS.loadPlaylist(id, "add"); toast(`已把「${name}」加到当前播放末尾`); if (!b.classList.contains("pill")) flashDone(b); });
      busy(false);
    } else {
      await playNow(b, name, "这个播放列表", () => LMS.loadPlaylist(id, "load"), busy);
    }
    return true;
  }
  /* 「播放」：先问（会清掉当前播放里的曲目），确定后关掉选曲窗口回到「当前播放」（滚回顶部，从第一首看起），
     换成这一组并从第一首开始放。专辑页、专辑目录、播放列表共用 */
  async function playNow(b, name, what, load, busy) {
    if (!b || b.disabled || b.dataset.busy) return;
    const n = (S.st && Number(S.st.playlist_tracks)) || 0;
    if (!await ask({ title: `播放「${name}」？`,
      msg: n ? `当前播放列表里的 ${n} 首曲目会被清除，换成${what}，并从第一首开始播放。` : `将把${what}放进当前播放，并从第一首开始播放。`,
      ok: "播放", danger: !!n })) return;
    showPicker(false);
    const cl = document.getElementById("cur-list"); if (cl) cl.scrollTop = 0;
    const lock = busy || ((on) => { b.disabled = on; });
    lock(true);
    await act(async () => {
      if (S.st && Number(S.st.power) !== 1) await LMS.power(1);
      await load();
      toast(`正在播放「${name}」`);
    }, "播放失败");
    lock(false);
  }

  async function playlists() {
    reset(empty("加载中…"));
    setTitle("");
    const me = current;
    const r = await LMS.playlists();
    if (current !== me) return;
    const pls = r.playlists_loop || [];
    const items = pls.map((p) => ({ id: String(p.id), name: p.playlist }));
    setCount(pls.length);
    reset(pls.length ? `<ul class="list pl-list" id="pl">${items.map((p, i) => `
      <li data-i="${i}" data-k="${esc(p.id)}" data-name="${esc(p.name)}">${lead("playlist")}<div class="grow">${esc(p.name)}</div>${plBtns(p.id, p.name)}</li>`).join("")}</ul>` : empty("没有播放列表"));
    plMarks(items, me);   // 不等它：列表先显示，核对完再在名称后面补标记
    content().onclick = async (e) => {
      if (await plAct(e)) return;
      const li = e.target.closest("li[data-k]");
      if (li) open("playlist", { id: li.dataset.k, name: li.dataset.name });
    };
    selDelete({
      items, el: document.getElementById("pl"), rowSel: "li[data-i]",
      ask: (picks, all) => ({ title: "删除播放列表？", msg: `将从 LMS 删除${whatOf(picks, all, "个播放列表")}，删除后无法恢复。只删列表，不删音乐文件；当前播放不受影响。`, ok: "删除", danger: true, icon: "trash" }),
      remove: async (picks) => {   // 删之前再读一次，名称和编号对不上就不删
        const now = new Map(((await LMS.playlists()).playlists_loop || []).map((p) => [String(p.id), p.playlist]));
        if (picks.some((p) => now.get(p.id) !== p.name)) throw new Error("播放列表刚刚有变化，请重新选择");
        for (const p of picks) await LMS.deletePlaylist(p.id);
        return picks.length;
      },
      done: (n) => `已删除 ${n} 个播放列表`,
      reload: () => go("playlists"),
      round: true,   // 12-02 用户要求：和我的喜爱一样，只留垃圾桶圆键，不写「删除」
    });
  }

  /* 播放列表里的曲目：窗口顶部一行「‹ 名称」，右侧「播放」「加入」，最后是关闭键；点曲目行把这一首加到当前播放末尾。
     11-25 起不在这里删曲目：每改一次播放列表，LMS 就重写 .m3u，Daphile 随后会把整个曲库扫一遍（约 1 分钟）。
     要删减就把整个列表加入当前播放，在当前播放里删好，再「存为播放列表」→「覆盖现有列表」一次写回 */
  async function playlistDetail(arg) {
    const { id, name } = arg;
    reset(empty("加载中…"));
    const me = current, mine = () => current === me;
    const r = await LMS.playlistTracks(id);
    if (current !== me) return;
    const tracks = r.playlisttracks_loop || [];
    // 临时条目（tmp://）先对回曲库，才有封面和心形；对不上的照原样显示
    const tmps = tracks.map((t) => t.url || "").filter((u) => /^tmp:/.test(u));
    if (tmps.length) {
      const lib = await libTracks(tmps).catch(() => new Map());
      if (current !== me) return;
      tracks.forEach((t, i) => { const l = lib.get(t.url); if (l) tracks[i] = libMerge(t, l); });
    }
    // 文件已不在的曲目，LMS 给的标题是空的：用文件名（去掉扩展名）顶上，不然这一行是空白
    tracks.forEach((t) => { if (!t.title && t.url) t.title = stem(splitPath(fileOf(t.url))[1] || ""); });
    reset(tracks.length ? trackTable(tracks, { artist: true, grayOnly: true, cover: true }) : empty("这个播放列表是空的"));
    setTitle(name, tracks.length, "首");
    const act0 = document.getElementById("view-act");
    act0.innerHTML = plBtnsNamed(id, name);
    act0.onclick = (e) => plAct(e);
    syncHead();
    bindTracks(() => {});
    const items = tracks.map((t, i) => ({ i, id: String(t.rawId ?? t.id), name: t.title || "", url: t.url || "" }));   // 删除时按 LMS 里的原 id 核对
    const reload = () => go("playlist", arg);
    const goneOf = () => items.filter((it) => it.gone);
    const fix = async (picks) => {
      if (!picks.length || !await plFixAsk(name, picks) || !mine()) return;
      try { toast(await plFix(id, picks)); } catch (e) { toast("更新失败：" + e.message); }
      if (mine()) reload();
    };
    // 文件有变动的行：点它只问这一首怎么处理（不加入当前播放，放不出来）；其余点击照旧
    const base = content().onclick;
    content().onclick = (e) => {
      const tr = e.target.closest("tr.pl-gone");
      if (tr && !e.target.closest("[data-fav]")) return fix([items[tr.dataset.i]]);
      return base && base(e);
    };
    const draw = selDelete({
      items, el: content().querySelector(".tracks"), rowSel: "tbody tr[data-i]",
      reload, del: false,
      tools: () => (goneOf().length ? `<button class="pill fav-b fav-fix" data-favtool>更新（${goneOf().length}）</button>` : ""),
      tool: () => fix(goneOf()),
    });
    // 曲目先显示出来，再到磁盘上核对（同「我的喜爱」）；有变动的行整行变灰，右边（时长那一格）标「已删除」
    // （换了格式的标「已换格式」），标题栏出「更新（N）」
    if (!(await favCheck(items)) || !mine()) return;
    const tb = content().querySelector(".tracks");
    items.forEach((it) => {
      const tr = it.gone && tb && tb.querySelector(`tbody tr[data-i="${it.i}"]`);
      if (!tr) return;
      tr.classList.add("pl-gone");
      const sub = tr.querySelector("td.ttl .sub");
      if (sub && !sub.textContent.trim()) sub.remove();
      const dur = tr.querySelector("td.dur");
      if (dur) { dur.textContent = it.gone.twin ? "已换格式" : "已删除"; dur.classList.add("pl-tag"); }
      if (it.gone.twin) tr.title = `已换成 ${it.gone.twin}`;
    });
    draw();
  }

  /* ---------- 播放列表里的文件有变动（被删除、换了格式）----------
     LMS 的播放列表只记文件地址，文件变了不会跟着变：换格式的那首在列表里标题变空、放不出来。
     播放列表一览：每个列表核对一遍，有变动的在这一行右边（按钮前）标灰色「有更新」；进到列表里再点「更新（N）」处理：
     - 换了格式（同一文件夹里有同名的新格式文件）：原位换成新文件——先加到列表末尾，再挪到旧的后面，然后删掉旧的；
       新文件已经在这个列表里时（LMS 不会重复加），只删旧的；
     - 文件已不在：从这个播放列表里移除。
     从后往前做，动手前再读一次列表核对位置和地址；不会删除任何音乐文件，当前播放也不受影响。 */
  async function plMarks(items, me) {
    try {
      const all = [];
      for (const p of items) {
        const r = await LMS.playlistUrls(p.id).catch(() => null);
        if (current !== me) return;
        ((r && r.playlisttracks_loop) || []).forEach((t) => all.push({ pl: p.id, url: t.url || "" }));
      }
      if (!(await favCheck(all)) || current !== me) return;
      const ul = document.getElementById("pl");
      items.forEach((p, i) => {
        const n = all.filter((t) => t.pl === p.id && t.gone).length;
        const g = n && ul && ul.querySelector(`li[data-i="${i}"] .grow`);
        if (g && !g.parentNode.querySelector(".pl-note")) g.insertAdjacentHTML("afterend", `<span class="pl-note" title="${n} 首需要更新">有更新</span>`);
      });
    } catch (_) { /* 核对失败不影响使用，什么都不标 */ }
  }
  function plFixAsk(name, picks) {
    const one = picks.length === 1 ? picks[0] : null;
    if (one && !one.gone.twin) return ask({ title: "曲目已删除", icon: "trash", danger: true, ok: "移除",
      msg: `「${one.name}」在原来的位置找不到了，可能被删除、改名或移动过，放不出来。\n从「${name}」里移除这一首？（不会删除任何音乐文件）` });
    const tw = picks.filter((p) => p.gone.twin).length, del = picks.length - tw;
    return ask({ title: `更新「${name}」？`, ok: "更新", icon: del && !tw ? "trash" : "", danger: !tw,
      msg: one ? `「${one.gone.name}」已不在，同一文件夹里有「${one.gone.twin}」。\n换成新文件？位置不变。`
        : [tw ? `${tw} 首换成同一文件夹里的新格式文件（位置不变）` : "", del ? `${del} 首文件已不在，从这个播放列表移除` : ""].filter(Boolean).join("；") + "。\n不会删除任何音乐文件，当前播放不受影响。" });
  }
  async function plFix(id, picks) {
    const urls = async () => ((await LMS.playlistUrls(id)).playlisttracks_loop || []).map((t) => t.url || "");
    const now = await urls();
    if (picks.some((p) => now[p.i] !== p.url)) throw new Error("播放列表刚刚有变化，请重新打开");
    let rep = 0, rm = 0, miss = 0;
    for (const p of [...picks].sort((a, b) => b.i - a.i)) {
      let cur = await urls();
      if (cur[p.i] !== p.url) throw new Error("播放列表刚刚有变化，请重新打开");
      if (p.gone.twin) {
        const dirUrl = p.url.slice(0, p.url.lastIndexOf("/"));
        const hit = ((await LMS.folderFiles(dirUrl)).folder_loop || []).find((x) => x.url && fileOf(x.url).endsWith("/" + p.gone.twin));
        if (!hit) { miss++; continue; }      // 新文件还没进曲库：先不动
        if (!cur.includes(hit.url)) {
          await LMS.playlistAddUrl(id, hit.url);
          const after = await urls();
          if (after.length !== cur.length + 1 || after[after.length - 1] !== hit.url) throw new Error("播放列表刚刚有变化，请重新打开");
          await LMS.playlistMove(id, after.length - 1, p.i + 1);   // 挪到旧的后面
          cur = await urls();
          if (cur[p.i] !== p.url || cur[p.i + 1] !== hit.url) throw new Error("播放列表刚刚有变化，请重新打开");
        }
        await LMS.playlistDeleteTrack(id, p.i);
        rep++;
      } else { await LMS.playlistDeleteTrack(id, p.i); rm++; }
    }
    return [rep ? `已换成新文件 ${rep} 首` : "", rm ? `已移除 ${rm} 首` : "", miss ? `${miss} 首的新文件还没进曲库，稍后再试` : ""].filter(Boolean).join("，") || "没有可更新的曲目";
  }

  /* 我的喜爱。删除不用左滑（和「向左滑关闭窗口」抢手势），用窗口标题栏的「删除」（见 selDelete）。
     LMS 每删一项，后面的条目号都会往前挪，所以从号大的往号小的删；删之前再读一次列表核对，对不上就不删 */
  const favKey = (f) => String(f.id).replace(/^[0-9a-f]{8}\./i, "");   // "e94ffc7d.8" → "8"；子目录里是 "3.2"
  const favLast = (k) => Number(String(k).split(".").pop());
  async function favRemove(arg, picks) {
    const now = (await LMS.favorites(arg && arg.id)).loop_loop || [];
    const map = new Map(now.map((f) => [favKey(f), f]));
    if (picks.some((p) => { const f = map.get(p.key); return !f || f.name !== p.name || (f.url || "") !== p.url; })) throw new Error("喜爱列表刚刚有变化，请重新选择");
    for (const p of [...picks].sort((a, b) => favLast(b.key) - favLast(a.key))) await LMS.favDelete(p.key);
    if (S.favChanged) S.favChanged();
    return picks.length;
  }
  /* 喜爱核对：LMS 的喜爱只记文件路径，文件被删、改名、换格式后，这一项就放不出来了。
     打开「我的喜爱」时到磁盘上看一眼（readdirectory 只读目录，不碰曲库）：
     - 文件还在：不动；
     - 文件不在，但同一文件夹里有同名不同格式的音乐文件（如 .wav 换成了 .flac）：标「已换成 FLAC」，可一键更新；
     - 都找不到：标「文件已不在」，点这一行问要不要从喜爱删除。
     所在的盘（如 NAS）整个读不到时当成暂时离线，什么都不标，免得误报。 */
  const AUDIO_EXT = /\.(flac|wav|aiff?|m4a|alac|ape|dsf|dff|mp3|ogg|oga|opus|wv|mp4|aac|wma|mpc)$/i;
  const fileOf = (url) => { try { return decodeURIComponent(String(url).replace(/^file:\/\//, "").replace(/#.*$/, "")); } catch (_) { return ""; } };
  const splitPath = (path) => { const i = path.lastIndexOf("/"); return [path.slice(0, i), path.slice(i + 1)]; };
  const stem = (n) => n.replace(/\.[^.]+$/, "");
  const extOf = (n) => (/\.([^.]+)$/.exec(n) || ["", ""])[1].toUpperCase();
  /* ---------- 临时条目（tmp://）对回曲库 ----------
     LMS 在扫描进行中从文件夹加歌、或「清除曲库并重新扫描」后，队列 / 播放列表里的曲目会变成 tmp://（不进曲库，
     id 为负，没有封面，也不能加喜爱）。文件其实多半已在曲库里：把 tmp 换成 file 后，到所在文件夹（musicfolder，只读，
     和文件夹视图同一个查询）找同一路径的曲目，拿到曲库 id，再取完整信息顶替显示。
     只改网页里的显示和心形、封面；LMS 里的队列和播放列表本身不动（仍是 tmp://），位置、删除、排序照旧按原样核对。
     对不上的（文件不在曲库里、扫描进行中）5 分钟后再试；CUE 分轨（地址带 #）不处理。 */
  const libCache = new Map();   // tmp 地址 → { t: 曲库曲目或 null, at }
  const libWant = (u) => !locked && /^tmp:\/\//.test(u || "") && !u.includes("#")
    && (!libCache.has(u) || (!libCache.get(u).t && Date.now() - libCache.get(u).at > 300000));
  const libPeek = (u) => { const c = libCache.get(u); return c ? c.t : null; };
  const libMerge = (t, l) => ({ ...t, ...l, url: t.url, libUrl: l.url, rawId: t.id, "playlist index": t["playlist index"] });
  async function libTracks(urls) {
    const dirs = new Map();
    for (const u of new Set(urls.filter(libWant))) {
      const f = "file" + u.slice(3), d = f.slice(0, f.lastIndexOf("/"));
      if (!dirs.has(d)) dirs.set(d, []);
      dirs.get(d).push(u);
    }
    const found = new Map();
    for (const [d, us] of dirs) {
      let loop;
      try { loop = (await LMS.folderFiles(d)).folder_loop || []; } catch (_) { continue; }   // 查不到：下次再试
      const byPath = new Map(loop.filter((x) => x.type === "track" && Number(x.id) > 0 && /^file:/.test(x.url || "")).map((x) => [fileOf(x.url), x.id]));
      for (const u of us) {
        const id = byPath.get(fileOf("file" + u.slice(3)));
        if (id) found.set(u, String(id)); else if (!locked) libCache.set(u, { t: null, at: Date.now() });
      }
    }
    if (found.size && !locked) {   // 查的途中开始修复曲库：查到的旧 id 作废，不写缓存
      const r = await LMS.tracksById([...new Set(found.values())]);
      const byId = new Map((r.titles_loop || []).map((t) => [String(t.id), t]));
      if (!locked) for (const [u, id] of found) libCache.set(u, { t: byId.get(id) || null, at: Date.now() });
    }
    return new Map(urls.filter(libPeek).map((u) => [u, libPeek(u)]));
  }

  async function favCheck(items) {
    const songs = items.filter((it) => !it.more && /^file:\/\//.test(it.url));
    if (!songs.length) return 0;
    const roots = await LMS.mediaDirs().catch(() => []);
    const dirs = new Map(), mounts = new Map();
    const list = async (d) => { if (!dirs.has(d)) dirs.set(d, LMS.dirList(d).then((r) => (r.fsitems_loop || []).map((x) => x.name)).catch(() => null)); return dirs.get(d); };
    // 所在的盘：音乐根目录下的头两级（如 Network Drives/NAS）；读不到任何东西就当离线
    const mountOf = (path) => {
      const root = roots.find((r) => path.startsWith(r.replace(/\/$/, "") + "/"));
      if (!root) return "";
      const rest = path.slice(root.replace(/\/$/, "").length + 1).split("/");
      return root.replace(/\/$/, "") + "/" + rest.slice(0, Math.min(2, rest.length - 1)).join("/");
    };
    const online = async (path) => {
      const m = mountOf(path);
      if (!mounts.has(m)) mounts.set(m, list(m).then((n) => !!(n && n.length)));
      return mounts.get(m);
    };
    let bad = 0;
    for (const it of songs) {
      const path = fileOf(it.url);
      if (!path || !mountOf(path)) continue;        // 不在音乐目录里（或读不到设置）：判断不了，不标
      const [dir, name] = splitPath(path);
      const names = await list(dir);
      if (names === null) continue;                 // 查询失败：不下结论
      if (names.includes(name)) continue;           // 文件还在
      if (!names.length && !(await online(path))) continue;   // 整个盘读不到：可能暂时离线
      const twin = it.url.includes("#") ? null : names.find((n) => n !== name && stem(n) === stem(name) && AUDIO_EXT.test(n));
      it.gone = twin ? { dir, name, twin } : { dir, name };
      bad++;
    }
    return bad;
  }
  /* 把一项喜爱换成同一文件夹里的新文件：在原位置插入新的，再删掉原来那项（插入后它往后挪了一位）。
     新文件的 url 用 LMS 自己给的写法（括号、& 等它不转义，自己拼会对不上）；新文件已经在喜爱里了，就只删旧的 */
  async function favReplace(arg, picks) {
    const now = (await LMS.favorites(arg && arg.id)).loop_loop || [];
    const map = new Map(now.map((f) => [favKey(f), f]));
    if (picks.some((p) => { const f = map.get(p.key); return !f || f.name !== p.name || (f.url || "") !== p.url; })) throw new Error("喜爱列表刚刚有变化，请重新打开");
    // 先查好每一项的新文件 url；同一个新文件对应几项（同一首收藏了两次）时，只把最前面那项换成新文件，其余的删掉
    const have = new Set(now.map((f) => f.url)), jobs = [];
    for (const p of picks) {
      const dirUrl = p.url.slice(0, p.url.lastIndexOf("/"));
      const hit = ((await LMS.folderFiles(dirUrl)).folder_loop || []).find((x) => x.url && fileOf(x.url).endsWith("/" + p.gone.twin));
      if (hit) jobs.push({ p, url: hit.url });
    }
    const first = new Map();
    for (const j of [...jobs].sort((a, b) => favLast(a.p.key) - favLast(b.p.key))) if (!have.has(j.url) && !first.has(j.url)) first.set(j.url, j);
    // 从号大的往号小的做：原位插入再删旧的，条目数不变；只删的那种只影响后面的号
    let n = 0;
    for (const { p, url } of jobs.sort((a, b) => favLast(b.p.key) - favLast(a.p.key))) {
      if (first.get(url) && first.get(url).p === p) {
        const title = p.name === p.gone.name ? p.gone.twin : p.name;   // 名字原来就是文件名时跟着换，自己起的名字保留
        await LMS.favAddAt(p.key, url, title);
        const parts = String(p.key).split(".");
        parts[parts.length - 1] = String(favLast(p.key) + 1);
        await LMS.favDelete(parts.join("."));
      } else await LMS.favDelete(p.key);
      n++;
    }
    if (S.favChanged) S.favChanged();
    return n;
  }
  /* ---------- 「我的喜爱」按专辑排列（12-02 用户要求；同日改为默认就按专辑，去掉「按专辑」开关） ----------
     同一张专辑的喜爱合成一行：行尾「＋」把这张专辑在喜爱里的曲目加到当前播放末尾，点行展开单曲。
     曲目属于哪张专辑要知道曲库里的曲目 id——喜爱项本身不带专辑信息，从封面地址 music/<曲目id>/cover 取，
     再问一次 LMS（titles track_id:…，只读）。不在曲库里（占位图）的喜爱查不到专辑，仍旧按单曲行放在最后。
     封面编号过期（曲库重扫后同一文件换了编号）的，再按文件地址到所在文件夹找回现在的编号。 */
  /* 检索词：先用喜爱的名字（多为曲名），再用文件名去掉编号和扩展名、按「 - 」拆开的最后一段（多为曲名），最后整个文件名；
     标点换成空格（全文检索按词匹配），太短的不用，最多 3 个 */
  const favTerms = (name, path) => {
    const clean = (t) => String(t || "").replace(/[\\/()[\]{}&+,;:!?"'`~|<>*#%=._-]+/g, " ").replace(/\s+/g, " ").trim();
    const base = stem(path.slice(path.lastIndexOf("/") + 1)).replace(/^\s*\d+[\s.\-_]*/, "");
    const segs = base.split(" - ");
    const out = [];
    for (const t of [name, segs[segs.length - 1], segs.length > 1 ? segs[1] : "", base].map(clean)) if (t.length >= 2 && !out.includes(t)) out.push(t);
    return out.slice(0, 3);
  };
  async function favAlbums(items) {
    const ids = [...new Set(items.filter((it) => it.add && it.thumb).map((it) => String(it.thumb)))];
    const byId = new Map();
    for (let i = 0; i < ids.length; i += 200) {
      const r = await LMS.trackAlbums(ids.slice(i, i + 200)).catch(() => ({}));
      for (const t of r.titles_loop || []) byId.set(String(t.id), t);
    }
    /* 编号过期（12-02 实例：「I Believe - ShinSeungHoon」喜爱里记的是 music/74671，曲库重扫后同一文件变成 76073）：
       封面编号查不到的，按喜爱的名字、文件名在曲库里检索（titles search:，只读），地址完全相同的就是它现在的编号，再查一次专辑。
       12-03 改：原来用 musicfolder 按文件夹找，它会给库里没有的文件建记录、改最后扫描时间（不是只读）；
       也不用 songinfo url:，它发现文件读不到会把曲目从曲库删掉（NAS 关机 / 刚开机时会误删）。
       曲库里确实没有（被 LMS 删了、还没重扫回来）就仍按单曲放最后。 */
    const idOf = new Map();   // 喜爱项 → 现在的曲库编号
    for (const it of items) if (it.add && it.thumb && byId.has(String(it.thumb))) idOf.set(it, String(it.thumb));
    const stale = items.filter((it) => it.add && !idOf.has(it) && /^file:/.test(it.url) && !it.url.includes("#"));
    const fresh = [], tried = new Map();   // 检索词 → Promise<地址→编号>
    const look = (term) => {
      if (!tried.has(term)) tried.set(term, LMS.findTracks(term).then((r) => new Map((r.titles_loop || [])
        .filter((x) => x.url && Number(x.id) > 0).map((x) => [fileOf(x.url), String(x.id)]))).catch(() => new Map()));
      return tried.get(term);
    };
    // 并行检索（最多 6 路）：一项一项等会很慢（12 项 × 最多 3 个词 = 36 次来回）；每一项内部仍按词的顺序找到就停
    const one = async (it) => {
      const path = fileOf(it.url);
      if (!path) return;
      for (const term of favTerms(it.name, path)) {
        const id = (await look(term)).get(path);
        if (id) { idOf.set(it, id); fresh.push(id); return; }
      }
    };
    const todo = stale.slice();
    await Promise.all(Array.from({ length: Math.min(6, todo.length) }, async () => { while (todo.length) await one(todo.shift()); }));
    const more = [...new Set(fresh)].filter((id) => !byId.has(id));
    for (let i = 0; i < more.length; i += 200) {
      const r = await LMS.trackAlbums(more.slice(i, i + 200)).catch(() => ({}));
      for (const t of r.titles_loop || []) byId.set(String(t.id), t);
    }
    const groups = new Map(), rest = [];
    for (const it of items) {
      const t = idOf.has(it) ? byId.get(idOf.get(it)) : null;
      if (!t || !t.album_id) { rest.push(it); continue; }
      const k = String(t.album_id);
      if (!groups.has(k)) groups.set(k, { id: k, name: t.album || "未知专辑", artist: t.artist || t.albumartist || "", items: [] });
      groups.get(k).items.push(it);
    }
    for (const g of groups.values()) g.n = g.items.length;   // 喜爱里这一张专辑有几首
    for (const it of items) if (idOf.has(it)) it.qid = idOf.get(it);   // 曲库编号：用来标出已在当前播放里的（markRows）
    return { groups: [...groups.values()], rest };
  }
  /* 按专辑的行（12-02 用户要求）：每张专辑一行，行尾「＋」把这张专辑在喜爱里的曲目加入当前播放，再后面是展开箭头；
     点这一行（「＋」以外的地方）在下面展开这一张的单曲，点单曲行加入那一首，再点一行收起。
     勾选删除（12-02 用户要求）以单曲为单位：每首（专辑里的、单项、子收藏夹）带 data-i，顺序同 favorites() 里的 selItems；
     专辑行本身没有 data-i，它的勾是汇总：整张勾上 / 勾了一部分 / 没勾。 */
  const favAlbumHtml = (groups, rest, dirs) => {
    if (!groups.length && !rest.length && !dirs.length) return empty("没有内容");
    const folders = dirs.map((it, k) => `<li data-i="${it.si}" data-dir="${k}">
        ${it.lead || ""}
        <div class="grow">${esc(it.name)}</div>
        <span style="color:var(--text3)">›</span>
      </li>`).join("");
    const rows = groups.map((g, gi) => {
      const cov = (g.items.find((it) => it.thumb) || {}).thumb;
      const kids = g.items.map((it, i) => `<li class="kid" data-kid="${gi}.${i}" data-i="${it.si}"${it.qid ? ` data-qid="${it.qid}"` : ""}>
          ${it.thumb !== undefined ? thumb(it.thumb, it.fmt) : `<span class="lead">${PLUS}</span>`}
          <div class="grow">${esc(it.name)}</div>
        </li>`).join("");
      return `<li class="alb" data-alb="${esc(g.id)}" aria-expanded="false">
        ${cov ? thumb(cov) : `<div class="thumb fmt-ph" aria-hidden="true"></div>`}
        <div class="grow">${esc(g.name)}<div class="sub">${esc([g.artist, g.n + " 首"].filter(Boolean).join(" · "))}</div></div>
        <button class="add-btn" data-albadd aria-label="加入这张专辑" title="加入这张专辑">${PLUS}</button>
        <button class="alb-fold" data-albfold aria-label="展开单曲" title="展开单曲"><svg class="alb-chv" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 3.5l4.5 4.5L6 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </li>
      <li class="alb-kids" data-kids="${esc(g.id)}" hidden><ul class="list kids">${kids}</ul></li>`;
    }).join("");
    const singles = rest.map((it, i) => `<li data-i="${it.si}" data-r="${i}"${it.qid ? ` data-qid="${it.qid}"` : ""}>
        ${it.thumb !== undefined ? thumb(it.thumb, it.fmt) : (it.lead || "")}
        <div class="grow">${esc(it.name)}<div class="sub">不在曲库里，没法按专辑归类</div></div>
      </li>`).join("");
    return `<ul class="list alb-list" id="ls">${folders}${rows}${singles}</ul>`;
  };

  async function favorites(arg) {
    const r = await LMS.favorites(arg && arg.id);
    // 行首：收藏夹用文件夹图标；曲目用专辑封面——image 为 music/<曲目id>/cover.png 时取该曲目封面，
    // 否则（LMS 通用占位图 html/images/cover.png，多为文件已移动、曲库里找不到）显示灰色圆角方块
    const coverFromImage = (img) => { const m = /^\/?music\/([^/]+)\/cover/.exec(img || ""); return m ? m[1] : ""; };
    const loop = r.loop_loop || [];
    const items = loop.map((f) => {
      const dir = Number(f.hasitems) > 0;
      return {
        name: f.name, id: f.id, more: dir, key: favKey(f), url: f.url || "",
        ...(dir ? { lead: lead("folder") } : { thumb: coverFromImage(f.image), fmt: fmtShort(extOf(fileOf(f.url || ""))) }),
        add: Number(f.isaudio) ? () => LMS.addFavorite(f.id) : null,
      };
    });
    const me = current, mine = () => current === me;
    const reload = () => go("favorites", arg);
    const fixable = () => items.filter((it) => it.gone && it.gone.twin);
    const fixAll = async (picks) => {
      if (!picks.length) return;
      const one = picks.length === 1 ? picks[0] : null;
      if (!await ask({ title: "更新喜爱？", icon: "restart", ok: "更新",
        msg: one ? `「${one.gone.name}」已不在，同一文件夹里有「${one.gone.twin}」。\n把这一项换成新文件？`
          : `${picks.length} 项喜爱的原文件已不在，同一文件夹里都有同名的新格式文件（如 .wav 换成了 .flac）。\n把它们换成新文件？位置不变。` }) || !mine()) return;
      try { const n = await favReplace(arg, picks); toast(n ? `已更新 ${n} 项喜爱` : "没找到新文件，未更新"); } catch (e) { toast("更新失败：" + e.message); }
      if (mine()) reload();
    };
    /* 「播放」「加入」（11-30）：放在右上角圆形删除键前面。这一层里的单曲按顺序整组放 / 加到末尾；
       收藏夹（子文件夹）和已核对为文件不在的不算。LMS 没有「把一层喜爱整组载入」的命令，只能一项项 favorites playlist add；
       「播放」先清空当前播放，加完从第一首放 */
    const tracksHere = () => items.filter((it) => it.add && !it.gone);
    const where = arg ? `「${arg.name}」里的喜爱` : "我的喜爱";
    const addAll = async (picks) => { for (const it of picks) await LMS.addFavorite(it.id); };
    /* 12-02 用户要求：「播放」「加入」合成一个「播放」键，点开小菜单选「全部播放」或「随机加入」。
       全部播放 = 原来的播放（先问，清空后按顺序放）；随机加入 = 从这一层单曲里随机挑 RAND_N 首加到当前播放末尾（不足就全部打乱加入，不自动播放） */
    const RAND_N = 10;
    const playAdd = () => `<button class="pill pill-play fav-pm" data-favtool data-fvplay aria-haspopup="menu" aria-expanded="false" ${tracksHere().length ? "" : "disabled"}>${PLAY}播放${CHEV}</button>`;
    const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const playOrAdd = async (b) => {
      const picks = tracksHere();
      if (!picks.length || b.dataset.busy || !mine()) return;
      const n = Math.min(RAND_N, picks.length);
      const how = await favPlayMenu(b, [
        { v: "all", ico: PLAY_ICO, title: "全部播放", sub: `清空当前播放，按顺序放 ${picks.length} 首` },
        { v: "rand", ico: SHUF_ICO, title: "随机加入", sub: `随机选 ${n} 首加到当前播放末尾` },
      ]);
      if (!how || !mine()) return;
      const btns = [...b.parentElement.querySelectorAll("button")];
      const busy = (on) => btns.forEach((x) => { x.disabled = on; });
      if (how === "rand") {
        const pick = shuffle(picks).slice(0, n);
        busy(true);
        try { await addAll(pick); toast(`已随机加入${where}里的 ${pick.length} 首`); } catch (e) { toast("加入失败：" + e.message); }
        busy(false);
      } else {
        await playNow(b, arg ? arg.name : "我的喜爱", `${where}（${picks.length} 首）`, async () => {
          await LMS.clear();
          await addAll(picks);
          await LMS.jump(0);
        }, busy);
      }
    };
    const dirs = items.filter((it) => it.more);
    const { groups, rest } = await favAlbums(items.filter((it) => !it.more));
    if (!mine()) return;
    // 勾选删除的单位：专辑里的每一首 → 单项 → 子收藏夹；si 就是行上的 data-i
    const selItems = [...groups.flatMap((g) => g.items), ...rest, ...dirs];
    selItems.forEach((it, i) => { it.si = i; });
    reset(favAlbumHtml(groups, rest, dirs));
    markRows(S.cur);
    setTitle(arg ? arg.name : "");
    // 数量：直接写这一层有多少首曲子（12-02 用户要求；子收藏夹不算）
    setCount(items.filter((it) => !it.more).length, "首");
    const addGroup = (g) => addAll(g.items);   // 这张专辑在喜爱里的曲目，按喜爱里的顺序逐个加
    const ls = document.getElementById("ls");
    // 展开 / 收起这一张的单曲
    const fold = (li) => {
      const box = ls.querySelector(`li[data-kids="${li.dataset.alb}"]`);
      if (!box) return;
      // 列表重排动画（12-03 第 6 步②）：下面的专辑行从原位置滑到新位置；展开的单曲稍后依次淡入
      const below = []; for (let n = box.nextElementSibling; n && below.length < 30; n = n.nextElementSibling) below.push(n);
      const snap = typeof flipSnap === "function" ? flipSnap(below) : [];
      box.hidden = !box.hidden;
      if (snap.length) flipPlay(snap);
      if (!box.hidden && typeof flipOff === "function" && !flipOff()) {
        [...box.querySelectorAll("li.kid")].forEach((k, i) => k.style.setProperty("--ki", Math.min(i, 10)));
        box.classList.remove("kids-in"); void box.offsetWidth; box.classList.add("kids-in");
        clearTimeout(box._kt); box._kt = setTimeout(() => box.classList.remove("kids-in"), 900);
      }
      li.setAttribute("aria-expanded", String(!box.hidden));
      const b = li.querySelector("[data-albfold]");
      if (b) { b.setAttribute("aria-label", box.hidden ? "展开单曲" : "收起单曲"); b.title = b.getAttribute("aria-label"); }
    };
    const kidRows = (li) => [...ls.querySelectorAll(`li[data-kids="${li.dataset.alb}"] li[data-i]`)];
    content().onclick = (e) => {
      const ab = e.target.closest("[data-albadd]");
      const li = e.target.closest("li[data-alb]");
      const kid = e.target.closest("li[data-kid]");
      if (ab && li) {   // 行尾「＋」：这张专辑在喜爱里的曲目加到当前播放末尾（不自动播放，窗口不关）
        const g = groups.find((x) => x.id === li.dataset.alb);
        if (g) addRow(li, () => addGroup(g), `「${g.name}」的 ${g.n} 首`);
        return;
      }
      if (li) { fold(li); return; }   // 点这一行（含箭头）：展开 / 收起单曲
      if (kid) {   // 展开后的单曲行：加入这一首（文件已不在的：问怎么处理）
        const [gi, i] = kid.dataset.kid.split(".").map(Number);
        const it = groups[gi] && groups[gi].items[i];
        if (it && it.tap) return it.tap(kid);
        if (it && it.add) addRow(kid, it.add, it.name);
        return;
      }
      const row = e.target.closest("li[data-i]");
      if (!row) return;
      if (row.dataset.dir !== undefined) {   // 子收藏夹：进入
        const f = dirs[row.dataset.dir];
        if (f) open("favorites", { id: f.id, name: f.name });
        return;
      }
      const it = rest[row.dataset.r];
      if (it && it.tap) return it.tap(row);
      if (it && it.add) addRow(row, it.add, it.name);
    };
    /* 删除（12-02 用户要求）：进入选择后「＋」收起，只剩箭头。
       点箭头 = 展开 / 收起单曲；点专辑行其余地方 = 整张勾上（已整张勾上再点 = 全部取消）；展开后点单曲 = 只勾这一首。
       专辑行的圈：整张勾上是红底白勾，只勾了一部分是红底白横杠（part），没勾是空圈 */
    const draw = selDelete({
      items: selItems, el: ls, rowSel: "li[data-i]",
      sync: () => ls && ls.querySelectorAll("li[data-alb]").forEach((li) => {   // 喜爱删空时没有 #ls
        const ks = kidRows(li), n = ks.filter((k) => k.classList.contains("sel")).length;
        li.classList.toggle("sel", !!ks.length && n === ks.length);
        li.classList.toggle("part", n > 0 && n < ks.length);
        li.setAttribute("aria-checked", n === 0 ? "false" : n === ks.length ? "true" : "mixed");
      }),
      selClick: (e) => {
        const li = e.target.closest("li[data-alb]");
        if (li && e.target.closest("[data-albfold]")) return fold(li);
        if (li) {
          const ks = kidRows(li), on = !ks.every((k) => k.classList.contains("sel"));
          ks.forEach((k) => k.classList.toggle("sel", on));
          return;
        }
        const r = e.target.closest("li[data-i]");
        if (r) r.classList.toggle("sel");
      },
      ask: (picks, all) => {
        const set = new Set(picks);
        const whole = groups.filter((g) => g.items.every((it) => set.has(it)));
        const g1 = whole.length === 1 && whole[0].items.length === picks.length ? whole[0] : null;
        const what = all ? `这里的全部 ${picks.length} 项`
          : g1 ? `「${g1.name}」的 ${picks.length} 首`
          : picks.length === 1 ? `「${picks[0].name}」`
          : whole.length ? `选中的 ${picks.length} 项（含 ${whole.length} 张整张专辑）` : `选中的 ${picks.length} 项`;
        return { title: "从喜爱删除？", msg: `将把${what}从「我的喜爱」里删除。只是移出喜爱，不会删除音乐文件。`, ok: "删除", danger: true, icon: "trash" };
      },
      remove: (picks) => favRemove(arg, picks),
      done: (n) => `已从喜爱删除 ${n} 项`,
      reload,   // 删后 LMS 重新编号，整页重读
      // 顶部「播放 ⌄」：全部播放 / 随机加入，对象是这一层全部单曲喜爱
      tools: () => (fixable().length ? `<button class="pill fav-b fav-fix" data-favtool>更新（${fixable().length}）</button>` : "") + playAdd(),
      tool: (b) => (b.hasAttribute("data-fvplay") ? playOrAdd(b) : fixAll(fixable())),
      round: true,   // 11-30 用户要求：只留垃圾桶圆键，不写「删除」
    });
    // 列表先显示出来，再到磁盘上核对；核对完给失效的行（专辑里的单曲行、单项行）加标记
    if (!(await favCheck(items)) || !mine()) return;
    for (const it of items) {
      const li = it.gone && ls && ls.querySelector(`li[data-i="${it.si}"]`);
      if (!li) continue;
      li.classList.add("fav-gone");
      const g = li.querySelector(".grow");
      const old = g.querySelector(".sub"); if (old) old.remove();
      g.insertAdjacentHTML("beforeend", `<div class="sub gone">${it.gone.twin ? `已换成 ${esc(extOf(it.gone.twin))}：${esc(it.gone.twin)}` : "文件已不在（被删除、改名或移动）"}</div>`);
      it.tap = it.gone.twin ? () => fixAll([it]) : async () => {
        if (!await ask({ title: "文件已不在", icon: "trash", danger: true, ok: "从喜爱删除",
          msg: `「${it.name}」在原来的位置找不到了，可能被删除、改名或移动过，放不出来。\n从「我的喜爱」里删除这一项？（不会删除任何音乐文件）` }) || !mine()) return;
        try { await favRemove(arg, [it]); toast("已从喜爱删除 1 项"); } catch (e) { toast("删除失败：" + e.message); }
        if (mine()) reload();
      };
    }
    draw();   // 「更新（N）」键跟着出现
  }

  /* ---------- 搜索（侧边栏「搜索」或顶部搜索框） ---------- */
  async function search(term) {
    setTitle("");   // 顶部已有「搜索」，详情里不再重复
    // 空白页：提示文字上方放一个大搜索图标（12-03 晚用户要求；只在窄屏显示，宽屏由 CSS 隐藏）
    if (!term) { reset(`<div class="empty srch-blank"><svg class="srch-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.4 15.4L20.5 20.5"/></svg>${esc("在上方搜索框输入艺人、专辑或歌曲")}</div>`); if (!isNarrow()) document.getElementById("filter").focus(); return; }   // 手机上不自动弹键盘
    reset(empty("正在搜索…"));
    const r = await LMS.search(term);
    const al = r.albums_loop || [], ar = r.contributors_loop || [], tr = r.tracks_loop || [];
    if (!al.length && !ar.length && !tr.length) return reset(empty(`没有找到“${term}”`));
    content().innerHTML = `
      ${ar.length ? `<div class="section-h">艺人</div><ul class="list">${ar.map((a) => `<li data-artist="${a.contributor_id}" data-name="${esc(a.contributor)}">${lead("artist")}<div class="grow">${esc(a.contributor)}</div><span style="color:var(--text3)">›</span></li>`).join("")}</ul>` : ""}
      ${al.length ? `<div class="section-h">专辑</div><ul class="list">${al.map((a) => `<li data-album="${a.album_id}" data-name="${esc(a.album)}">${lead("disc")}<div class="grow">${esc(a.album)}</div>${plusBtn(`data-add="${a.album_id}"`)}<span style="color:var(--text3)">›</span></li>`).join("")}</ul>` : ""}
      ${tr.length ? `<div class="section-h">歌曲</div><ul class="list">${tr.map((t) => `<li data-id="${t.track_id}" data-title="${esc(t.track)}"><span class="lead lead-fmt" data-art="${t.track_id}"></span><div class="grow">${esc(t.track)}</div>${favBtn()}</li>`).join("")}</ul>` : ""}`;
    bindTracks((e) => {
      const ab = e.target.closest("[data-add]");
      if (ab) {   // 专辑行的「＋」：整张加到当前播放末尾，不进入专辑
        const nm = ab.closest("li").dataset.name;
        return addOnce(ab, async () => { await LMS.loadAlbum(ab.dataset.add, "add"); toast(`已加入：${nm}`); flashDone(ab); });
      }
      const li = e.target.closest("li");
      if (!li) return;
      if (li.dataset.artist) open("artist", { id: li.dataset.artist, name: li.dataset.name });
      else if (li.dataset.album) open("album", li.dataset.album);
    });
    markRows(S.cur);
    // 歌曲行首缩略图：一次查齐这些曲目的封面和格式
    if (tr.length) {
      const me = current;
      LMS.trackArts(tr.map((t) => t.track_id)).then((a) => {
        if (current !== me) return;
        (a.titles_loop || []).forEach((t) => {
          const el = content().querySelector(`[data-art="${t.id}"]`);
          if (!el) return;
          if (Number(t.coverart) !== 0 && t.coverid) { el.className = "lead"; el.innerHTML = `<img src="${LMS.cover(t.coverid, 100)}" alt="" loading="lazy">`; }
          else el.textContent = fmtShort(t.type);
        });
      }).catch(() => {});
    }
  }

  /* ---------- 路由 ---------- */
  /* ---------- CD播放器（LMS 的 CDplayer 插件） ---------- */
  /* 插件报错文字末尾括号里是光驱状态码：-1 打不开设备（没接光驱）、1 没放盘、2 仓门开着、3 没准备好、101–104 数据盘 */
  const CD_ERR = {
    "-1": ["nodrive", "没有检测到 CD 机", "请把光驱接到 Daphile 主机上，再点右上角「重新读取」。", -1],
    "0": ["reading", "正在读盘...", ""],   // 光驱说不出自己的状态：仓门在走、刚收进去时都是这样
    "1": ["empty", "请放入音乐CD", "读取到光盘会自动显示", 1],
    "2": ["empty", "请放入音乐CD", "读取到光盘会自动显示", 2],
    "3": ["reading", "正在读盘...", ""],
  };
  function cdError(msg) {
    const m = /\((-?\d+)(?: but true)?\)\s*$/.exec(msg || ""), code = m ? m[1] : "";
    if (CD_ERR[code]) return CD_ERR[code];
    if (/^10[1-4]$/.test(code)) return ["nodisc", "这不是音乐 CD", "光驱里是数据光盘，放不了。请换一张音乐 CD。"];
    if (/in use|another user/i.test(msg)) return ["busy", "CD 机正忙", "另一个设备正在读盘，等几秒再点右上角「重新读取」。"];
    if (/failed to get response/i.test(msg)) return ["nodb", "连不上 CD 曲名服务器", ""];
    if (/No CD in drive/i.test(msg)) return ["unread", "读不出这张光盘", "光盘可能放反了、太脏或有划痕。取出检查后再点右上角「重新读取」。"];
    return ["fail", "读取 CD 失败", String(msg || "")];
  }
  /* 「01. 曲名 (4:52.65)」→ 曲名和秒数；曲目地址里带轨号、专辑名、艺人、每轨起点和长度（1/75 秒） */
  function cdTrack(it, i) {
    const url = (it.presetParams && it.presetParams.favorites_url) || "";
    const qs = new URLSearchParams(url.split("?")[1] || "");
    const m = /^(?:(\d+)\.\s*)?(.*?)\s*\((\d+):(\d+)(?:\.\d+)?\)\s*$/.exec(it.text || "");
    const len = Number(qs.get("Lengths")) || 0;
    return {
      url, num: Number((/^cdplay:\/\/(\d+)/.exec(url) || [])[1]) || i + 1,
      title: (qs.get("TrackTitle") || (m && m[2]) || it.text || "").trim(),
      artist: (qs.get("TrackArtist") || qs.get("AlbumArtist") || "").trim(),
      album: (qs.get("AlbumTitle") || "").trim(), albumArtist: (qs.get("AlbumArtist") || "").trim(),
      duration: len ? len / 75 : m ? Number(m[3]) * 60 + Number(m[4]) : 0,
      offset: Number(qs.get("Offsets")) || 0, len,
    };
  }

  /* 读盘：返回 { ok, tracks, named, canEject } 或 { ok:false, err:[kind, 标题, 说明] }。
     根菜单里：type=playlist 且不是「raw format」的是查到曲名的版本，raw 只有轨号，Eject 表示能退盘 */
  async function cdRead() {
    let r = await LMS.cdItems(), nodb = false;
    // 曲名服务器连不上：插件整个报错，但光盘目录它已经读到了。带一个 item_id 再问一次，
    // 插件就直接给出已有的结果（只有轨号的列表），CD 照样能放
    if (r.networkerror && cdError(r.networkerror)[0] === "nodb") {
      nodb = true;
      r = await LMS.cdItems(Math.random().toString(16).slice(2, 10).padEnd(8, "0"));
    }
    const items = r.item_loop || [];
    if (r.networkerror || !items.length) return { ok: false, err: cdError(r.networkerror || (nodb ? "failed to get response" : "")) };
    const urlOf = (x) => (x.presetParams && x.presetParams.favorites_url) || "";
    const canEject = items.some((x) => /Command=eject/.test(urlOf(x)));
    const lists = items.filter((x) => x.type === "playlist");
    const raw = lists.find((x) => /CD-RAW\.opml/.test(urlOf(x)));
    const named = lists.find((x) => x !== raw);
    if (!named && !raw) return { ok: false, canEject, err: cdError("No CD in drive") };
    const read = async (x) => ((await LMS.cdItems(x.params.item_id)).item_loop || []).filter((t) => t.type === "audio").map(cdTrack);
    // 带曲名的那一项要再向曲名服务器取一次曲目；取不到（断网、超时）就退回只有轨号的列表
    let tracks = [], gotNames = false;
    if (named) { try { tracks = await read(named); gotNames = tracks.length > 0; } catch (_) { /* 退回轨号列表 */ } }
    if (!tracks.length && raw) { tracks = await read(raw); if (named) nodb = true; }
    if (!tracks.length) return { ok: false, canEject, err: cdError("No CD in drive") };
    return { ok: true, tracks, named: gotNames, canEject, nodb };
  }

  /* 封面：插件不给封面。用每轨起点拼出光盘目录，到 MusicBrainz 查这张盘，再从 Cover Art Archive 取正面图。
     同一份目录可能对上几张不同的盘，所以只在专辑名对得上（或只有一个结果）时才用；查不到、连不上就显示光盘图标。
     结果按目录记在 localStorage，同一张盘不重复查 */
  async function cdCover(tracks, album) {
    const last = tracks[tracks.length - 1];
    if (!last || !last.len || !tracks[0].offset) return "";
    const toc = [1, tracks.length, last.offset + last.len, ...tracks.map((t) => t.offset)].join("+");
    const key = "daphile.cdcover." + toc;
    try { const c = localStorage.getItem(key); if (c !== null) return c; } catch (_) { /* 记不住就每次查 */ }
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
    let url = "";
    try {
      const res = await fetch(`https://musicbrainz.org/ws/2/discid/-?toc=${toc}&fmt=json&cdstubs=no`, { signal: ctl.signal });
      if (!res.ok) return "";
      const rel = ((await res.json()).releases || []).filter((x) => x["cover-art-archive"] && x["cover-art-archive"].front);
      const norm = (s) => String(s || "").toLowerCase().replace(/[\s\p{P}]/gu, "");
      const hit = rel.find((x) => album && norm(x.title) === norm(album)) || (rel.length === 1 && !album ? rel[0] : null);
      if (hit) url = `https://coverartarchive.org/release/${hit.id}/front-500`;
    } catch (_) { return ""; } finally { clearTimeout(tm); }
    try { localStorage.setItem(key, url); } catch (_) { /* 同上 */ }
    return url;
  }

  /* CD 页：标准专辑页样式 */
  const DISC = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 6.2a5.8 5.8 0 0 1 5.8 5.8M6.2 12a5.8 5.8 0 0 0 5.8 5.8"/></svg>`;
  const EJECT = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.6 13.4 9H2.6z" fill="currentColor"/><path d="M2.8 12.4h10.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  /* 窗口右上角的两个按键（管的是光驱，不属于哪张专辑）：重新读取、弹出。
     弹出：检测到 CD 机 → 黑色实心可点；没检测到 → 灰色不可点，字样换成「无 CD 机」。busy：读盘或仓门在动时两个都先不让点 */
  const cdTools = (drive, busy) => {
    const box = document.getElementById("cd-tools");
    box.innerHTML = `<button class="pill pill-line" data-cdreload ${busy ? "disabled" : ""}>重新读取</button>
      <button class="pill cd-eject${drive === false ? " none" : ""}" data-cdeject ${busy || drive === false ? "disabled" : ""}>${EJECT}${drive === false ? "无 CD 机" : "弹出"}</button>`;
    box.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled || !current || current.view !== "cd") return;
      if (b.hasAttribute("data-cdreload")) { cdKeep = null; go("cd"); } else cdEject();
    };
  };
  const cdMsg = (title, tip, spin) => `<div class="empty cd-msg"><span class="cd-big${spin ? " spin" : ""}">${DISC}</span>${title ? `<b>${esc(title)}</b>` : ""}${tip ? `<span>${esc(tip)}</span>` : ""}</div>`;
  const cdKey = (url) => { const m = /^cdplay:\/\/(\d+)\?.*?Offsets=(\d+)/.exec(url || ""); return m ? m[1] + "@" + m[2] : ""; };
  /* CD 页。读盘 → 显示；没有光盘（或仓门开着、正在读盘、光驱忙）时隔一秒再看一次，放进新光盘就自动读出来。
     只在 CD 页开着、网页在前台时才看；光驱里没盘时这一问只查状态，不会让光驱转 */
  let cdSeq = 0, cdTimer = 0, cdNow = null;
  /* 暂存：读出来的这张 CD 记在 cdKeep 里，再打开 CD 页直接用它，不再让光驱读盘。
     只在三种时候丢掉重读：按「弹出」、按「重新读取」、整个网页重新打开 */
  let cdKeep = null;
  const cdMine = (seq) => seq === cdSeq && current && current.view === "cd";
  /* 光驱在不在：读到「打不开光驱」就是没接，其余情况都算接着。记在本机，并通知外面
     （侧栏「CD播放器」的图标：没接 CD 机时变灰）。true / false / null（还不知道） */
  let cdDrive = null;
  const cdDriveHooks = [];
  const cdSetDrive = (has) => {
    if (has === cdDrive) return;
    cdDrive = has;
    try { localStorage.setItem("daphile.cddrive", has ? "1" : "0"); } catch (_) { /* 记不住也不影响 */ }
    cdDriveHooks.forEach((f) => { try { f(has); } catch (_) { /* 忽略 */ } });
  };
  /* 打开网页时查一次光驱在不在（只发一次查询）。上次记着「接着光驱」时外面不会调用它：
     光驱里有盘的话这一问会让光驱读盘，等用户点开 CD 页时自然会知道 */
  async function cdProbe() {
    let r;
    try { r = await LMS.cdItems(); } catch (_) { return; }
    cdSetDrive(!(r.networkerror && cdError(r.networkerror)[0] === "nodrive"));
  }
  const cdLoad = async () => {
    try { return await cdRead(); } catch (e) { return { ok: false, err: ["fail", "读取 CD 失败", "与 Daphile 的连接出了问题：" + e.message] }; }
  };
  const cdSame = (a, b) => !!a && !!b && a.ok === b.ok && (a.ok
    ? a.named === b.named && a.nodb === b.nodb && a.tracks.length === b.tracks.length && a.tracks[0].url === b.tracks[0].url
    : a.err[1] === b.err[1]);
  /* 等待中的几种状态：empty 没盘或仓门开着、reading 正在读盘、busy 光驱被占用。这几种都接着查，其余的停下来等人处理 */
  const cdWaits = (d) => !d.ok && (d.err[0] === "empty" || d.err[0] === "busy" || d.err[0] === "reading");
  const READING = { ok: false, err: ["reading", "正在读盘...", ""] };
  /* 入仓后分两段：先是光驱认盘（这时插件一问就回「没准备好」）→「正在读盘...」；
     认好以后插件才去读目录、查曲名，这一问要好几秒才回 → 迟迟不回就是第二段，显示「正在获取CD信息...」 */
  const GETTING = { ok: false, err: ["reading", "正在获取CD信息...", ""] };
  /* 光驱刚收进去的头几十秒里，它还在转、在认盘，这时插件会报各种错（读不出、状态未知、读取失败），都不是真的。
     cdHold：在这个时刻之前，这类报错一律当作「正在读盘」接着等；过了时限还报错才显示出来。
     cdShut：按「弹出」关仓后的头几秒，仓门还没走到位，查到的「仓门开着」也当作「正在读盘」 */
  const CD_HOLD = 40000;
  let cdHold = 0, cdShut = 0, cdTok = 0;
  const cdSettle = (d) => {
    const now = Date.now();
    if (d.ok) { cdHold = cdShut = 0; return d; }
    const k = d.err[0];
    if (k === "reading") {   // 一直「没准备好」超过时限：不再转了，说实话
      if (!cdHold) cdHold = now + CD_HOLD;
      return now < cdHold ? d : { ok: false, err: ["unread", "读不出这张光盘", "光驱一直没有准备好。光盘可能放反了、太脏或有划痕；取出检查后再点右上角「重新读取」。"] };
    }
    if (k === "empty") { if (now < cdShut) return READING; cdHold = cdShut = 0; return d; }
    if (k === "nodb" || k === "nodisc" || d.err[3] === -1) return d;   // 这几种是确定的结果，不用等
    return now < cdHold ? READING : d;
  };
  /* 只画提示（光盘图标 + 文字），不安排下一次查询 */
  function cdPaint(d) {
    cdNow = d; cdKeep = null;
    const k = d.err[0];
    if (k !== "fail") cdSetDrive(k !== "nodrive");   // fail 可能是与 Daphile 的连接出了问题，光驱在不在还不知道
    const tip = k === "nodb" ? "光盘读到了，但连不上曲名服务器，轨号列表也没取到。请检查 Daphile 能不能上网，再点右上角「重新读取」。" : d.err[2];
    document.getElementById("pick-count").textContent = "";
    reset(cdMsg(d.err[1], tip, k === "reading" || k === "moving"));
    content().onclick = null;
  }
  /* 没盘、仓门开着、正在读盘时每秒查一次（这时插件只看一眼光驱状态，毫秒级回话，光驱不会转）。
     状态正常了插件才真去读盘，要好几秒才回话——所以这一问过了 0.7 秒还没回，就知道光驱已经收进去在读盘了，
     马上把页面换成转动的光盘 */
  function cdWatch(seq) {
    clearTimeout(cdTimer);
    const tok = ++cdTok;
    cdTimer = setTimeout(async () => {
      if (!cdMine(seq) || tok !== cdTok) return;
      if (document.hidden || !pickerOpen()) return cdWatch(seq);
      const was = cdNow;
      const slow = setTimeout(() => {
        if (!cdMine(seq) || tok !== cdTok || cdNow !== was || was === GETTING) return;
        if (was.err[0] !== "reading") cdHold = Date.now() + CD_HOLD;
        cdPaint(GETTING);
      }, 700);
      const raw = await cdLoad();
      clearTimeout(slow);
      if (!cdMine(seq) || tok !== cdTok) return;
      // 刚才还是「没盘 / 仓门开着」，现在变成别的报错：光驱刚收进去，开始计「正在读盘」的宽限
      if (was && !was.ok && was.err[0] === "empty" && !raw.ok && raw.err[0] !== "empty" && Date.now() > cdHold) cdHold = Date.now() + CD_HOLD;
      const d = cdSettle(raw);
      // 已经显示「正在获取CD信息」，这一问等了半天回来的是过渡性报错：不退回「正在读盘」，接着查
      if (cdNow === GETTING && d === READING && raw.err[0] !== "reading") return cdWatch(seq);
      if (cdSame(d, cdNow)) { cdNow = d; cdWatch(seq); } else cdShow(d, seq);
    }, cdNow && !cdNow.ok && cdNow.err[0] === "empty" ? 1000 : 2000);
  }
  async function cd() {
    const seq = ++cdSeq;
    clearTimeout(cdTimer); cdTok++; cdNow = null;
    setTitle("");
    if (cdKeep) return cdShow(cdKeep, seq);
    if (Date.now() > cdHold) cdHold = 0;
    cdTools(null, true);
    document.getElementById("pick-count").textContent = "";
    reset(cdMsg(READING.err[1], "", true));
    const slow = setTimeout(() => { if (cdMine(seq) && cdNow === null) reset(cdMsg(GETTING.err[1], "", true)); }, 700);
    const d = await cdLoad();
    clearTimeout(slow);
    if (cdMine(seq)) cdShow(cdSettle(d), seq);
  }
  function cdShow(d, seq) {
    cdNow = d;
    cdKeep = d.ok ? d : null;
    clearTimeout(cdTimer); cdTok++;
    const drive = d.ok || d.err[0] !== "nodrive";
    if (d.ok) cdSetDrive(true);   // 读不出的情况在 cdPaint 里记
    cdTools(drive, false);
    if (!d.ok) {
      cdPaint(d);
    } else {
      const t0 = d.tracks[0], total = d.tracks.reduce((s, t) => s + t.duration, 0);
      const album = d.named ? t0.album || "音乐 CD" : "音乐 CD";
      const note = d.nodb ? "连不上 CD 曲名服务器，先按轨号显示，CD 可以正常播放。请检查 Daphile 能不能上网，再点右上角「重新读取」。"
        : d.named ? "" : "曲名库里没有查到这张光盘，按轨号显示。";
      setCount(d.tracks.length);
      reset(`
        <div class="album-head">
          <div class="art cd-art${d.cover ? " has" : ""}" id="cd-art">${d.cover ? `<img src="${esc(d.cover)}" alt="">` : DISC}</div>
          <div style="min-width:0">
            <h2>${esc(album)}</h2>
            <div class="artist">${esc((d.named && t0.albumArtist) || "未知艺人")}</div>
            <div class="meta">${d.tracks.length} 首 · ${fmtTime(total)}</div>
            <div class="np-fmt"><span>CD</span><span>44.1 kHz</span><span>16 bit</span></div>
            <div class="actions cd-actions"><button class="pill pill-play" data-cdplay>${PLAY}播放</button><button class="pill pill-add" data-cdall>${PLUS}加入</button></div>
          </div>
        </div>
        ${note ? `<div class="cd-note">${esc(note)}</div>` : ""}
        <table class="tracks"><thead><tr><th class="num">#</th><th>标题</th><th class="dur">时长</th></tr></thead><tbody>
        ${d.tracks.map((t, i) => `<tr data-cd="${i}" data-cdkey="${esc(cdKey(t.url))}" data-title="${esc(d.named ? t.title : "第 " + t.num + " 轨")}">
          <td class="num">${t.num}</td><td class="ttl">${esc(d.named ? t.title : "第 " + t.num + " 轨")}</td>
          <td class="dur">${t.duration ? fmtTime(t.duration) : ""}</td></tr>`).join("")}</tbody></table>`);
      if (d.named && !d.cover) cdCover(d.tracks, t0.album).then((u) => {
        if (u) d.cover = u;
        const box = document.getElementById("cd-art");
        const id = /[?&]CDDBDiscid=([0-9a-f]+)/i.exec(d.tracks[0].url);   // 按光盘编号再记一份，播放条和「正在播放」取用（app.js 的 cdArt）
        if (u && id) { try { localStorage.setItem("daphile.cdcover.id." + id[1], u); } catch (_) { /* 记不住就只显示「CD」字样 */ } }
        if (u && box && cdMine(seq) && cdNow === d) { const img = new Image(); img.onload = () => { if (box.isConnected) { box.innerHTML = ""; box.appendChild(img); box.classList.add("has"); } }; img.alt = ""; img.src = u; }
      });
      markRows(S.cur);
    }
    const ttl = (i) => { const t = d.tracks[i]; return d.named ? t.title : `CD 第 ${t.num} 轨`; };
    content().onclick = (e) => {
      if (!d.ok) return;
      /* 「播放」：CD 没有能整张载入的编号，只能清空当前播放 → 逐轨加入 → 从第一首开始放（先问，和专辑页一样） */
      const pb = e.target.closest("[data-cdplay]");
      if (pb) return playNow(pb, d.named ? d.tracks[0].album || "音乐 CD" : "音乐 CD", "这张光盘", async () => {
        await LMS.clear();
        for (let i = 0; i < d.tracks.length; i++) await LMS.cdAdd(d.tracks[i].url, ttl(i));
        await LMS.jump(0);
      });
      const all = e.target.closest("[data-cdall]");
      if (all) return addOnce(all, async () => {
        for (let i = 0; i < d.tracks.length; i++) await LMS.cdAdd(d.tracks[i].url, ttl(i));
        toast(`已把整张 CD（${d.tracks.length} 首）加到当前播放末尾`);
      });
      const row = e.target.closest("tr[data-cd]");
      if (row) addRow(row, () => LMS.cdAdd(d.tracks[row.dataset.cd].url, ttl(row.dataset.cd)), row.dataset.title);
    };
    if (cdWaits(d)) cdWatch(seq);
  }
  /* 弹出：仓门关着就打开，开着就关上。按下后马上清掉页面上这张 CD 的信息。
     出仓：只转光盘图标、不出字，查到仓门确实开了才显示「请放入音乐CD」。
     入仓：马上显示转动的光盘 +「正在读盘...」，一直到读出光盘（或确定读不出）为止。
     正在放 CD 时先问一句并停止播放（光驱还在读盘时不能开仓）；放的是曲库里的歌则不受影响 */
  let cdBusy = false;
  async function cdEject() {
    if (cdBusy) return;
    const seq = cdSeq, before = cdNow;
    const cur = S.cur, wasCd = !!(cur && /^cdplay:/.test(cur.url || "")) && !!S.st && S.st.mode !== "stop";
    if (wasCd && !await ask({ title: "先停止播放 CD？", msg: "光驱正在放这张 CD，要先停下来才能打开仓门。", ok: "停止并弹出" })) return;
    if (!cdMine(seq)) return;
    cdBusy = true; cdTools(true, true);
    clearTimeout(cdTimer); cdTok++;
    try { await cdTray2(seq, before, wasCd); } finally { cdBusy = false; }
  }
  async function cdTray2(seq, before, wasCd) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const closing = !!before && !before.ok && before.err[0] === "empty" && before.err[3] === 2;   // 按之前仓门开着 → 这一下是关仓
    // 指令发出去之前就先把页面换掉，按下去马上有反应
    cdHold = cdShut = 0;
    cdPaint(closing ? READING : { ok: false, err: ["moving", "", ""] });
    let sent = false;
    try {
      if (wasCd) { await LMS.cdStop(); await wait(1200); }
      await LMS.cdTray(); sent = true;
    } catch (_) { /* 发不出去：下面改用插件的办法 */ }
    if (!cdMine(seq)) return;
    if (closing) {
      if (!sent) { toast("弹出指令发不出去，请按光驱上的按钮"); return cdShow(before, seq); }
      cdShut = Date.now() + 6000; cdHold = Date.now() + CD_HOLD;
      cdTools(true, false);
      return cdWatch(seq);
    }
    // 出仓：等仓门走出来，查到「仓门开着」为止；中途光驱报的各种错都不算数，接着转
    let d = sent ? null : before;
    const hadDisc = !!before && before.ok;
    for (let i = 0; sent && i < 7; i++) {
      await wait(i ? 1000 : 2500);
      // 按之前没读出光盘，这一问又迟迟不回：光驱其实是收进去在读盘了，先把「正在读盘」亮出来
      const slow = hadDisc ? 0 : setTimeout(() => { if (cdMine(seq) && cdNow && cdNow.err && cdNow.err[0] === "moving") { cdHold = Date.now() + CD_HOLD; cdPaint(GETTING); } }, 700);
      d = await cdLoad();
      clearTimeout(slow);
      if (!cdMine(seq)) return;
      if (d.err && (d.err[0] === "empty" || d.err[0] === "nodrive")) break;
      // 按之前就没读出光盘，按完却不是「没盘 / 仓门开着」：这一下其实是把仓门关上了（有的光驱分不清开和关），照入仓处理
      if (!hadDisc) { cdHold = Date.now() + CD_HOLD; cdTools(true, false); if (d.ok) return cdShow(d, seq); if (cdNow !== GETTING || d.err[0] === "reading") cdPaint(READING); return cdWatch(seq); }
      if (d.ok && i >= 1) break;
    }
    // 原来读得出光盘、按完还是同一张盘在里面：这条路没起作用（不是 Daphile 系统，或它的网页不让用）。
    // 改用 CDplayer 插件自带的退盘，它只会开、不会关
    if (before && before.ok && d && d.ok && cdSame(before, d)) {
      try { await LMS.cdEject(false); await wait(2500); d = await cdLoad(); }
      catch (e) { d = { ok: false, err: ["fail", "仓门没有动", "弹出指令没有起作用：" + e.message] }; }
      if (!cdMine(seq)) return;
      if (d.ok && cdSame(before, d)) toast("仓门没有动，请按光驱上的按钮");
    }
    if (!sent && !hadDisc) toast("弹出指令发不出去，请按光驱上的按钮");
    // 仓门走了这么久还没查到「仓门开着」：光驱还在忙，报的错先不算数，接着转、接着查
    if (sent && d && !d.ok && d.err[0] !== "empty") { cdHold = Date.now() + CD_HOLD; d = cdSettle(d); }
    cdShow(d || { ok: false, err: ["fail", "仓门没有动", "弹出指令发不出去，请按光驱上的按钮。"] }, seq);
  }

  const ROUTES = {
    cd: () => cd(),
    albums: (term) => albumGrid("", ["sort:album", ...(term ? ["search:" + term] : [])]),
    recent: () => albumGrid("", ["sort:new"]),
    album: (id) => albumDetail(id),
    artists: (term) => artists(term),
    artist: (a) => albumGrid(a.name, ["artist_id:" + a.id, "sort:yearalbum"]),
    songs: (term) => songs(term ? ["search:" + term] : []),
    folders: () => folders(null, ""),
    folder: (f) => folders(f.id, f.name, f.depth || 0, !!f.net),
    playlists: () => playlists(),
    playlist: (p) => playlistDetail(p),
    favorites: (f) => favorites(f),
    search: (term) => search(term),
    libhome: () => libHome(),
  };
  const TOP = new Set(["albums", "recent", "artists", "songs", "folders", "playlists", "favorites", "search", "cd", "libhome"]);
  /* ---------- 手机窄屏「资料库」Tab（12-03 第 5 步，照 wire2 ③）：分类首页 → 推入分类 → ‹ 资料库 返回 ----------
     栈底放一层 {view:"libhome"}，分类本身算第 0 层：顶部「‹ 资料库」负责回首页，详情标题行的 ‹ 仍只管分类里面的层级 */
  const isNarrow = () => matchMedia("(max-width: 500px)").matches;
  // 资料库 Tab 和搜索 Tab（12-03 第 6 步③）共用推入 / 推出动画和左边缘右滑返回
  const inLib = () => isNarrow() && ["lib", "search"].includes(document.getElementById("app").dataset.tab);
  // 分类里面往下走了几层；只在「资料库首页 → 分类顶层」时为 0（这时由顶部「‹ 资料库」返回）
  const libTop = () => stack.length === 1 && stack[0].view === "libhome" && !!current && TOP.has(current.view);
  const depth = () => libTop() ? 0 : stack.length;
  const LIB_CATS = ["artists", "albums", "songs", "folders"];   // 「最近添加」在下面有封面横排，列表里不再重复（12-03 用户要求）
  function libHome() {
    const ico = (v) => { const i = document.querySelector(`.nav-item[data-view=${v}] .ico`); return i ? i.outerHTML : ""; };
    reset(`<div class="lib-home">
      <div class="lib-rows">${LIB_CATS.map((v) => `<button class="lib-row" data-cat="${v}">${ico(v)}<span>${esc(CAT[v])}</span><i aria-hidden="true">›</i></button>`).join("")}</div>
      <button class="lib-sec" data-cat="recent">最近添加<i aria-hidden="true">›</i></button>
      <div class="lib-recent" id="lib-recent"></div></div>`);
    setTitle("");
    const box = document.getElementById("lib-recent");
    const fmts = cardFmts();
    let dead = false;
    pager = { stop: () => { dead = true; fmts.stop(); } };
    LMS.albums(0, 10, ["sort:new"]).then((r) => {
      if (dead || !box.isConnected) return;
      box.innerHTML = (r.albums_loop || []).map((a) => `
        <button class="card" data-album="${a.id}">
          ${a.artwork_track_id ? art(a.artwork_track_id) : `<div class="art fmt-ph" data-fmtalbum="${a.id}"></div>`}
          <div class="t1">${esc(a.album)}</div><div class="t2">${esc(a.artist || "")}</div>
        </button>`).join("") || empty("没有内容");
      fmts.watch(box);
    }).catch(() => { if (!dead) box.innerHTML = empty("加载失败"); });
    content().onclick = (e) => {
      const c = e.target.closest("[data-cat]");
      if (c) return libPush(c.dataset.cat);
      const a = e.target.closest("[data-album]");
      if (a) open("album", a.dataset.album);
    };
  }
  /* 推入 / 推出动画：新页面从右侧（推入）或左侧（推出）滑到位，曲线同 Tab 胶囊；减弱动态效果只淡入 150ms */
  function libAnim(dir, fromX) {
    if (!inLib()) return;
    const els = [document.querySelector("#picker > .picker-head"), document.querySelector("#picker > .picker-cols")];
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const w = document.getElementById("picker").offsetWidth;
    const x0 = fromX != null ? fromX : dir > 0 ? w * 0.4 : -w * 0.25;
    els.forEach((el) => {
      if (!el) return;
      el.getAnimations().forEach((a) => a.cancel());
      el.style.transform = "";
      el.animate(still ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ transform: `translateX(${x0}px)`, opacity: fromX != null ? 1 : 0.2 }, { transform: "none", opacity: 1 }],
      { duration: still ? 150 : 380, easing: still ? "ease-out" : "cubic-bezier(.32, .72, 0, 1)" });
    });
    // 动画期间 .picker-cols 带 transform，会成为 head-up 标题行（absolute）的定位基准，标题行会掉到列表上；加临时 class 抵消（12-03 文件夹进入重叠）
    const pk = document.getElementById("picker"), tok = (libAnim.tok = (libAnim.tok || 0) + 1);
    pk.classList.add("lib-moving");
    Promise.all(els.flatMap((el) => (el ? el.getAnimations() : [])).map((an) => an.finished)).catch(() => {}).then(() => { if (libAnim.tok === tok) pk.classList.remove("lib-moving"); });
  }
  function libPush(cat) {
    if (locked) return lockedMsg();
    stack.length = 0;
    stack.push({ view: "libhome" });
    artMemo = null;
    rootView = cat;
    document.getElementById("filter").value = "";
    go(cat);
    libAnim(1);
  }
  /* 返回一层：分类里先回上一层，到了分类顶层再回资料库首页；fromX：左边缘右滑松手时页面已移到的位置 */
  function goBack(fromX) {
    const prev = stack.pop();
    if (!prev) return false;
    go(prev.view, prev.arg);
    libAnim(-1, fromX);
    return true;
  }
  /* 记住资料库里的位置：离开资料库 Tab 时记下栈、当前页和滚动位置，回来时原样恢复（刷新网页后从首页开始） */
  let libMemo = null;
  function libSave() {
    if (!current || !pickerOpen()) return;
    libMemo = { stack: stack.map((x) => ({ ...x })), cur: { ...current }, root: rootView, top: content().scrollTop };
  }
  async function libEnter() {
    const m = libMemo; libMemo = null;
    if (!m || m.cur.view === "libhome") return root("libhome");
    showPicker(true);
    stack.length = 0; stack.push(...m.stack);
    rootView = m.root;
    document.getElementById("filter").value = "";
    if (!TOP.has(m.cur.view)) setCols(m.root);
    await go(m.cur.view, m.cur.arg);
    if (current && current.view === m.cur.view && m.top) {
      if (pager && pager.fill) await pager.fill(Math.ceil(m.top / 50) + 12);
      content().scrollTop = m.top;
    }
  }

  /* 手机窄屏「搜索」Tab（12-03 第 6 步③）：用同一个选曲窗口跑全库搜索（search 视图），顶部只留加长的搜索框。
     离开时记下搜索词、走到哪一层、滚到哪；回来原样恢复（刷新网页后清空）。不记搜索历史（12-02 定） */
  let srchMemo = null;
  function srchSave() {
    if (!current || !pickerOpen() || rootView !== "search") return;
    srchMemo = { stack: stack.map((x) => ({ ...x })), cur: { ...current }, top: content().scrollTop, term: document.getElementById("filter").value };
  }
  async function srchEnter() {
    const m = srchMemo; srchMemo = null;
    root("search");
    if (!m || !m.term.trim()) return;
    const fb = document.getElementById("filter");
    fb.value = m.term;
    stack.length = 0; stack.push(...m.stack);
    await go(m.cur.view, m.cur.arg);
    if (current && current.view === m.cur.view && m.top) {
      if (pager && pager.fill) await pager.fill(Math.ceil(m.top / 50) + 12);
      content().scrollTop = m.top;
    }
  }
  let rootView = "albums";   // 从侧边栏打开的分类
  async function go(view, arg) {
    current = { view, arg };
    if (view === "libhome") rootView = "libhome";
    content().onclick = null;
    // 标题行右侧的按键（播放列表的「删除」「加入」「播放」），换页面时清掉
    const va = document.getElementById("view-act"); va.innerHTML = ""; va.onclick = null;
    document.getElementById("cd-tools").hidden = view !== "cd";                    // 右上角的「重新读取」「弹出」只在 CD 页出现
    document.getElementById("picker").classList.toggle("is-cd", view === "cd");
    const ft = document.getElementById("fav-tools");                                // 右上角的「删除」键：我的喜爱、播放列表、播放列表里的曲目
    ft.hidden = !["favorites", "playlists", "playlist"].includes(view); ft.innerHTML = ""; ft.onclick = null;
    // 进入某个播放列表：窗口顶部只留一行「‹ 列表名　删除 播放 加入　✕」（11-24 用户要求，不再有「播放列表」那一行）。
    // 「删除」挪进标题行、排在「播放」前面；离开时放回窗口顶部原位（查找框前面）
    const plHead = view === "playlist";
    if (plHead) va.before(ft); else document.getElementById("filter").before(ft);
    va.hidden = false;
    if (view !== "cd") clearTimeout(cdTimer);
    if (TOP.has(view)) setCols(view);   // 换分类时重设一栏/两栏；进入详情时左栏保持不动
    // 两栏里从详情再点进下一层（艺人 → 专辑，有返回栈）：左栏再缩到 1/5，专辑页占 4/5；返回到详情恢复 2/5
    else cols().classList.toggle("deep", stack.length > 0 && cols().classList.contains("detail"));
    document.getElementById("btn-back").hidden = !depth();
    document.getElementById("lib-back").hidden = !libTop();   // 分类顶层：顶部「‹ 资料库」
    // 文件夹里往下走时，「‹ 文件夹名」这一行上移，顶替窗口顶部的「文件夹 N 项」
    document.getElementById("picker").classList.toggle("head-up", (["folders", "artists"].includes(rootView) && depth() > 0) || plHead);
    document.getElementById("picker").classList.toggle("pl-head", plHead);
    document.getElementById("picker").classList.toggle("at-libhome", view === "libhome");   // 窄屏资料库首页：标题居中
    syncHead();
    try { await ROUTES[view](arg); } catch (e) { reset(empty("加载失败：" + e.message)); }
  }
  function open(view, arg) { if (current) stack.push(current); go(view, arg); libAnim(1); }
  /* 选曲窗口：从左侧分类打开；关闭时向左缩回边栏后面，动画结束再隐藏 */
  let closeTok = 0;          // 缩回途中又被打开时，作废这次缩回
  const pickerOpen = () => {
    const p = document.getElementById("picker");
    return !p.hidden && !p.classList.contains("closing");
  };
  /* swiped：手指向左滑动关闭，窗口从松手的位置接着滑出，不再从头播放缩回动画 */
  function showPicker(on, swiped) {
    const p = document.getElementById("picker");
    const app = document.getElementById("app");
    const main = document.getElementById("main");
    const clearDrag = () => { p.style.transform = p.style.transition = main.style.transition = ""; app.style.removeProperty("--pick-dx"); };
    if (on) {
      closeTok++;
      clearDrag();
      p.classList.remove("closing");
      p.hidden = false;
      app.classList.add("picker-open");
      return;
    }
    if (p.hidden) return;
    saveFolders();   // 在文件夹里关窗口：记下位置，短时间内再点「文件夹」回到这里
    // 窄屏：关窗口时 Tab 回主页（12-11）。playNow、closePicker 不经过 pickRelease，原来 Tab 会停在资料库 / 喜爱 / 搜索；滑动关闭由 pickRelease 自己处理
    const tab = app.dataset.tab;
    if (!swiped && isNarrow() && tabHome && (tab === "lib" || tab === "fav" || tab === "search")) {
      if (tab === "lib") libSave();
      if (tab === "search") srchSave();
      tabHome();
    }
    if (swiped) main.style.transition = "padding-left .18s ease-in";   // 和窗口滑出用同一条曲线，「当前播放」的左边一直贴着窗口右边线
    app.classList.remove("picker-open");   // 「当前播放」同时移回原位
    if (pager) { pager.stop(); pager = null; }
    if (listPager) { listPager.stop(); listPager = null; }
    current = null;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    const tok = ++closeTok;
    const done = () => { if (tok !== closeTok) return; p.classList.remove("closing"); p.hidden = true; clearDrag(); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    if (swiped) {
      p.style.transition = "transform .18s ease-in";
      p.style.transform = isNarrow() ? "translateX(100%)" : "translateX(-100%)";   // 窄屏往右滑出
      setTimeout(done, 200);
      return;
    }
    p.classList.add("closing");
    p.addEventListener("animationend", (e) => { if (e.target === p) done(); }, { once: true });
    setTimeout(done, 400);   // 兜底：动画事件没触发也能收起
  }
  /* 修复曲库（清空曲库重扫）期间整个资料库停用：选曲窗口收起，侧栏分类和专辑名链接点了只提示；CD 播放器照常。
     清库后所有曲目、专辑、文件夹的 id 都会换，开始和结束时都清掉按 id 记的缓存 */
  let locked = false;
  const lockedMsg = () => toast("正在修复曲库，资料库暂时不能使用，修复完会自动恢复");
  function setLocked(on) {
    on = !!on;
    if (on === locked) return;
    locked = on;
    document.getElementById("app").classList.toggle("lib-locked", on);
    libCache.clear(); fmtCache.clear(); peekCache.clear();
    libMemo = null; srchMemo = null;   // 资料库、搜索记的位置里有旧 id，作废
    if (on && pickerOpen() && rootView !== "cd") showPicker(false);
  }
  /* 从信息面板点专辑名：选曲窗口滑入，直接打开这首曲目所在的文件夹；返回键回到「文件夹」顶层 */
  async function openFolder(trackUrl) {
    if (locked) return lockedMsg();
    const dir = String(trackUrl).replace(/\/[^/]*$/, "");
    const r = await LMS.folderByUrl(dir).catch(() => ({}));
    const f = (r.folder_loop || [])[0];
    if (!f || f.type !== "folder" || !f.id) return toast("找不到这首曲目所在的文件夹");
    stack.length = 0;
    rootView = "folders";
    document.getElementById("filter").value = "";
    document.querySelectorAll(".nav-item").forEach((x) => x.classList.toggle("active", x.dataset.view === "folders"));
    showPicker(true);
    setCols("folders");
    stack.push({ view: "folders" });
    // depth 2：按专辑样式显示目录里的曲目；net 只影响前两层图标
    go("folder", { id: f.id, name: f.filename, depth: 2, net: /\/Network%20Drives\//i.test(dir) });
  }
  /* 文件夹：离开时记下走到哪一层、滚到哪（11-25 用户要求）。5 分钟内再点「文件夹」接着回到那里，超时才从头开始 */
  const foldKeep = () => (window.DT_FOLD_KEEP || 5 * 60) * 1000;   // 5 分钟；测试可用 window.DT_FOLD_KEEP（秒）改短
  let foldMemo = null;   // { stack, cur, top, at }
  function saveFolders() {
    if (rootView !== "folders" || !current || !pickerOpen()) return;
    foldMemo = { stack: stack.filter((x) => x.view !== "libhome").map((x) => ({ ...x })), cur: { ...current }, top: content().scrollTop, at: Date.now() };
  }
  async function restoreFolders() {
    const m = foldMemo; foldMemo = null;
    if (!m || Date.now() - m.at > foldKeep()) return false;
    stack.length = 0; stack.push(...m.stack);
    setCols("folders");   // 窗口顶部「文件夹」、单栏；go() 进的是子目录时不会再设
    await go(m.cur.view, m.cur.arg);
    if (current && current.view === m.cur.view) content().scrollTop = m.top;
    return true;
  }
  function root(view) {
    saveFolders();    // 从文件夹换到别的分类：记下位置
    stack.length = 0;
    artMemo = null;   // 从侧栏重新打开分类：艺人列表从头显示
    rootView = view;
    document.getElementById("filter").value = "";
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    showPicker(true);
    if (view === "folders") restoreFolders().then((ok) => { if (!ok) go(view); });
    else go(view);
  }

  /* 曲目行状态：正在播放的那首高亮；其余已在当前播放列表里的（只在选曲窗口）加 .queued，缩略图上打圆标（11-25 起不再变灰）。
     播放列表页（表格带 .gray-only）不高亮：在当前播放里的一律打圆标，正在播放的那首也一样（11-23 用户要求） */
  function markRows(cur) {
    const id = cur && String(cur.id);
    const inQ = new Set(((S.st && S.st.playlist_loop) || []).map((x) => String(x.id)));
    const grayOnly = (el) => !!el.closest(".gray-only");
    document.querySelectorAll(".tracks tr[data-id]").forEach((tr) => tr.classList.toggle("playing", tr.dataset.id === id && !grayOnly(tr)));
    document.querySelectorAll("#picker tr[data-id], #picker li[data-id]").forEach((el) =>
      el.classList.toggle("queued", (el.dataset.id !== id || grayOnly(el)) && inQ.has(el.dataset.id)));
    /* 我的喜爱（12-03 用户要求「已经添加的曲目没有标识」）：单曲行带 data-qid（喜爱找回的曲库编号），在当前播放里就打圆标，
       正在播放的那首也打；专辑行：这张在喜爱里的曲目全在当前播放里才打 */
    document.querySelectorAll("#picker li[data-qid]").forEach((el) => el.classList.toggle("queued", inQ.has(el.dataset.qid)));
    document.querySelectorAll("#picker li[data-alb]").forEach((li) => {
      const ks = [...document.querySelectorAll(`#picker li[data-kids="${CSS.escape(li.dataset.alb)}"] li[data-kid]`)];
      li.classList.toggle("queued", ks.length > 0 && ks.every((k) => k.dataset.qid && inQ.has(k.dataset.qid)));
    });
    // CD 页的曲目没有曲库 id，按「轨号@起点」对：同一张盘的同一轨才算
    const rows = document.querySelectorAll("#picker tr[data-cdkey]");
    if (!rows.length) return;
    const ck = cdKey(cur && cur.url);
    const cdQ = new Set(((S.st && S.st.playlist_loop) || []).map((x) => cdKey(x.url)).filter(Boolean));
    rows.forEach((tr) => {
      tr.classList.toggle("playing", !!ck && tr.dataset.cdkey === ck);
      tr.classList.toggle("queued", tr.dataset.cdkey !== ck && cdQ.has(tr.dataset.cdkey));
    });
  }

  /* ---------- 分隔条：拖动调节选曲窗口宽度（「当前播放」跟着让位），记在 localStorage，双击恢复默认 ---------- */
  const PW_KEY = "daphile.pickerW";
  const PW_MIN = 340, MAIN_MIN = 300;   // 与 style.css 里 --pw 的 clamp 保持一致
  function setPW(px) {
    const st = document.documentElement.style;
    if (px) st.setProperty("--picker-w", Math.round(px) + "px"); else st.removeProperty("--picker-w");
  }
  function bindResize() {
    try { const v = Number(localStorage.getItem(PW_KEY)); if (v > 0) setPW(v); } catch (e) { /* 无存储时用默认宽度 */ }
    const h = document.getElementById("picker-resize");
    const picker = document.getElementById("picker");
    const app = document.getElementById("app");
    h.addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      app.classList.add("resizing");
      const left = picker.getBoundingClientRect().left;
      const max = innerWidth - left - MAIN_MIN;
      let w = picker.getBoundingClientRect().width;
      const move = (ev) => { w = Math.min(max, Math.max(PW_MIN, ev.clientX - left)); setPW(w); };
      const up = () => {
        h.removeEventListener("pointermove", move);
        h.removeEventListener("pointerup", up);
        h.removeEventListener("pointercancel", up);
        app.classList.remove("resizing");
        try { localStorage.setItem(PW_KEY, String(Math.round(w))); } catch (err) { /* 记不住也不影响使用 */ }
      };
      h.addEventListener("pointermove", move);
      h.addEventListener("pointerup", up);
      h.addEventListener("pointercancel", up);
    });
    h.addEventListener("dblclick", () => {
      setPW(0);
      try { localStorage.removeItem(PW_KEY); } catch (err) { /* 忽略 */ }
    });
  }

  /* ---------- 两栏分隔线（艺人 / 播放列表）----------
     三种状态：浏览（左栏 3/5）→ 选中条目看详情（2/5）→ 详情里点进专辑（1/5，专辑页占 4/5）。
     拖动：调整当前状态下左栏的占比，三种状态各记各的，存在 localStorage；双击恢复当前状态的默认值。
     滑动左栏（手指竖向滑动、鼠标滚轮、拖滚动条）表示还要接着选：左栏重新变宽回浏览状态 */
  const SPLIT_KEY = "daphile.split";
  const SPLIT_DEF = { b: 0.6, d: 0.4, a: 0.2 };
  const SPLIT_MIN = 140;                 // 每栏至少 140px，与 style.css 一致
  let split = { ...SPLIT_DEF };
  function applySplit() {
    const st = document.documentElement.style;
    st.setProperty("--split-b", String(split.b));
    st.setProperty("--split-d", String(split.d));
    st.setProperty("--split-a", String(split.a));
  }
  /* 三档左栏始终 浏览 ≥ 详情 ≥ 专辑：越往里点，右栏只会变宽、不会变窄。
     改了哪一档就以它为准：比上一档宽就顶到上一档为止，下一档比它宽就跟着收窄 */
  function orderSplit(k) {
    if (k !== "a") split.d = Math.min(split.d, split.b);
    split.a = Math.min(split.a, split.d);
  }
  const saveSplit = () => { try { localStorage.setItem(SPLIT_KEY, JSON.stringify(split)); } catch (_) { /* 记不住也不影响使用 */ } };
  function bindSplit() {
    try {
      const v = JSON.parse(localStorage.getItem(SPLIT_KEY) || "null");
      if (v && v.b > 0 && v.b < 1 && v.d > 0 && v.d < 1) split = { b: v.b, d: v.d, a: v.a > 0 && v.a < 1 ? v.a : SPLIT_DEF.a };
    } catch (_) { /* 用默认比例 */ }
    orderSplit("b");                     // 以前存下的比例若顺序不对（专辑档比详情档宽等），读进来就纠正
    applySplit();
    const h = document.getElementById("pick-split"), c = cols(), pl = pickList();
    const key = () => (c.classList.contains("deep") ? "a" : c.classList.contains("detail") ? "d" : "b");
    h.addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      c.classList.add("splitting");
      const r = c.getBoundingClientRect(), k = key();
      const lo = k === "a" ? Math.max(0.1, 80 / r.width) : Math.max(0.2, SPLIT_MIN / r.width);   // 专辑页状态左栏可窄到 80px
      const hi = Math.min(0.8, 1 - SPLIT_MIN / r.width);
      const move = (ev) => {
        if (lo >= hi) return;
        split[k] = Math.round(Math.min(hi, Math.max(lo, (ev.clientX - r.left) / r.width)) * 1000) / 1000;
        orderSplit(k);
        applySplit();
      };
      // 松手、取消或指针捕获丢失（任一先到）都结束拖动，不会卡在拖动状态
      const up = () => {
        h.removeEventListener("pointermove", move);
        ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => h.removeEventListener(t, up));
        window.removeEventListener("pointerup", up);
        c.classList.remove("splitting");
        saveSplit();
      };
      h.addEventListener("pointermove", move);
      ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => h.addEventListener(t, up));
      window.addEventListener("pointerup", up);
    });
    h.addEventListener("dblclick", () => { const k = key(); split[k] = SPLIT_DEF[k]; orderSplit(k); applySplit(); saveSplit(); });

    const expand = () => { if (c.classList.contains("detail")) setDetail(false); };
    // 手指：竖向滑动超过 10px 才算（点一下选艺人不算，横滑留给「左滑关闭窗口」）
    let tx = 0, ty = 0, moved = false;
    pl.addEventListener("touchstart", (e) => { const t = e.touches[0]; tx = t.clientX; ty = t.clientY; moved = false; }, { passive: true });
    pl.addEventListener("touchmove", (e) => {
      if (moved) return;
      const t = e.touches[0], dx = t.clientX - tx, dy = t.clientY - ty;
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { moved = true; expand(); }
    }, { passive: true });
    // 滚轮 / 触控板：只认点选之后新开始的一串滚动；点选前那一下的触控板惯性滚动不算，否则刚缩回去又弹开
    let wStart = 0, wLast = -1e9;
    pl.addEventListener("wheel", (e) => {
      const now = performance.now();
      if (now - wLast > 200) wStart = now;
      wLast = now;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && wStart > pickedAt) expand();
    }, { passive: true });
    // 鼠标按在左栏滚动条上
    pl.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.target === pl && e.offsetX >= pl.clientWidth) expand();
    });
  }

  /* ---------- 向左滑动关闭选曲窗口：窗口跟着手指左移，拉过窗口宽度 1/4（或快速一甩）松手即关闭，不够就弹回 ----------
     分隔条、输入框上不接管；竖向移动留给列表滚动 */
  /* 选曲窗口跟手左移（x ≤ 0） */
  let pd = null;
  /* 「当前播放」跟着窗口右边线走：窗口左移多少（x ≤ 0），主区左边让出的宽度就少多少（style.css 的 --pick-dx） */
  const mainFollow = (x, trans) => {
    document.getElementById("main").style.transition = trans;
    const st = document.getElementById("app").style;
    if (x) st.setProperty("--pick-dx", x + "px"); else st.removeProperty("--pick-dx");
  };
  function pickDrag(x, t) {
    const p = document.getElementById("picker");
    x = Math.max(-p.offsetWidth, Math.min(x, p.offsetWidth));   // 最多拉出整个窗口宽度（窄屏往右，宽屏往左）
    if (!pd) { pd = { x: 0, t: 0, v: 0 }; p.style.transition = "none"; }
    if (pd.t) pd.v = (x - pd.x) / Math.max(8, t - pd.t);        // 速度 px/ms，负数是向左
    pd.x = x; pd.t = t;
    p.style.transform = `translateX(${x}px)`;
    mainFollow(x, "none");
  }
  let tabHome = null;        // 窄屏：切回「主页」Tab（Tab 栏建好后赋值）
  /* 松手：拉过窗口宽度 1/4（或快速一甩）就关闭，不够就弹回；返回是否关闭 */
  function pickRelease(ok) {
    const p = document.getElementById("picker");
    if (!pd) return false;
    const { x, v } = pd;
    pd = null;
    const s = isNarrow() ? 1 : -1;                              // 窄屏往右滑回主页（12-03 用户要求），宽屏往左收起
    if (ok && (s * x > p.offsetWidth / 4 || (s * v > 0.6 && s * x > 30))) {
      const t = document.getElementById("app").dataset.tab;
      if (isNarrow() && t === "lib") libSave();                // 窄屏资料库被滑走：记下位置，Tab 回到主页（12-03 用户要求）
      if (isNarrow() && t === "search") srchSave();            // 搜索页同样
      showPicker(false, true);
      if (isNarrow() && (t === "lib" || t === "fav" || t === "search") && tabHome) tabHome();
      return true;
    }
    p.style.transition = "transform .2s ease";
    p.style.transform = "";
    mainFollow(0, "padding-left .2s ease");                     // 弹回：「当前播放」跟着一起回去
    setTimeout(() => { if (!p.style.transform) { p.style.transition = ""; if (!pd) document.getElementById("main").style.transition = ""; } }, 220);
    return false;
  }

  function bindSwipeClose() {
    const p = document.getElementById("picker");
    const START = 12;
    let g = null;
    p.addEventListener("pointerdown", (e) => {
      g = null;
      if (e.button > 0 || !pickerOpen()) return;
      if (e.target.closest("#picker-resize, #pick-split, input, textarea, select, .lib-recent")) return;   // 最近添加横排：横向是滚动
      if (inLib() && stack.length && e.clientX <= 24) return;   // 窄屏资料库左边缘：留给右滑返回
      g = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
    });
    p.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.on) {
        if (Math.abs(dy) > START) { g = null; return; }            // 竖向：是滚动
        const s = isNarrow() ? 1 : -1;                              // 窄屏：从左往右滑回主页（12-03 用户要求）；宽屏：向左收起
        if (s * dx < START || s * dx < Math.abs(dy) * 1.5) return;  // 还没确定是这个方向的横滑
        g.on = true; g.s = s;
        try { p.setPointerCapture(g.id); } catch (_) { /* 忽略 */ }
      }
      e.preventDefault();
      pickDrag(g.s > 0 ? Math.max(0, dx - START) : Math.min(0, dx + START), e.timeStamp);   // 扣掉起步的 12px，窗口不会突然一跳
    });
    const end = (ok) => (e) => {
      if (!g || e.pointerId !== g.id) return;
      const { on } = g;
      g = null;
      if (!on) return;
      swallowClick(p);                                             // 松手的 click 不当成点按
      pickRelease(ok);
    };
    p.addEventListener("pointerup", end(true));
    p.addEventListener("pointercancel", end(false));
  }

  /* ---------- 窄屏资料库：从屏幕左边缘（24px 内）向右滑返回上一层 ----------
     页面跟手右移；松手时拉过 1/3 屏宽或快速一甩就返回，不够就弹回 */
  function bindEdgeBack() {
    const p = document.getElementById("picker");
    const EDGE = 24, START = 10;
    const parts = () => [p.querySelector(":scope > .picker-head"), p.querySelector(":scope > .picker-cols")];
    const place = (x, trans) => parts().forEach((el) => { if (el) { el.style.transition = trans; el.style.transform = x ? `translateX(${x}px)` : ""; } });
    let g = null;
    p.addEventListener("pointerdown", (e) => {
      g = null;
      if (e.button > 0 || !inLib() || !stack.length || e.clientX > EDGE) return;
      g = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, dx: 0, v: 0, t: 0 };
    });
    p.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.on) {
        if (Math.abs(dy) > START && Math.abs(dy) > dx) { g = null; return; }   // 竖向：是滚动
        if (dx < START) return;
        g.on = true;
        try { p.setPointerCapture(g.id); } catch (_) { /* 合成事件没有活动指针 */ }
      }
      e.preventDefault();
      const x = Math.max(0, dx - START);
      if (g.t) g.v = (x - g.dx) / Math.max(8, e.timeStamp - g.t);
      g.dx = x; g.t = e.timeStamp;
      place(x, "none");
    });
    const end = (ok) => (e) => {
      if (!g || e.pointerId !== g.id) return;
      const { on, dx, v } = g;
      g = null;
      if (!on) return;
      swallowClick(p);
      if (ok && (dx > p.offsetWidth / 3 || (v > 0.5 && dx > 30))) { place(0, "none"); goBack(); return; }
      place(0, "transform .25s cubic-bezier(.32, .72, 0, 1)");
      setTimeout(() => parts().forEach((el) => { if (el && !el.style.transform) el.style.transition = ""; }), 270);
    };
    p.addEventListener("pointerup", end(true));
    p.addEventListener("pointercancel", end(false));
  }

  function init() {
    bindResize();
    bindSplit();
    bindSwipeClose();
    bindEdgeBack();
    document.getElementById("sidebar").addEventListener("click", (e) => {
      const b = e.target.closest(".nav-item[data-view]");
      if (!b || !TOP.has(b.dataset.view)) return;
      if (locked && b.dataset.view !== "cd") return lockedMsg();
      // 再点一次当前已打开的分类：缩回选曲窗口；点别的分类：切换过去（右侧详情开着就随后收起，见 app.js S.pickerOpened）
      if (pickerOpen() && rootView === b.dataset.view) return showPicker(false);
      root(b.dataset.view);
      if (S.pickerOpened) S.pickerOpened();
    });
    /* 手机窄屏（≤500px）底部 Tab：主页=当前播放；我的喜爱；资料库（整页）；搜索（空白页）。
       4 个 Tab 同级：切换时先收起选曲窗口再按需打开。宽屏时 Tab 栏被 CSS 隐藏，这段不会被触发 */
    const tabbar = document.getElementById("tabbar");
    if (tabbar) {
      const narrow = matchMedia("(max-width: 500px)");
      /* Tab 切换动效（12-03，照 mobile-animation.md 录屏 3）：
         · 4 个 Tab 共用一块选中胶囊 #tab-pill，从旧位置滑到新位置；前沿先走、后沿跟上，途中被拉长，高度缩约 12%；
         · 其余图标让位（FLIP：先量旧位置，换类后量新位置，从差值滑回 0）；新选中项的文字在走完约一半后淡入；
         · 新页面内容淡入（旧页面直接收起 / 淡出）。动画中途再点：从胶囊当前所在位置接着走，不锁输入；
         · 系统「减弱动态效果」：胶囊直接到位，只留 150ms 淡入。 */
      const pill = document.getElementById("tab-pill");
      const still = matchMedia("(prefers-reduced-motion: reduce)");
      const EASE = "cubic-bezier(.32, .72, 0, 1)";
      let pillAnim = null;
      const pillBox = () => { const a = tabbar.querySelector(".tab-item.active"); return a ? { l: a.offsetLeft, w: a.offsetWidth } : null; };
      const placePill = () => {   // 不带动画直接放到选中项下面（初始化、窗口变化）
        if (pillAnim) return;
        const b = pillBox(); if (!b || !b.w) return;
        pill.style.left = b.l + "px"; pill.style.width = b.w + "px";
      };
      const fadeIn = (el) => {
        if (!el || el.hidden) return;
        el.animate([{ opacity: 0 }, { opacity: 1 }], still.matches
          ? { duration: 150, easing: "ease-out" }
          : { duration: 260, delay: 90, easing: "ease-out", fill: "backwards" });
      };
      const setTab = (t, anim) => {
        const items = [...tabbar.querySelectorAll(".tab-item")];
        const icoX = items.map((b) => b.querySelector(".ico").getBoundingClientRect().left);
        // 胶囊起点：动画中途被打断就从当前画面上的位置算起
        const tb = tabbar.getBoundingClientRect(), pr = pill.getBoundingClientRect();
        const from = { l: pr.left - tb.left, w: pr.width };
        const busy = !!pillAnim;
        if (pillAnim) { pillAnim.cancel(); pillAnim = null; }
        // 进主页时蓝点不跟着 Tab 变宽挪位（12-07）：变宽前量好位置，原地放一个替身 1 秒渐出（style.css .tab-dot-fade）
        const hn = t === "home" && items.find((b) => b.dataset.tab === "home" && b.classList.contains("has-new"));
        if (hn) {
          const r = hn.getBoundingClientRect(), g = document.createElement("i");
          tabbar.querySelector(".tab-dot-fade")?.remove();
          g.className = "tab-dot-fade";
          g.style.left = (r.left - tb.left + r.width / 2 + 6) + "px"; g.style.top = (r.top - tb.top + 10) + "px";
          g.addEventListener("animationend", () => g.remove());
          setTimeout(() => g.remove(), 1200);   // 减弱动态效果时没有 animationend
          tabbar.append(g);
        }
        items.forEach((b) => {
          const on = b.dataset.tab === t;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
          if (on && t === "home") b.classList.remove("has-new", "pop");   // 进主页：变动标记已看到（原位替身负责渐出）
        });
        document.getElementById("tab-search").hidden = true;   // 旧的空白页，搜索改用选曲窗口（12-03 第 6 步③）
        document.getElementById("app").dataset.tab = t;
        document.getElementById("picker").classList.toggle("fav-mode", t === "fav");   // 三段切换条只在喜爱 Tab 显示
        const to = pillBox();
        if (!anim || !to || !to.w || !narrow.matches) return placePill();
        pill.style.left = to.l + "px"; pill.style.width = to.w + "px";
        const content = t === "home" ? document.getElementById("main") : document.getElementById("picker");
        if (still.matches) return fadeIn(content);
        const dur = busy ? 360 : 440;
        // 胶囊：左右两条边分开走，前沿（运动方向那条）在一半时已走 85%，后沿只走 35% → 中途被拉长
        const L0 = from.l, R0 = from.l + from.w, L1 = to.l, R1 = to.l + to.w, right = L1 >= L0;
        const lead = 0.85, trail = 0.35;
        const Lm = L0 + (L1 - L0) * (right ? trail : lead), Rm = R0 + (R1 - R0) * (right ? lead : trail);
        pillAnim = pill.animate([
          { left: L0 + "px", width: from.w + "px", transform: "scaleY(1)" },
          { left: Lm + "px", width: (Rm - Lm) + "px", transform: "scaleY(.88)", offset: 0.5 },
          { left: L1 + "px", width: to.w + "px", transform: "scaleY(1)" },
        ], { duration: dur, easing: EASE });
        const me = pillAnim;
        me.onfinish = me.oncancel = () => { if (pillAnim === me) pillAnim = null; };
        // 图标让位：从旧位置滑到新位置
        items.forEach((b, i) => {
          const dx = icoX[i] - b.querySelector(".ico").getBoundingClientRect().left;
          if (Math.abs(dx) > 0.5) b.querySelector(".ico").animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: dur, easing: EASE });
        });
        // 新选中项的文字：走完约 45% 后淡入
        const sp = tabbar.querySelector(".tab-item.active > span");
        if (sp) sp.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], { duration: dur, easing: "ease-out" });
        fadeIn(content);
      };
      /* 「我的喜爱」三段切换（12-03 第 4 步）：喜爱列表 / 播放列表 / CD播放器，同一页内切换；每次进入 Tab 都在喜爱列表（12-03 改）。
         CD 段只在装了 CDplayer 插件时出现（app.js 查到后去掉 .no-cd）；没接光驱时灰字，点开显示原来的提示页 */
      tabHome = () => setTab("home", true);
      const seg = document.getElementById("fav-seg");
      const SEGS = ["favorites", "playlists", "cd"];   // 喜爱列表放第一段（12-03 用户要求）
      const segOk = (v) => SEGS.includes(v) && !(v === "cd" && seg.classList.contains("no-cd"));
      let segNow = "favorites";   // 当前段；每次进入喜爱 Tab 都回到喜爱列表（12-03 用户要求，不再记住上次的段）
      const segEff = () => segOk(segNow) ? segNow : "favorites";
      try { localStorage.removeItem("daphile.favseg"); } catch (_) { /* 旧版记下的段，清掉 */ }
      const segPaint = (anim) => {
        const vis = SEGS.filter((v) => v !== "cd" || !seg.classList.contains("no-cd"));
        const e = segEff();
        seg.classList.toggle("still", !anim || still.matches);   // 减弱动态效果：滑块直接到位
        seg.style.setProperty("--n", vis.length);
        seg.style.setProperty("--i", vis.indexOf(e));
        seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b.dataset.seg === e ? "true" : "false"));
      };
      const segOpen = (v, anim) => {
        segNow = v;
        segPaint(anim);
        root(segEff());
        if (S.pickerOpened) S.pickerOpened();
      };
      seg.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-seg]");
        if (!b) return;
        if (b.dataset.seg === segEff() && current && current.view === segEff()) return;   // 点已选中的段且就在这一段顶层：不动
        if (locked && b.dataset.seg !== "cd") return lockedMsg();
        if (S.closeMore) S.closeMore();
        segOpen(b.dataset.seg, true);
      });
      /* CD 插件查到后（app.js）调用：重排段数；正停在 CD 段而插件没了，换回喜爱列表 */
      S.segCd = (has) => {
        seg.classList.toggle("no-cd", !has);
        const was = current && current.view;
        segPaint(false);
        if (document.getElementById("app").dataset.tab === "fav" && pickerOpen() && SEGS.includes(was) && was !== segEff()) segOpen(segNow, false);
      };
      cdDriveHooks.push((d) => seg.classList.toggle("nodrv", d === false));
      if (cdDrive === false) seg.classList.add("nodrv");
      segPaint(false);
      if (window.ResizeObserver) new ResizeObserver(placePill).observe(tabbar);
      if (narrow.addEventListener) narrow.addEventListener("change", placePill); else narrow.addListener(placePill);
      placePill();
      tabbar.addEventListener("click", (e) => {
        const b = e.target.closest(".tab-item[data-tab]");
        if (!b) return;
        const t = b.dataset.tab;
        if (t === "lib" && locked) return lockedMsg();
        if (t === "fav" && locked && !segOk("cd")) return lockedMsg();   // 修复曲库期间只有 CD 段能用：有 CD 段就直接进 CD
        if (S.closeMore) S.closeMore();
        const wasLib = document.getElementById("app").dataset.tab === "lib";
        const wasSrch = document.getElementById("app").dataset.tab === "search";
        if (wasLib && t !== "lib") libSave();             // 离开资料库：记下走到哪一层、滚到哪
        if (wasSrch && t !== "search") srchSave();        // 离开搜索：记下搜索词和位置
        if (t === "search" && locked) return lockedMsg();
        if (t === "home") { if (pickerOpen()) showPicker(false); }
        else if (t === "search") {
          if (wasSrch && pickerOpen()) {                   // 再点一次「搜索」：在详情里就回到结果，在结果里就把光标放进搜索框
            if (stack.length) { const b = stack[0]; stack.length = 0; go(b.view, b.arg); libAnim(-1); }
            else document.getElementById("filter").focus();
          } else srchEnter();
          if (S.pickerOpened) S.pickerOpened();
        }
        else if (t === "fav") segOpen(locked ? "cd" : "favorites", false);   // 进入喜爱 Tab：总是喜爱列表（修复曲库期间进 CD）
        else {
          if (wasLib && pickerOpen()) {                    // 再点一次「资料库」：回到分类首页
            if (current && current.view !== "libhome") { libMemo = null; root("libhome"); libAnim(-1); }
          } else libEnter();
          if (S.pickerOpened) S.pickerOpened();
        }
        if (b.classList.contains("active") && t !== "fav" && t !== "lib") return;   // 点已选中的主页 / 搜索：不切 Tab
        setTab(t, true);
      });
      // 齿轮：窄屏放顶栏左上角，宽屏放回边栏底部（同一个节点，原有设置菜单的事件继续有效）
      const gear = document.getElementById("btn-set");
      const placeGear = () => {
        const host = narrow.matches ? document.querySelector(".topbar") : document.querySelector(".foot-left");
        if (gear && host && gear.parentNode !== host) host.prepend(gear);
        // 深浅开关：窄屏放进齿轮菜单「关机」一行的最右边（12-03 晚用户要求）；宽屏回到边栏底部齿轮右边
        const sw = document.getElementById("btn-theme"), offRow = document.getElementById("set-off-row");
        if (narrow.matches) { if (sw && offRow && sw.parentNode !== offRow) offRow.append(sw); }
        else if (gear && sw && gear.nextElementSibling !== sw) gear.after(sw);
        // 插件更新提示：窄屏侧栏隐藏，搬到齿轮菜单最下面、版本号下方（12-06 用户要求）；宽屏回到边栏底部最上面
        const upd = document.getElementById("upd-box"), pop = document.getElementById("set-pop"), foot = document.querySelector(".sidebar-foot");
        if (narrow.matches) { if (upd && pop && pop.lastElementChild !== upd) pop.append(upd); }
        else if (upd && foot && foot.firstElementChild !== upd) foot.prepend(upd);
      };
      if (narrow.addEventListener) narrow.addEventListener("change", placeGear); else narrow.addListener(placeGear);
      placeGear();
    }
    document.getElementById("btn-back").onclick = () => goBack();
    document.getElementById("lib-back").onclick = () => goBack();
    document.getElementById("filter").addEventListener("input", (e) => {
      clearTimeout(filterTimer);
      const term = e.target.value.trim();
      filterTimer = setTimeout(() => {
        stack.length = stack[0] && stack[0].view === "libhome" ? 1 : 0;   // 窄屏资料库：栈底的首页留着
        if (FIND.has(rootView)) go(rootView, term || undefined);    // 艺人 / 专辑 / 歌曲：只在本分类里查；清空回到全部
        else if (term) go("search", term);                          // 搜索页：全库搜索（一栏）
        else go(rootView);                                          // 清空：回到原来的分类
      }, 350);
    });
    document.getElementById("btn-pick-close").onclick = () => showPicker(false);
    // 默认不打开选曲窗口，主区只显示「当前播放」。
    // 调试：?open=albums 打开某个分类；?open=album:<id> 直接打开某张专辑
    const o = new URLSearchParams(location.search).get("open");
    if (o) {
      const [v, id] = o.split(":");
      if (v === "album" && id) { root("albums"); open("album", id); }
      else if (TOP.has(v)) root(v);
    }
  }

  /* 保存新播放列表后：如果窗口正开着「播放列表」，重新载入一览 */
  /* 播放条的心形改了喜爱：窗口正开着「我的喜爱」就重新载入（不在选择删除的途中才刷） */
  function favChanged() {
    const box = content().querySelector(".selecting");
    if (pickerOpen() && current && current.view === "favorites" && !box) go("favorites", current.arg);
  }
  function refreshPlaylists() {
    if (pickerOpen() && rootView === "playlists") { stack.length = 0; go("playlists"); }
  }

  /* 当前播放列表的「更新」也用同一套磁盘核对（app.js checkQueue） */
  return { init, markRows, refreshPlaylists, favChanged, openFolder, pickerOpen, closePicker: () => showPicker(false),
    checkFiles: favCheck, fileOf, extOf, libTracks, libWant, libPeek, libMerge, setLocked, isLocked: () => locked,
    cdProbe, onDrive: (f) => { cdDriveHooks.push(f); if (cdDrive !== null) f(cdDrive); } };
})();
