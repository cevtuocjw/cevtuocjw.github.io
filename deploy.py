#!/usr/bin/env python3
"""Push the stats data + generated page to cevtuocjw/cevtuocjw.github.io via Git Data API.

Run:  python3 deploy.py [--dry-run]
Only the files in DEPLOY_FILES are synced (never the whole tree — the repo also hosts the
old app sub-pages and may be ahead of this working copy). Uses `gh auth token`; HTTP via
curl because system python on this Mac lacks CA certs (FACT: curl --noproxy '*' works).
"""
from __future__ import annotations
import base64, hashlib, json, os, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).parent
OWNER, REPO, BRANCH = "cevtuocjw", "cevtuocjw.github.io", "main"
API = f"https://api.github.com/repos/{OWNER}/{REPO}"
DEPLOY_FILES = [
    "stats.html",
    "index.html",
    "data/projects.json",
    "build.py",
    "fetch_stats.py",
    "deploy.py",
    "assets/css/site.css",
    "data/contributions.json",
    "data/repos.json",
]


def gh_env() -> dict:
    return {k: v for k, v in os.environ.items() if k.lower() not in ("http_proxy", "https_proxy", "all_proxy")}


def gh_bin() -> str:
    for p in (str(Path.home() / "bin/gh"), "/opt/homebrew/bin/gh", "/usr/local/bin/gh"):
        if os.path.exists(p):
            return p
    return "gh"


def token() -> str:
    return subprocess.check_output([gh_bin(), "auth", "token"], env=gh_env(), text=True).strip()


def api(method: str, path: str, body: dict | None = None, ok=(200, 201)) -> tuple[int, dict]:
    cmd = ["curl", "-sS", "--max-time", "45", "--retry", "2", "--noproxy", "*",
           "-X", method, "-H", f"Authorization: bearer {os.environ['_DEPLOY_TOKEN']}",
           "-H", "Accept: application/vnd.github+json",
           "-H", "User-Agent: apps-site-deploy", "-w", "\n%{http_code}", f"{API}{path}"]
    if body is not None:
        cmd += ["-H", "Content-Type: application/json", "--data-binary", "@-"]
    p = subprocess.run(cmd, input=json.dumps(body) if body is not None else None,
                       capture_output=True, text=True, env=gh_env(), timeout=120)
    if p.returncode != 0:
        raise RuntimeError(f"curl {method} {path} failed: {p.stderr.strip()}")
    raw, _, code = p.stdout.rpartition("\n")
    try:
        data = json.loads(raw) if raw.strip() else {}
    except ValueError:
        data = {"raw": raw[:300]}
    if int(code) not in ok:
        raise RuntimeError(f"{method} {path} -> HTTP {code}: {json.dumps(data, ensure_ascii=False)[:400]}")
    return int(code), data


def blob_sha(data: bytes) -> str:
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def sync_once(dry: bool) -> bool:
    _, ref = api("GET", f"/git/ref/heads/{BRANCH}")
    head_sha = ref["object"]["sha"]
    _, commit = api("GET", f"/git/commits/{head_sha}")
    base_tree = commit["tree"]["sha"]
    _, tree = api("GET", f"/git/trees/{base_tree}?recursive=1")
    remote = {x["path"]: x["sha"] for x in tree.get("tree", []) if x.get("type") == "blob"}

    # p/*.html are generated project pages; include any that differ (e.g. new GitHub link).
    extra = [str(x.relative_to(ROOT)) for x in sorted((ROOT / "reflectafw-site").rglob("*")) if x.is_file()] if (ROOT / "reflectafw-site").exists() else []
    extra += ["assets/logos/reflectafw.png", "assets/shots/reflectafw-cover.png"]
    extra += [str(x.relative_to(ROOT)) for x in sorted((ROOT / "assets/shots").glob("f4d-phone-*.jpg"))]
    files = list(DEPLOY_FILES) + [str(x.relative_to(ROOT)) for x in sorted((ROOT / "p").glob("*.html"))] + extra
    changed = []
    for rel in files:
        f = ROOT / rel
        if not f.exists():
            print(f"[skip] {rel} (missing locally)")
            continue
        data = f.read_bytes()
        if remote.get(rel) != blob_sha(data):
            changed.append((rel, data))
    if not changed:
        print("remote already up to date; nothing to deploy")
        return False
    print("changed:", ", ".join(r for r, _ in changed))
    if dry:
        return True

    entries = []
    for rel, data in changed:
        _, b = api("POST", "/git/blobs", {"content": base64.b64encode(data).decode("ascii"), "encoding": "base64"})
        entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": b["sha"]})
    _, new_tree = api("POST", "/git/trees", {"base_tree": base_tree, "tree": entries})
    msg = "chore(stats): live GitHub data " + ", ".join(r for r, _ in changed)
    _, new_commit = api("POST", "/git/commits", {"message": msg, "tree": new_tree["sha"], "parents": [head_sha]})
    code, res = api("PATCH", f"/git/refs/heads/{BRANCH}", {"sha": new_commit["sha"], "force": False}, ok=(200, 422))
    if code == 422:
        raise RuntimeError("ref update conflict (remote moved) — will retry")
    print(f"deployed commit {new_commit['sha'][:8]}: {msg}")
    return True


def main() -> int:
    os.environ["_DEPLOY_TOKEN"] = token()
    dry = "--dry-run" in sys.argv
    for attempt in range(3):
        try:
            sync_once(dry)
            return 0
        except RuntimeError as e:
            print(f"attempt {attempt + 1} failed: {e}", file=sys.stderr)
            if dry or attempt == 2:
                return 1
    return 1


if __name__ == "__main__":
    sys.exit(main())
