#!/usr/bin/env python3
"""Fetch live GitHub data for stats.html and write data/contributions.json + data/repos.json.

Run:  python3 fetch_stats.py
Auth: uses `gh auth token` (cevtuocjw, scopes include repo). No token is stored in this file.

Design notes:
- Repos are auto-discovered (viewer.repositories, privacy: ALL, not forks, pushed within
  REPO_WINDOW_DAYS) so new projects appear without editing this file. Only the exclusion
  list below needs touching when a repo should stay off the dashboard.
- Every step validates before overwriting: if the API returns something stale/empty the
  old data files stay untouched and the script exits non-zero (launchd retries next hour).
"""
from __future__ import annotations
import json, os, re, shutil, subprocess, sys, time, datetime as dt
from pathlib import Path

ROOT = Path(__file__).parent
DATA = ROOT / "data"
OWNER = "cevtuocjw"

# Repos that should not appear in the REPOSITORIES table:
# the site repo itself, plus old coursework/experiment repos that are not projects.
REPO_EXCLUDE_RE = re.compile(
    r"^(cevtuocjw\.github\.io|exercise\d+|ports\d+|yards\d+|cevtuo-exercise-record|CEVTUOEXERCISE)$",
    re.I,
)
REPO_WINDOW_DAYS = 365
REPO_PAGE = 8  # rows per page in stats.html (build.py PAGE_SIZE must match)


def _gh_env() -> dict:
    # 本机代理是分裂的：gh/curl 带代理反而连不上，去掉代理才通（FACT 环境事实）。
    return {k: v for k, v in os.environ.items() if k.lower() not in ("http_proxy", "https_proxy", "all_proxy")}


def gh_bin() -> str:
    return shutil.which("gh") or str(Path.home() / "bin/gh")


def gh_token() -> str:
    out = subprocess.check_output([gh_bin(), "auth", "token"], env=_gh_env(), text=True).strip()
    if not out:
        raise RuntimeError("gh auth token returned empty")
    return out


def gql(query: str) -> dict:
    """Run a GraphQL query through `gh api graphql` (gh handles TLS certs; system python does not)."""
    last = None
    for attempt in range(4):
        try:
            p = subprocess.run(
                [gh_bin(), "api", "graphql", "--input", "-"],
                input=json.dumps({"query": query}),
                capture_output=True, text=True, timeout=45, env=_gh_env(),
            )
            if p.returncode != 0:
                raise RuntimeError((p.stderr or p.stdout).strip()[:500])
            payload = json.loads(p.stdout)
            if payload.get("errors"):
                raise RuntimeError("GraphQL errors: " + json.dumps(payload["errors"], ensure_ascii=False)[:500])
            return payload["data"]
        except (RuntimeError, subprocess.TimeoutExpired, ValueError, OSError) as e:
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"GitHub GraphQL failed after retries: {last}")


def fetch_contributions(today: dt.date) -> dict:
    frm = today - dt.timedelta(days=364)
    q = f'''query {{
  viewer {{
    login
    contributionsCollection(from: "{frm.isoformat()}T00:00:00Z", to: "{today.isoformat()}T23:59:59Z") {{
      contributionCalendar {{
        totalContributions
        weeks {{ contributionDays {{ date contributionCount color }} }}
      }}
    }}
  }}
}}'''
    d = gql(q)["viewer"]
    if d["login"] != OWNER:
        raise RuntimeError(f"token belongs to {d['login']}, expected {OWNER}")
    cal = d["contributionsCollection"]["contributionCalendar"]
    days = [x for w in cal["weeks"] for x in w["contributionDays"]]
    if not days:
        raise RuntimeError("empty contribution calendar")
    last = dt.date.fromisoformat(days[-1]["date"])
    if last < today - dt.timedelta(days=1):
        raise RuntimeError(f"stale calendar: last day {last} < {today - dt.timedelta(days=1)}")
    return {
        "totalContributions": cal["totalContributions"],
        "weeks": cal["weeks"],
        "fetchedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def fetch_repos(today: dt.date) -> list[dict]:
    cutoff = today - dt.timedelta(days=REPO_WINDOW_DAYS)
    nodes: list[dict] = []
    cursor = None
    for _ in range(5):  # max 500 repos; plenty
        after = f', after: "{cursor}"' if cursor else ""
        q = f'''query {{
  viewer {{
    repositories(first: 100, ownerAffiliations: [OWNER], isFork: false, isArchived: false{after},
                 orderBy: {{field: PUSHED_AT, direction: DESC}}) {{
      pageInfo {{ hasNextPage endCursor }}
      nodes {{ name isPrivate primaryLanguage {{ name }} languages(first: 10) {{ totalSize edges {{ size node {{ name }} }} }} stargazerCount pushedAt latestRelease {{ tagName }} }}
    }}
  }}
}}'''
        page = gql(q)["viewer"]["repositories"]
        nodes.extend(page["nodes"])
        if not page["pageInfo"]["hasNextPage"]:
            break
        cursor = page["pageInfo"]["endCursor"]
    repos = []
    for n in nodes:
        name = n["name"]
        if REPO_EXCLUDE_RE.match(name):
            continue
        pushed = (n.get("pushedAt") or "")[:10]
        if not pushed or dt.date.fromisoformat(pushed) < cutoff:
            continue
        edges = ((n.get("languages") or {}).get("edges")) or []
        raw = sorted(((ed["node"]["name"], ed.get("size") or 0) for ed in edges), key=lambda x: -x[1])
        total = sum(sz for _, sz in raw) or 1
        langs = [{"name": nm, "pct": round(sz * 100 / total, 1)} for nm, sz in raw if sz > 0]
        repos.append({
            "name": name,
            "repo": name,
            "lang": (n.get("primaryLanguage") or {}).get("name") or (langs[0]["name"] if langs else "—"),
            "langs": langs,
            "stars": n.get("stargazerCount") or 0,
            "release": (n.get("latestRelease") or {}).get("tagName") or "—",
            "updated": pushed,
            "private": bool(n.get("isPrivate")),
        })
    if not repos:
        raise RuntimeError("repo discovery returned 0 repos")
    return repos


def write_if_changed(path: Path, obj) -> bool:
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)
    return True


def main() -> int:
    today = dt.date.today()
    contrib = fetch_contributions(today)
    c_changed = write_if_changed(DATA / "contributions.json", contrib)
    last = dt.date.fromisoformat(contrib["weeks"][-1]["contributionDays"][-1]["date"])
    print(f"contributions: total={contrib['totalContributions']} through {last} {'(changed)' if c_changed else '(unchanged)'}")

    # Repos are non-fatal: if discovery fails keep the previous repos.json.
    try:
        repos = fetch_repos(today)
        r_changed = write_if_changed(DATA / "repos.json", repos)
        print(f"repos: {len(repos)} discovered {'(changed)' if r_changed else '(unchanged)'}")
    except Exception as e:
        print(f"[warn] repo discovery failed, keeping previous data/repos.json: {e}", file=sys.stderr)
        if not (DATA / "repos.json").exists():
            return 1
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"fetch_stats FAILED: {e}", file=sys.stderr)
        sys.exit(1)
