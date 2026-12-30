#!/usr/bin/env python3
"""Fetch live GitHub data for stats.html and write data/contributions.json + data/repos.json.

Run:  python3 fetch_stats.py
Auth: uses `gh auth token` (cevtuocjw, scopes include repo). No token is stored in this file.

Why this exists: the stats page used to render a one-off snapshot (contributions.json was
last fetched 2026-11-23) and nothing refreshed it. This script + the launchd job
(com.cjw.apps-site-stats) keep it current.
"""
from __future__ import annotations
import json, os, shutil, subprocess, sys, time, datetime as dt, urllib.request, urllib.error
from pathlib import Path

ROOT = Path(__file__).parent
DATA = ROOT / "data"
OWNER = "cevtuocjw"
API = "https://api.github.com/graphql"

# Curated list shown in the REPOSITORIES table: (display name, repo name on GitHub, private)
REPO_SPECS = [
    ("CEVTUO-CWC", "CEVTUO-CWC", False),
    ("cevtuo-causa", "cevtuo-causa", False),
    ("CEVTUO-Z", "CEVTUO-Z", False),
    ("CEVTUO-RWP", "CEVTUO-RWP", False),
    ("blendergate", "blendergate", False),
    ("CEVTUO-C4EMEM", "CEVTUO-C4EMEM", False),
    ("syncmusic", "syncmusic", False),
    ("music-sync · private", "music-sync", True),
    ("alterego · private", "alterego", True),
    ("cevtuo-health · private", "cevtuo-health", True),
]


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


def gql(token: str, query: str) -> dict:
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


def fetch_contributions(token: str, today: dt.date) -> dict:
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
    d = gql(token, q)["viewer"]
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


def fetch_repos(token: str) -> list[dict]:
    parts = []
    for i, (_, repo, _) in enumerate(REPO_SPECS):
        parts.append(
            f'r{i}: repository(owner: "{OWNER}", name: "{repo}") '
            '{ nameWithOwner primaryLanguage { name } stargazerCount pushedAt latestRelease { tagName } }'
        )
    data = gql(token, "query {\n" + "\n".join(parts) + "\n}")
    repos = []
    for i, (display, repo, private) in enumerate(REPO_SPECS):
        r = data.get(f"r{i}")
        if not r:
            print(f"[warn] repo {repo} not reachable with this token; keeping previous row if any", file=sys.stderr)
            repos.append({"name": display, "repo": repo, "lang": "—", "stars": 0, "release": "—", "updated": "—", "private": private, "missing": True})
            continue
        repos.append({
            "name": display,
            "repo": repo,
            "lang": (r.get("primaryLanguage") or {}).get("name") or "—",
            "stars": r.get("stargazerCount") or 0,
            "release": (r.get("latestRelease") or {}).get("tagName") or "—",
            "updated": (r.get("pushedAt") or "")[:10] or "—",
            "private": private,
        })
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
    token = gh_token()
    today = dt.date.today()
    contrib = fetch_contributions(token, today)
    repos = fetch_repos(token)

    # If some repo lookup failed, keep the previous good row rather than blanking the table.
    old_repos = []
    rp = DATA / "repos.json"
    if rp.exists():
        try:
            old_repos = json.loads(rp.read_text(encoding="utf-8"))
        except Exception:
            old_repos = []
    old_by = {r.get("repo"): r for r in old_repos if isinstance(r, dict)}
    for i, r in enumerate(repos):
        if r.get("missing") and r["repo"] in old_by:
            repos[i] = old_by[r["repo"]]

    c_changed = write_if_changed(DATA / "contributions.json", contrib)
    r_changed = write_if_changed(rp, repos)
    last = dt.date.fromisoformat(contrib["weeks"][-1]["contributionDays"][-1]["date"])
    print(f"contributions: total={contrib['totalContributions']} through {last} {'(changed)' if c_changed else '(unchanged)'}")
    print(f"repos: {len(repos)} {'(changed)' if r_changed else '(unchanged)'}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"fetch_stats FAILED: {e}", file=sys.stderr)
        sys.exit(1)
