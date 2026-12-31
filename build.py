#!/usr/bin/env python3
"""Generate CEVTUOGRND — index, project pages, stats page.

Run:  python3 build.py
Data: data/projects.json + data/contributions.json
"""
from __future__ import annotations
import json, html, datetime as dt
from pathlib import Path

ROOT = Path(__file__).parent
DATA = json.loads((ROOT / "data/projects.json").read_text(encoding="utf-8"))
CONTRIB = json.loads((ROOT / "data/contributions.json").read_text(encoding="utf-8"))
PROJECTS = sorted(DATA["projects"], key=lambda p: p["date"], reverse=True)
SITE = DATA["site"]

# Repos and contribution data are refreshed by fetch_stats.py (live GitHub API).
# Do NOT hardcode dates or repo metadata here — that is what made stats.html freeze.
REPO_DATA = json.loads((ROOT / "data/repos.json").read_text(encoding="utf-8"))
# Private repos stay in the table like any other; their names are NOT decorated with "private".
REPOS = [
    (r["name"], r["lang"], r["stars"], r["release"], r["updated"])
    for r in REPO_DATA
]
REPO_PAGE_SIZE = 8

def _contrib_days() -> list[dict]:
    return [d for w in CONTRIB["weeks"] for d in w["contributionDays"]]

CONTRIB_FIRST = _contrib_days()[0]["date"]
CONTRIB_LAST = _contrib_days()[-1]["date"]
FETCHED_AT = CONTRIB.get("fetchedAt", "")
try:
    _ft = dt.datetime.strptime(FETCHED_AT, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    FETCHED_AT_BJ = _ft.astimezone(dt.timezone(dt.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")
except ValueError:
    FETCHED_AT_BJ = "—"

# Heatmap levels use quartiles of non-zero days (labels are relative: LESS → MORE).
# Fixed thresholds (<=2 / <=5 / <=9) collapsed every day into the darkest bucket once the
# daily counts grew to 100+.
def _heat_thresholds() -> tuple[int, int, int]:
    nz = sorted(d["contributionCount"] for d in _contrib_days() if d["contributionCount"] > 0)
    if not nz:
        return (1, 2, 3)
    q = lambda p: nz[min(len(nz) - 1, int(len(nz) * p))]
    t = (q(.25), q(.5), q(.75))
    if not (t[0] <= t[1] <= t[2]):
        t = tuple(sorted(t))
    return t

HEAT_T = _heat_thresholds()

STATUS_LABEL = {
    "released": "已发布",
    "beta": "内测",
    "internal": "内部",
}

def e(s: str) -> str:
    return html.escape(s, quote=True)

def esc_attr(s: str) -> str:
    return html.escape(s, quote=True)

def topbar(active: str = "") -> str:
    def cur(key: str) -> str:
        return ' aria-current="page"' if active == key else ""
    return f"""<header class="topbar">
  <div class="topbar__in">
    <nav class="topbar__side topbar__side--left" aria-label="Primary">
      <a href="/index.html"{cur("index")}>INDEX</a>
      <a href="/stats.html"{cur("stats")}>STATS</a>
    </nav>
    <a class="wordmark" href="/index.html" aria-label="CEVTUOGRND APPS home"><img src="/assets/favicon.png" alt="" aria-hidden="true"><span>CEVTUOGRND APPS</span></a>
    <nav class="topbar__side topbar__side--right" aria-label="Elsewhere">
      <a class="mobile-stats" href="/stats.html">STATS</a>
      <a href="https://github.com/cevtuocjw" target="_blank" rel="noopener">GITHUB ↗</a>
    </nav>
  </div>
</header>"""

def footer() -> str:
    return """<footer class="footer">
  <div>© 2026 CEVTUOGRND APPS</div>
  <div class="fine">apps.cevtuogrnd.com · 所有软件由 CEVTUO 独立构建</div>
  <div><a href="/index.html">APPS</a> &nbsp;·&nbsp; <a href="/stats.html">STATS</a> &nbsp;·&nbsp; <a href="/privacy.html">PRIVACY</a></div>
</footer>"""

def card(p: dict, i: int, small: bool = False) -> str:
    flag = ""
    date = p["date"]
    meta = f"{date} · {e(p['platform'])}"
    href = p.get("href") or f"p/{p['slug']}.html"
    return f"""<a class="card reveal" data-status="{p['status']}" href="{esc_attr(href)}" style="animation-delay:{min(i*55, 550)}ms">
  <div class="card__media">{flag}<img src="/{e(p['logo'])}" alt="{e(p['name'])} {'logo' if en else '标识'}" decoding="async"></div>
  <div class="card__body">
    <div class="card__name">{e(p['name'])}</div>
    <div class="card__cn">{e(p['cn'])}</div>
    <div class="card__meta">{meta}</div>
    <div class="card__status">{e(STATUS_LABEL[p['status']])}</div>
  </div>
</a>"""

def index_page() -> str:
    cards = "\n".join(card(p, i) for i, p in enumerate(PROJECTS))
    count = len(PROJECTS)
    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>CEVTUOGRND APPS — Apps &amp; Tools</title>
<meta name="description" content="{e(SITE.get('description', SITE['intro']))}"/>
<link rel="icon" href="/assets/favicon.png"/>
<meta property="og:title" content="CEVTUOGRND APPS — Apps &amp; Tools"/>
<meta property="og:description" content="{e(SITE.get('description', SITE['intro']))}"/>
<meta property="og:type" content="website"/>
<link rel="stylesheet" href="/assets/css/site.css"/>
</head>
<body>
{topbar("index")}
<main>
  <section class="hero">
    <p class="kicker">{e(SITE['tagline'])} · {e(SITE['year'])}</p>
    <img class="hero__mark" src="/assets/logos/cevtuogrnd-mark.png" alt="CEVTUOGRND APPS">
    <h1>{e(SITE['wordmark'])}<span>APPS</span></h1>
    <p class="hero__sig">{e(SITE['intro'])}</p>
  </section>
  <div class="rule"></div>
  <div class="section-head">
    <h2>PROJECTS</h2>
    <span>{count} ITEMS · SORTED BY DATE</span>
  </div>
  <div class="grid">
{cards}
  </div>
</main>
{footer()}
</body>
</html>
"""

def project_page(p: dict, next_p: dict | None) -> str:
    en = p.get("lang") == "en"
    L = dict(platform="Platform", version="Version", updated="Updated", status="Status",
             shot="screenshot", view="View screenshot", desc="Description") if en else dict(
             platform="平台", version="版本", updated="更新", status="状态", shot="界面截图", view="查看第", desc="界面截图")
    gallery_items = [g for g in p["gallery"]]
    stages = "".join(
        f'<button class="thumb" type="button" data-src="/{esc_attr(g)}" aria-current="{"true" if i==0 else "false"}" aria-label="{L["view"]} {i+1}"><img src="/{esc_attr(g)}" alt="" loading="lazy"></button>'
        for i, g in enumerate(gallery_items)
    )
    if len(gallery_items) <= 1:
        thumbs = ""
    else:
        thumbs = f'<div class="thumbs" role="group" aria-label="{'Screenshots' if en else '截图'}">{stages}</div>'
    feat = "".join(f"<li><b>{e(a)}</b><span>{e(b)}</span></li>" for a, b in p["features"])
    body = "".join(f"<p>{e(x)}</p>" for x in p["body"])

    links = p["links"]
    actions = []
    if links.get("download"):
        target = ' target="_blank" rel="noopener"' if links["download"].startswith("http") else ""
        actions.append(f'<a class="btn" href="{esc_attr(links["download"])}"{target}>{e(links["downloadLabel"])}</a>')
    else:
        actions.append(f'<span class="btn btn--off">{e(links["downloadLabel"])}</span>')
    if links.get("github"):
        actions.append(f'<a class="ghost" href="{esc_attr(links["github"])}" target="_blank" rel="noopener">{'GITHUB ↗' if en else 'GITHUB 源码 ↗'}</a>')
    if links.get("page") and links.get("page") != links.get("download"):
        page_label = links.get("pageLabel") or "项目介绍页 →"
        page_target = ' target="_blank" rel="noopener"' if links.get("pageNewTab") else ""
        actions.append(f'<a class="ghost" href="{esc_attr(links["page"])}"{page_target}>{e(page_label)}</a>')
    for extra in links.get("extra") or []:
        href = extra.get("href", "")
        target = ' target="_blank" rel="noopener"' if href.startswith("http") else ""
        actions.append(f'<a class="ghost" href="{esc_attr(href)}"{target}>{e(extra.get("label", "Open ↗"))}</a>')
    actions_html = "\n      ".join(actions)

    quick_links = []
    for item in p.get("topLinks") or []:
        href = item.get("href", "")
        target = ' target="_blank" rel="noopener"' if href.startswith("http") else ""
        cls = "primary" if item.get("primary") else ""
        quick_links.append(f'<a class="{cls}" href="{esc_attr(href)}"{target}>{e(item.get("label", "Open ↗"))}</a>')
    quick_html = f'<div class="quicklinks" role="group" aria-label="Links">{"".join(quick_links)}</div>' if quick_links else "" 

    note = f'<p class="note">{e(p["note"])}</p>' if p.get("note") else ""
    gallery_html = ""
    if len(gallery_items) > 1:
        figs = "".join(
            f'<figure><img src="/{esc_attr(g)}" alt="{e(p["name"])} 截图 {i+1}" loading="lazy"><figcaption>{e(p["name"])} · {i+1:02d}</figcaption></figure>'
            for i, g in enumerate(gallery_items)
        )
        gallery_html = f"""<section class="gallery">
  <h2>SCREENS</h2>
  <div class="gallery-grid">{figs}</div>
</section>"""

    next_html = ""
    if next_p:
        next_html = f"""<section class="next">
  <a href="/p/{next_p['slug']}.html">
    <span>NEXT PROJECT</span>
    <b>{e(next_p['name'])}</b>
    <i>{e(next_p['cn'])} →</i>
  </a>
</section>"""

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>{e(p['name'])} — CEVTUOGRND APPS</title>
<meta name="description" content="{e(p['tagline'])}"/>
<link rel="icon" href="/assets/favicon.png"/>
<meta property="og:title" content="{e(p['name'])} — CEVTUOGRND APPS"/>
<meta property="og:description" content="{e(p['tagline'])}"/>
<meta property="og:image" content="/{esc_attr(p['cover'])}"/>
<link rel="stylesheet" href="/assets/css/site.css"/>
</head>
<body>
{topbar("")}
<main class="detail">
  <div class="crumbs"><a href="/index.html">INDEX</a><span>/</span><span>{e(p['slug'])}</span></div>
  {quick_html}
  <div class="detail__grid">
    <div class="media">
      <div class="stage"><img id="stage" src="/{esc_attr(p['cover'])}" alt="{e(p['name'])} {L["shot"]}"></div>
      {thumbs}
    </div>
    <aside class="info">
      <img class="p-logo" src="/{esc_attr(p['logo'])}" alt="{e(p['name'])} {'logo' if en else '标识'}">
      <p class="p-cat">{e(p['category'])} · {p['date']}</p>
      <h1 class="p-title">{e(p['name'])}</h1>
      <p class="p-cn">{e(p['cn'])}</p>
      <p class="p-tagline">{e(p['tagline'])}</p>
      <div class="p-body">{body}</div>
      <ul class="p-features">{feat}</ul>
      <table class="p-meta">
        <tr><th>{L['platform']}</th><td>{e(p['platform'])}</td></tr>
        <tr><th>{L['version']}</th><td>{e(p['version'])}</td></tr>
        <tr><th>{L['updated']}</th><td>{p['date']}</td></tr>
        <tr><th>{L['status']}</th><td>{e(p['statusLabel'])}</td></tr>
      </table>
      <div class="p-actions">
      {actions_html}
      </div>
      {note}
    </aside>
  </div>
  {gallery_html}
  {next_html}
</main>
{footer()}
<script src="/assets/js/project.js" defer></script>
</body>
</html>
"""

def level(day: dict) -> int:
    c = day["contributionCount"]
    if c == 0:
        return 0
    t1, t2, t3 = HEAT_T
    if c <= t1:
        return 1
    if c <= t2:
        return 2
    if c <= t3:
        return 3
    return 4

def heatmap() -> str:
    weeks = CONTRIB["weeks"]
    # month labels: each span covers the weeks belonging to that month
    segs = []
    cur_month = None
    cur_label = ""
    start = 0
    for i, w in enumerate(weeks):
        d = dt.date.fromisoformat(w["contributionDays"][0]["date"])
        key = (d.year, d.month)
        if cur_month is None:
            cur_month, cur_label, start = key, d.strftime("%b").upper(), i
        elif key != cur_month:
            segs.append((cur_label, i - start))
            cur_month, cur_label, start = key, d.strftime("%b").upper(), i
    segs.append((cur_label, len(weeks) - start))
    # A partial first month narrower than 2 columns gets a placeholder (its label
    # would overflow into the next month's label and render as "DECJAN").
    label_cells = [
        f'<span style="grid-column:span {n}">{" " if (i == 0 and n < 2) else mon}</span>'
        for i, (mon, n) in enumerate(segs) if n > 0
    ]
    cells = []
    for w in weeks:
        for day in w["contributionDays"]:
            lv = level(day)
            attr = f' data-l{lv}' if lv else ""
            tip = f'{day["date"]} · {day["contributionCount"]} 次贡献'
            cells.append(f'<span class="heat__cell"{attr} data-tip="{tip}" title="{tip}"></span>')
    return f"""<div class="heat" role="img" aria-label="GitHub 贡献热力图，过去一年共 {CONTRIB['totalContributions']} 次贡献">
  <div class="heat__months">{''.join(label_cells)}</div>
  <div class="heat__grid">{''.join(cells)}</div>
  <div class="legend">LESS <i title="0 次"></i><i data-l1 title="1–{HEAT_T[0]} 次"></i><i data-l2 title="{HEAT_T[0]+1}–{HEAT_T[1]} 次"></i><i data-l3 title="{HEAT_T[1]+1}–{HEAT_T[2]} 次"></i><i data-l4 title="{HEAT_T[2]+1}+ 次"></i> MORE</div>
</div>"""

def metrics() -> dict:
    days = [dt.date.fromisoformat(d["date"]) for w in CONTRIB["weeks"] for d in w["contributionDays"]]
    counts = [d["contributionCount"] for w in CONTRIB["weeks"] for d in w["contributionDays"]]
    active = sum(1 for c in counts if c > 0)
    longest = cur = 0
    for c in counts:
        cur = cur + 1 if c > 0 else 0
        longest = max(longest, cur)
    # current streak: walk backwards from last day; today with 0 so far doesn't break a streak
    rev = list(reversed(counts))
    if days and days[-1] == dt.date.today() and rev and rev[0] == 0:
        rev = rev[1:]
    streak = 0
    for c in rev:
        if c > 0:
            streak += 1
        else:
            break
    # monthly totals last 12 months
    months = {}
    for day in (d for w in CONTRIB["weeks"] for d in w["contributionDays"]):
        key = day["date"][:7]
        months[key] = months.get(key, 0) + day["contributionCount"]
    keys = sorted(months)[-12:]
    best = max(range(len(counts)), key=lambda i: counts[i])
    return {
        "total": CONTRIB["totalContributions"],
        "active": active,
        "longest": longest,
        "streak": streak,
        "best_day": (days[best].isoformat(), counts[best]),
        "months": [(k, months[k]) for k in keys],
    }

STATS_JS = """
(function(){
  // Repo table pagination: all rows are in the DOM; JS shows one page at a time.
  var PAGE = __PAGE__;
  var rows = Array.prototype.slice.call(document.querySelectorAll('#repoRows tr'));
  var total = rows.length, pages = Math.max(1, Math.ceil(total / PAGE)), page = 1;
  var info = document.getElementById('pagerInfo'), nums = document.getElementById('pagerNums');
  var prev = document.querySelector('[data-page-prev]'), next = document.querySelector('[data-page-next]');
  function render(){
    rows.forEach(function(r, i){ r.style.display = (i >= (page-1)*PAGE && i < page*PAGE) ? '' : 'none'; });
    var from = total ? (page-1)*PAGE + 1 : 0, to = Math.min(total, page*PAGE);
    if (info) info.textContent = from + '–' + to + ' / ' + total + ' REPOS';
    if (nums) {
      nums.innerHTML = '';
      for (var p = 1; p <= pages; p++) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = p; b.className = 'pager__num' + (p === page ? ' is-active' : '');
        b.setAttribute('aria-label', 'Page ' + p);
        b.addEventListener('click', (function(n){ return function(){ page = n; render(); }; })(p));
        nums.appendChild(b);
      }
    }
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= pages;
  }
  if (prev) prev.addEventListener('click', function(){ if (page > 1) { page--; render(); } });
  if (next) next.addEventListener('click', function(){ if (page < pages) { page++; render(); } });
  if (total) render();

  // Freshness badge: fetchedAt older than 3h means the hourly sync stopped running.
  var stamp = document.getElementById('syncStamp');
  if (stamp) {
    var ts = Date.parse(stamp.getAttribute('data-ts'));
    if (!isNaN(ts)) {
      var h = (Date.now() - ts) / 3600000;
      if (h > 3) { stamp.classList.add('sync--stale'); stamp.textContent = stamp.textContent + ' · 同步延迟 ' + Math.round(h) + 'h'; }
    }
  }
})();
""".replace("__PAGE__", str(REPO_PAGE_SIZE))


STATUS_ACTIVE_DAYS = 30


def _repo_status(r: dict, today: dt.date) -> tuple[str, str]:
    """STATUS is derived from two GitHub facts, nothing hand-assigned:
    released = has a GitHub Release (latestRelease tag);
    active   = no release, pushed within STATUS_ACTIVE_DAYS;
    idle     = no release, last push older than STATUS_ACTIVE_DAYS."""
    if r.get("release") and r["release"] != "—":
        return "released", f"有 GitHub Release（{r['release']}）"
    try:
        d = dt.date.fromisoformat(r.get("updated", ""))
    except ValueError:
        return "idle", "无 Release，且没有推送记录"
    days = (today - d).days
    if days <= STATUS_ACTIVE_DAYS:
        return "active", f"无 Release；{days} 天内有推送"
    return "idle", f"无 Release；已 {days} 天未推送"


def _status_cell(r: dict, today: dt.date) -> str:
    st, why = _repo_status(r, today)
    cls = {"released": " pill--live", "active": "", "idle": " pill--idle"}[st]
    return f'<span class="pill{cls}" title="{e(why)}">{st}</span>'


def _stack_cell(r: dict) -> str:
    langs = [l for l in (r.get("langs") or []) if l.get("name")]
    if not langs:
        lang = r.get("lang") or "—"
        return e(lang)
    text = " · ".join(l["name"] for l in langs)
    tip = " · ".join(f"{l['name']} {l['pct']:g}%" for l in langs)
    return f'<span title="{e(tip)}">{e(text)}</span>'


def stats_page() -> str:
    m = metrics()
    maxm = max(v for _, v in m["months"]) or 1
    bars = "".join(
        f'<div class="bar" title="{k} · {v} 次"><i style="height:{max(2, round(v/maxm*150))}px"></i><span>{k[5:]}月</span><b>{v}</b></div>'
        for k, v in m["months"]
    )
    today = dt.date.today()
    rows = "".join(
        f'<tr><td>{e(r["name"])}</td><td>{_stack_cell(r)}</td><td>{e(r["release"])}</td>'
        f'<td>{e(r["updated"])}</td><td>{_status_cell(r, today)}</td></tr>'
        for r in REPO_DATA
    )
    # STACK MIX counts every language a repo contains (GitHub languages breakdown), not just the primary one.
    lang_counts: dict[str, int] = {}
    for r in REPO_DATA:
        names = [l["name"] for l in (r.get("langs") or []) if l.get("name")]
        if not names and r.get("lang") not in (None, "—"):
            names = [r["lang"]]
        for nm in names:
            lang_counts[nm] = lang_counts.get(nm, 0) + 1
    stack_max = max(lang_counts.values()) if lang_counts else 1
    stacks = "".join(
        f'<div class="stack"><span class="stack__name">{e(lang)}</span>'
        f'<div class="stack__track"><i style="width:{max(6, round(n / stack_max * 100))}%"></i></div>'
        f'<b>{n}</b></div>'
        for lang, n in sorted(lang_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    )
    n_private = sum(1 for r in REPO_DATA if r.get("private"))
    fetched_ts = FETCHED_AT or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>STATS — CEVTUOGRND APPS</title>
<meta name="description" content="GitHub 贡献热力图与项目看板。"/>
<link rel="icon" href="/assets/favicon.png"/>
<link rel="stylesheet" href="/assets/css/site.css"/>
</head>
<body>
{topbar("stats")}
<main class="stats">
  <h1>DASHBOARD</h1>

  <div class="metric-grid">
    <div class="metric"><b>{m['total']:,}</b><span>CONTRIBUTIONS · 过去一年</span></div>
    <div class="metric"><b>{m['active']}</b><span>ACTIVE DAYS</span></div>
    <div class="metric"><b>{m['longest']}</b><span>LONGEST STREAK · DAYS</span></div>
    <div class="metric"><b>{m['streak']}</b><span>CURRENT STREAK · DAYS</span></div>
  </div>

  <section class="panel">
    <div class="panel-head"><h2>CONTRIBUTION GRAPH</h2><span>{CONTRIB_FIRST} → {CONTRIB_LAST} · 最高单日 {m['best_day'][1]} 次（{m['best_day'][0]}）</span></div>
    {heatmap()}
  </section>

  <section class="panel">
    <div class="panel-head"><h2>BY MONTH</h2><span>LAST 12 MONTHS</span></div>
    <div class="bars">{bars}</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>STACK MIX</h2><span>{len(REPO_DATA)} REPOS · {len(lang_counts)} LANGUAGES · 按仓库包含的全部语言统计</span></div>
    <div class="stacks">{stacks}</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>REPOSITORIES</h2><span>{len(REPOS)} REPOS · 近 12 个月有推送</span></div>
    <div class="table-wrap">
      <table class="repo-table">
        <thead><tr><th>REPOSITORY</th><th>STACK</th><th>RELEASE</th><th>UPDATED</th><th>STATUS</th></tr></thead>
        <tbody id="repoRows">{rows}</tbody>
      </table>
    </div>
    <p class="repo-legend">STATUS 口径：RELEASED = 有 GitHub Release ｜ ACTIVE = 无 Release 且 30 天内有推送 ｜ IDLE = 无 Release 且超过 30 天未推送。STACK 列出仓库包含的全部语言（悬停看占比）。</p>
    <div class="pager" id="repoPager">
      <span class="pager__info" id="pagerInfo"></span>
      <div class="pager__btns">
        <button type="button" class="pager__nav" data-page-prev aria-label="上一页">← PREV</button>
        <span class="pager__nums" id="pagerNums"></span>
        <button type="button" class="pager__nav" data-page-next aria-label="下一页">NEXT →</button>
      </div>
    </div>
  </section>

</main>
{footer()}
<script>{STATS_JS}</script>
</body>
</html>
"""

CWC_CSS = """
:root{
  --paper:#f2eee4; --ink:#111110; --muted:#6f6a5f; --line:#d8d2c4; --card:#fbf8f0;
  --acc:#166b4f; --serif:"Songti SC","Noto Serif SC","Times New Roman",Georgia,serif;
  --sans:-apple-system,BlinkMacSystemFont,"Helvetica Neue","PingFang SC","Hiragino Sans GB",Arial,sans-serif;
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,monospace;
  --ease:cubic-bezier(.22,.61,.36,1);
}
*{box-sizing:border-box}
html{background:#0b0b0a}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.7 var(--sans);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
img{display:block;max-width:100%}
a{color:inherit;text-decoration:none}
button{font:inherit;color:inherit}
::selection{background:var(--ink);color:var(--paper)}
#page{--bg:#f2eee4;--fg:#111110;--muted:#6f6a5f;--line:#d8d2c4;--card:#fbf8f0;--acc:#166b4f;
  background:var(--bg);color:var(--fg);min-height:100vh;overflow-x:clip;
  transition:background .55s var(--ease),color .55s var(--ease)}
#page[data-theme="hero"]{--bg:#0b0b0a;--fg:#f2ede2;--muted:#a9a397;--line:#2b2a26;--card:#141412;--acc:#7fe0b0}
#page[data-theme="green"]{--bg:#0e3d2c;--fg:#f2ede2;--muted:#b7d2c4;--line:#2b5a47;--card:#124a36;--acc:#b7f5d3}
#page[data-theme="dark"]{--bg:#0b0b0a;--fg:#f2ede2;--muted:#a9a397;--line:#2b2a26;--card:#141412;--acc:#7fe0b0}
#page[data-theme="paper"]{--bg:#f2eee4;--fg:#111110;--muted:#6f6a5f;--line:#d8d2c4;--card:#fbf8f0;--acc:#166b4f}

.grain{position:fixed;inset:0;z-index:60;pointer-events:none;opacity:.05;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}

.kicker{font:10px/1.5 var(--mono);letter-spacing:.22em;text-transform:uppercase;color:var(--muted);margin:0}
.mono-link{font:10px/1.5 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted);
  border-bottom:1px solid var(--line);padding-bottom:2px;transition:color .2s,border-color .2s}
.mono-link:hover{color:var(--fg);border-color:var(--fg)}
.pill{display:inline-flex;align-items:center;justify-content:center;padding:11px 20px;border-radius:999px;
  background:var(--acc);color:var(--bg);border:1px solid var(--acc);
  font:11px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;
  transition:transform .2s var(--ease),filter .2s}
.pill:hover{transform:translateY(-1px);filter:brightness(1.06)}

/* hero */
.hero{position:relative;min-height:100svh;background:#0b0b0a;color:#f2ede2;
  --bg:#0b0b0a;--fg:#f2ede2;--muted:#a9a397;--line:#2b2a26;--card:#141412;--acc:#7fe0b0;
  padding:clamp(96px,13vh,150px) clamp(18px,4vw,48px) 46px;display:flex;flex-direction:column}
.nav{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-bottom:clamp(40px,8vh,90px)}
.brand{display:flex;align-items:center;gap:10px;font:11px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase}
.brand img{width:30px;height:30px;border-radius:8px}
.nav__links{display:flex;gap:22px;font:10px/1 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.nav__links a{transition:color .2s}
.nav__links a:hover,.nav__links a.active{color:var(--fg)}
.nav__cta{display:flex;align-items:center;gap:18px}
.hero__top{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}
.hero h1{font:400 clamp(62px,13.5vw,190px)/.86 var(--serif);letter-spacing:-.055em;margin:clamp(28px,6vh,70px) 0 0;max-width:9.6em}
.hero h1 em{font-style:normal;color:var(--acc)}
.hero__foot{display:flex;justify-content:space-between;align-items:flex-end;gap:34px;flex-wrap:wrap;margin-top:clamp(34px,7vh,80px)}
.lede{font:400 clamp(16px,1.55vw,20px)/1.6 var(--serif);max-width:27em;margin:0}
.hero__meta{display:flex;gap:18px;font:10px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.hero-shot{margin:clamp(34px,6vh,70px) 0 0;border:1px solid var(--line);background:var(--card);
  box-shadow:0 40px 90px rgba(0,0,0,.45);transform:perspective(1500px) rotateX(3deg) rotateY(-5deg);transform-origin:50% 100%}
.hero-shot img{width:100%}
.hero-shot figcaption{display:flex;justify-content:space-between;gap:20px;padding:10px 13px;border-top:1px solid var(--line);
  font:9.5px/1.5 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.scroll-hint{display:flex;align-items:center;gap:10px;margin-top:26px;font:9.5px/1 var(--mono);letter-spacing:.2em;text-transform:uppercase;color:var(--muted)}
.scroll-hint i{display:block;width:44px;height:1px;background:var(--line);position:relative;overflow:hidden}
.scroll-hint i::after{content:"";position:absolute;inset:0;background:var(--acc);transform:translateX(-100%);animation:scrollline 2.4s var(--ease) infinite}
@keyframes scrollline{50%{transform:translateX(0)}100%{transform:translateX(100%)}}

/* marquee */
.marquee{overflow:hidden;border-block:1px solid var(--line);background:var(--acc);color:var(--bg);padding:11px 0}
.marquee__track{display:flex;align-items:center;gap:26px;white-space:nowrap;width:max-content;
  font:11px/1 var(--mono);letter-spacing:.2em;text-transform:uppercase;animation:marquee 24s linear infinite}
.marquee__track i{font-style:normal;opacity:.55}
@keyframes marquee{to{transform:translateX(-50%)}}

/* chapters */
.chapters{display:grid;grid-template-columns:minmax(0,.95fr) minmax(0,1.05fr);gap:clamp(30px,6vw,86px);
  max-width:1480px;margin:0 auto;padding:clamp(34px,5vw,70px) clamp(18px,4vw,48px)}
.stage{position:sticky;top:11vh;align-self:start;height:min(72vh,640px);display:flex;flex-direction:column;justify-content:center}
.stage__frame{border:1px solid var(--line);background:var(--card);box-shadow:0 34px 70px rgba(0,0,0,.22);
  transform:perspective(1500px) rotateX(2deg) rotateY(-3deg)}
.stage__frame img{width:100%}
.stage__caption{display:flex;justify-content:space-between;margin-top:12px;font:9.5px/1.5 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.chapter-list{display:flex;flex-direction:column}
.chapter{min-height:86vh;display:flex;flex-direction:column;justify-content:center;padding:12vh 0;border-top:1px solid var(--line)}
.chapter:first-child{border-top:0}
.chapter__head{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;margin-bottom:3.2vh;
  font:10px/1.5 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.chapter h2{font:400 clamp(34px,4.6vw,64px)/1.02 var(--serif);letter-spacing:-.035em;margin:0 0 3.2vh}
.chapter__lead{font-size:clamp(14px,1.35vw,17px);line-height:1.85;color:var(--muted);max-width:34em;margin:0 0 4vh}
.note{font:11.5px/1.85 var(--mono);color:var(--muted);margin:4vh 0 0;max-width:46em}
.note code,.steps code,.cmd code,.footer code{font:12px/1.5 var(--mono);background:color-mix(in srgb,var(--fg) 8%,transparent);padding:1px 5px;border-radius:3px}
.steps{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.steps li{display:grid;grid-template-columns:118px 1fr;gap:20px;padding:15px 0;border-bottom:1px solid var(--line)}
.steps b{font:500 11px/1.5 var(--sans);letter-spacing:.08em;text-transform:uppercase}
.steps span{font-size:13px;line-height:1.75;color:var(--muted)}
.cmds{display:flex;flex-direction:column;gap:10px;margin:0 0 4vh}
.cmd{display:flex;justify-content:space-between;align-items:center;gap:24px;padding:15px 17px;
  border:1px solid var(--line);background:var(--card)}
.cmd span{font:10px/1 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.cmd code{font:13px/1.5 var(--mono);color:var(--fg)}
.video{margin:0;border:1px solid var(--line);background:#000}
.video video{display:block;width:100%}
.video figcaption{padding:10px 13px;background:var(--card);border-top:1px solid var(--line);font:11px/1.6 var(--mono);color:var(--muted)}
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:1px;background:var(--line);border:1px solid var(--line);margin:0 0 4vh}
.stats>div{background:var(--bg);padding:22px 18px;display:flex;flex-direction:column;gap:9px}
.stats b{font:400 clamp(34px,5vw,64px)/1 var(--serif);letter-spacing:-.04em}
.stats span{font:9.5px/1.5 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.rows{border-top:1px solid var(--line)}
.rows>div{display:grid;grid-template-columns:128px 1fr;gap:4px 20px;padding:14px 0;border-bottom:1px solid var(--line)}
.rows span{font:10px/1.5 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.rows b{font:500 13px/1.5 var(--sans)}
.rows em{grid-column:2;font:11.5px/1.6 var(--mono);font-style:normal;color:var(--muted)}
.tri{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}
.tri h3{font:400 18px/1.3 var(--serif);margin:0 0 8px}
.tri p{font-size:13px;line-height:1.8;color:var(--muted);margin:0}
.cta-row{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:4vh}

/* footer */
.footer{padding:clamp(44px,7vw,100px) clamp(18px,4vw,48px) 28px;border-top:1px solid var(--line)}
.footer__big{font:400 clamp(110px,26vw,380px)/.78 var(--serif);letter-spacing:-.07em;margin:0 0 26px}
.footer__row{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;
  font:10px/1.6 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.footer__row div{display:flex;gap:18px}
.footer__row a:hover{color:var(--fg)}

.reveal{opacity:0;transform:translateY(26px);transition:opacity .9s var(--ease),transform .9s var(--ease)}
.reveal.in{opacity:1;transform:none}
@media (prefers-reduced-motion:reduce){
  .reveal{opacity:1;transform:none;transition:none}
  .marquee__track{animation:none}
  .scroll-hint i::after{animation:none}
  #page{transition:none}
}
@media (max-width:900px){
  .nav__links{display:none}
  .nav__cta .mono-link{display:none}
  .hero__top .kicker:last-child{display:none}
  .hero h1{font-size:clamp(54px,16vw,110px)}
  .hero-shot{transform:none;box-shadow:0 24px 50px rgba(0,0,0,.35)}
  .chapters{grid-template-columns:1fr;gap:0}
  .stage{display:none}
  .chapter{min-height:auto;padding:11vh 0}
  .tri{grid-template-columns:1fr}
  .stats{grid-template-columns:repeat(2,1fr)}
  .steps li{grid-template-columns:92px 1fr;gap:16px}
  .cmd{flex-direction:column;align-items:flex-start;gap:8px}
  .footer__row{flex-direction:column}
}
"""


CWC_JS = """
const page = document.getElementById('page');
const themed = [...document.querySelectorAll('[data-theme]')].filter(el => el.id !== 'page');
if ('IntersectionObserver' in window) {
  const themeIO = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) page.dataset.theme = entry.target.dataset.theme || 'paper';
    });
  }, {rootMargin: '-42% 0px -42% 0px', threshold: 0});
  themed.forEach(el => themeIO.observe(el));

  const revealIO = new IntersectionObserver(entries => {
    entries.forEach(entry => { if (entry.isIntersecting) entry.target.classList.add('in'); });
  }, {threshold: 0.12});
  document.querySelectorAll('.reveal').forEach(el => revealIO.observe(el));

  const links = [...document.querySelectorAll('.nav__links a')];
  const sectionIO = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      links.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + entry.target.id));
    });
  }, {rootMargin: '-42% 0px -42% 0px'});
  document.querySelectorAll('.chapter').forEach(el => sectionIO.observe(el));
} else {
  document.querySelectorAll('.reveal').forEach(el => el.classList.add('in'));
}
"""


CWC_HTML = """<!DOCTYPE html>
<!-- Structure reference: Grail by Denormalized, awwwards SOTD 2026-11-04.
     Pinned product shot + chapters + high-contrast serif. No assets or copy reused. -->
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>__TITLE__</title>
<meta name="description" content="__DESC__"/>
<link rel="icon" href="__LOGO__"/>
<meta property="og:title" content="__TITLE__"/>
<meta property="og:description" content="__DESC__"/>
<meta property="og:image" content="__COVER__"/>
<meta name="theme-color" content="#0b0b0a"/>
<style>__CSS__</style>
</head>
<body>
<div class="grain" aria-hidden="true"></div>
<div id="page" data-theme="hero">

  <section class="hero" data-theme="hero" id="top">
    <header class="nav">
      <a class="brand" href="#top">
        <img src="__LOGO__" alt="">
        <span>Cevtuo-CWC</span>
      </a>
      <nav class="nav__links" aria-label="Sections">
        <a href="#wechat">微信</a>
        <a href="#tuna">Tuna</a>
        <a href="#cost">资源</a>
        <a href="#install">安装</a>
      </nav>
      <div class="nav__cta">
        <a class="pill" href="__ZIP__">下载</a>
        <a class="mono-link" href="__GH__" target="_blank" rel="noopener">GITHUB ↗</a>
      </div>
    </header>

    <div class="hero__top">
      <p class="kicker">CEVTUO-CWC · MACOS · 2026</p>
      <p class="kicker">LOCAL · READ-ONLY</p>
    </div>
    <h1>微信文章<br><em>变成链接。</em></h1>
    <div class="hero__foot">
      <p class="lede">__TAGLINE__</p>
      <div class="hero__meta"><span>v__VERSION__</span><span>__DATE__</span></div>
    </div>
    <div class="scroll-hint"><span>SCROLL</span><i></i></div>
    <figure class="hero-shot reveal">
      <img src="__COVER__" alt="Cevtuo-CWC 界面">
      <figcaption><span>RANGE SELECT</span><span>COPY LINKS</span></figcaption>
    </figure>
  </section>

  <div class="marquee" data-theme="paper" aria-hidden="true">
    <div class="marquee__track">
      <span>WECHAT</span><i>→</i><span>LINKS</span><i>→</i><span>RWP</span><i>→</i><span>KINDLE</span><i>→</i>
      <span>WECHAT</span><i>→</i><span>LINKS</span><i>→</i><span>RWP</span><i>→</i><span>KINDLE</span><i>→</i>
    </div>
  </div>

  <section class="chapters">
    <aside class="stage">
      <div class="stage__frame"><img src="__COVER__" alt="Cevtuo-CWC 界面"></div>
      <div class="stage__caption"><span>CEVTUO-CWC</span><span>01—05</span></div>
    </aside>

    <div class="chapter-list">
      <article class="chapter" id="wechat" data-theme="paper">
        <div class="chapter__head"><span>01 · IN WECHAT</span><span>打开就能收</span></div>
        <h2>在微信里，<br>打开文章就够了。</h2>
        <p class="chapter__lead">微信 Mac 4.x 的公众号文章永远在内置浏览器打开——设置里的「第三方网页」开关不覆盖它。CWC 不跟这个开关较劲，直接读 Chromium 留下的明文记录。</p>
        <ol class="steps">
          <li><b>打开文章</b><span>点开公众号文章，不用关闭。</span></li>
          <li><b>等 10 秒</b><span>Sessions 先落盘，页面顶部会亮「有 N 篇新文章」。</span></li>
          <li><b>批量选中</b><span>点第一行，Command 点后面一行，中间全部选中。</span></li>
          <li><b>近期复制</b><span>只取上次复制之后的新文章，一行一个链接。</span></li>
        </ol>
        <p class="note">没出现？确认微信 4.x、后台状态绿色、Python 有完全磁盘访问；再跑一次 <code>collect.py --quiet</code> 看日志。</p>
      </article>

      <article class="chapter" id="tuna" data-theme="green">
        <div class="chapter__head"><span>02 · TUNA</span><span>⌘K → 名字 → 回车</span></div>
        <h2>近期复制，<br>一个命令。</h2>
        <p class="chapter__lead">两个入口都在 Tuna 里。打开页面、复制增量，不用切到浏览器。</p>
        <div class="cmds">
          <div class="cmd"><span>打开</span><code>Cevtuo-CWC</code></div>
          <div class="cmd"><span>复制</span><code>Cevtuo-CWC 近期复制</code></div>
        </div>
        <figure class="video">
          <video controls playsinline preload="metadata" poster="__POSTER__">
            <source src="__VIDEO__" type="video/mp4">
          </video>
          <figcaption>点第一行 → Command 点第五行 → 复制选中。</figcaption>
        </figure>
        <p class="note">浏览器与 Tuna 共用 <code>state/copied.json</code> 游标；底层脚本可加 <code>--dry-run</code>。</p>
      </article>

      <article class="chapter" id="cost" data-theme="dark">
        <div class="chapter__head"><span>03 · RESOURCE COST</span><span>M5 / 16GB</span></div>
        <h2>它几乎<br>不占资源。</h2>
        <div class="stats">
          <div><b>0.05s</b><span>IDLE RUN · 每 10 秒</span></div>
          <div><b>28MB</b><span>IDLE PEAK</span></div>
          <div><b>1ms</b><span>/API/STATUS</span></div>
          <div><b>0</b><span>60S 空闲变化</span></div>
        </div>
        <div class="rows">
          <div><span>Favicons 变化</span><b>0.3–0.4s · 58MB</b><em>APFS cp -c 0.02s · GLOB 0.01s</em></div>
          <div><span>本地服务</span><b>15MB</b><em>/api/status 每 5 秒</em></div>
          <div><span>页面重建</span><b>仅变化时</b><em>不每 10 秒重写 1.3MB</em></div>
          <div><span>微信活库</span><b>LOCKED</b><em>只读副本；60 秒 0 次变化</em></div>
        </div>
        <p class="note">空闲签名跳过；Favicons 用写时复制；查询走覆盖索引。低于 1% 单核。</p>
      </article>

      <article class="chapter" id="how" data-theme="paper">
        <div class="chapter__head"><span>04 · HOW IT WORKS</span><span>READ-ONLY</span></div>
        <h2>不破解，<br>只读明文。</h2>
        <div class="tri">
          <div><h3>Favicons</h3><p>渲染过的页面按 rowid 记录；顺序 ≈ 打开顺序。</p></div>
          <div><h3>Sessions</h3><p>打开文章时标签页先写；所以不是关闭才触发。</p></div>
          <div><h3>10 秒</h3><p>WatchPaths + 轮询；页面每 5 秒问一次 API。</p></div>
        </div>
        <p class="note">History 是 SQLCipher 加密的，读不了也不用。URL 只留 __biz/mid/idx/sn/chksm，key/pass_ticket/exportkey 全部剥掉。</p>
      </article>

      <article class="chapter" id="install" data-theme="paper">
        <div class="chapter__head"><span>05 · INSTALL</span><span>MACOS · PYTHON 3.9+</span></div>
        <h2>三步，<br>跑在自己机器上。</h2>
        <ol class="steps">
          <li><b>放代码</b><span><code>git clone … ~/Cevtuo-CWC</code>，运行 <code>python3 server.py</code>。</span></li>
          <li><b>给权限</b><span>系统设置 → 完全磁盘访问，添加 Python 解释器。</span></li>
          <li><b>装 Tuna</b><span>两个脚本放 <code>~/Library/Scripts</code>；两个 app 放 <code>/Applications</code>。</span></li>
        </ol>
        <div class="cta-row">
          <a class="pill" href="__ZIP__">下载源码 ZIP</a>
          <a class="mono-link" href="__GH__" target="_blank" rel="noopener">GITHUB ↗</a>
        </div>
      </article>
    </div>
  </section>

  <footer class="footer" data-theme="paper">
    <div class="footer__big">CWC</div>
    <div class="footer__row">
      <span>CEVTUO-CWC · LOCAL TOOL</span>
      <span>© 2026 CEVTUO</span>
      <div><a href="__ZIP__">ZIP</a><a href="__GH__" target="_blank" rel="noopener">GITHUB ↗</a></div>
    </div>
  </footer>

</div>
<script>__JS__</script>
</body>
</html>"""


def cwc_page(p: dict, next_p: dict | None) -> str:
    links = p.get("links", {})
    repl = {
        "__CSS__": CWC_CSS,
        "__JS__": CWC_JS,
        "__TITLE__": e("Cevtuo-CWC — 微信文章链接"),
        "__DESC__": e(p.get("tagline", "")),
        "__LOGO__": esc_attr("/" + p.get("logo", "assets/logos/cwc.png")),
        "__COVER__": esc_attr("/" + p.get("cover", "assets/shots/cwc-list.jpg")),
        "__POSTER__": esc_attr("/" + p.get("cover", "assets/shots/cwc-list.jpg")),
        "__VIDEO__": "/assets/video/cwc-select.mp4",
        "__ZIP__": esc_attr(links.get("download", "")),
        "__GH__": esc_attr(links.get("github", "")),
        "__VERSION__": e(str(p.get("version", ""))),
        "__DATE__": e(str(p.get("date", ""))),
        "__TAGLINE__": e(p.get("tagline", "")),
    }
    out = CWC_HTML
    for key, val in repl.items():
        out = out.replace(key, val)
    return out


def main() -> None:
    (ROOT / "p").mkdir(exist_ok=True)
    (ROOT / "index.html").write_text(index_page(), encoding="utf-8")
    for i, p in enumerate(PROJECTS):
        nxt = PROJECTS[(i + 1) % len(PROJECTS)]
        if p.get("slug") == "cwc":
            (ROOT / "cwc").mkdir(exist_ok=True)
            (ROOT / "cwc" / "index.html").write_text(cwc_page(p, nxt), encoding="utf-8")
            (ROOT / "p" / "cwc.html").write_text(
                '<!doctype html><meta charset="utf-8">'
                '<title>Cevtuo-CWC</title>'
                '<meta http-equiv="refresh" content="0;url=/cwc/">'
                '<link rel="canonical" href="/cwc/">',
                encoding="utf-8",
            )
            continue
        (ROOT / "p" / f"{p['slug']}.html").write_text(project_page(p, nxt), encoding="utf-8")
    (ROOT / "stats.html").write_text(stats_page(), encoding="utf-8")
    (ROOT / "CNAME").write_text("apps.cevtuogrnd.com\n", encoding="utf-8")
    (ROOT / ".nojekyll").touch()
    print(f"built {len(PROJECTS)} projects + index + stats")

if __name__ == "__main__":
    main()
