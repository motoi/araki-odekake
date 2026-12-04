#!/usr/bin/env python3
"""庚午地域包括支援センターまわりの情報を集めるプログラム。

「今すぐ確認」ボタン（workflow_dispatch）と、週1回の定期実行で動かす想定です。
  1. 見張るページ（config.json の pages）を読み、PDF へのリンクと日付を拾う
  2. 新しい PDF・中身が変わった PDF を保存し、文字を取り出す
  3. 文字の中から、おでかけマップの集まりの名前・会場名が出てくる段落を
     「補足候補」として candidates.json に足す（人が選ぶまで印刷には出ない）
  4. 今回の変化を changes.md にまとめる（GitHub Actions がこれを Issue にする）

サイトへの配慮: robots.txt に従い、同じサイトへは min_interval_sec 秒あけて
1件ずつ読みます。PDF は ETag / Last-Modified を使い、変わっていなければ
ダウンロードし直しません。
"""
from __future__ import annotations

import argparse
import datetime as dt
import difflib
import hashlib
import json
import re
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from html.parser import HTMLParser
from pathlib import Path

JST = dt.timezone(dt.timedelta(hours=9))
DATE_RE = re.compile(r"(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日")


def now_iso() -> str:
    return dt.datetime.now(JST).isoformat(timespec="seconds")


# ---------------------------------------------------------------- fetching
class PoliteFetcher:
    def __init__(self, user_agent: str, min_interval: float, timeout: float):
        self.ua = user_agent
        self.min_interval = min_interval
        self.timeout = timeout
        self._last: dict[str, float] = {}
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}

    def _wait(self, host: str) -> None:
        last = self._last.get(host)
        if last is not None:
            gap = time.monotonic() - last
            if gap < self.min_interval:
                time.sleep(self.min_interval - gap)
        self._last[host] = time.monotonic()

    def allowed(self, url: str) -> bool:
        p = urllib.parse.urlsplit(url)
        base = f"{p.scheme}://{p.netloc}"
        if base not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                self._wait(p.netloc)
                req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": self.ua})
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    rp.parse(r.read().decode("utf-8", "replace").splitlines())
            except urllib.error.HTTPError as e:
                # 404 などは「制限なし」として扱う（一般的なクローラと同じ）
                rp.parse([] if e.code >= 400 and e.code < 500 else ["User-agent: *", "Disallow: /"])
            except Exception:
                rp = None  # 読めないときは安全側で止める
            self._robots[base] = rp
        rp = self._robots[base]
        return bool(rp and rp.can_fetch(self.ua, url))

    def get(self, url: str, etag: str | None = None, last_modified: str | None = None):
        """(status, body, headers) を返す。304 のとき body は None。"""
        if not self.allowed(url):
            raise PermissionError(f"robots.txt で禁止されています: {url}")
        headers = {"User-Agent": self.ua}
        if etag:
            headers["If-None-Match"] = etag
        if last_modified:
            headers["If-Modified-Since"] = last_modified
        host = urllib.parse.urlsplit(url).netloc
        for attempt in range(3):
            self._wait(host)
            try:
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return r.status, r.read(), dict(r.headers)
            except urllib.error.HTTPError as e:
                if e.code == 304:
                    return 304, None, dict(e.headers)
                if e.code in (429, 500, 502, 503, 504) and attempt < 2:
                    time.sleep(30 * (attempt + 1))
                    continue
                raise
            except urllib.error.URLError:
                if attempt < 2:
                    time.sleep(30 * (attempt + 1))
                    continue
                raise
        raise RuntimeError("unreachable")


# ---------------------------------------------------------------- html parsing
class _LinkParser(HTMLParser):
    """<a href> と、そのリンクを含むブロック要素の文字を集める。"""

    BLOCKS = {"li", "p", "div", "tr", "dd", "dt", "article", "section", "td"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links: list[dict] = []
        self._stack: list[dict] = []  # 開いているブロックごとの文字バッファ
        self._a: dict | None = None

    def handle_starttag(self, tag, attrs):
        if tag in self.BLOCKS:
            self._stack.append({"text": [], "links": []})
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self._a = {"href": href, "text": []}

    def handle_endtag(self, tag):
        if tag == "a" and self._a is not None:
            link = {"href": self._a["href"], "text": "".join(self._a["text"]).strip()}
            self.links.append(link)
            if self._stack:
                self._stack[-1]["links"].append(link)
            self._a = None
        if tag in self.BLOCKS and self._stack:
            block = self._stack.pop()
            text = "".join(block["text"])
            for link in block["links"]:
                link.setdefault("context", text)
            if self._stack:  # 親ブロックにも文字とリンクを渡す
                self._stack[-1]["text"].append(text)
                self._stack[-1]["links"].extend(l for l in block["links"] if "context" not in l)

    def handle_data(self, data):
        if self._a is not None:
            self._a["text"].append(data)
        if self._stack:
            self._stack[-1]["text"].append(data)


def squash(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def extract_pdf_links(html: str, base_url: str, pdf_filter: str | None = None) -> list[dict]:
    p = _LinkParser()
    p.feed(html)
    p.close()
    out: dict[str, dict] = {}
    for link in p.links:
        url = urllib.parse.urljoin(base_url, link["href"])
        if not urllib.parse.urlsplit(url).path.lower().endswith(".pdf"):
            continue
        if pdf_filter and not re.search(pdf_filter, url + " " + link["text"]):
            continue
        label = squash(link["text"])
        context = squash(link.get("context", ""))
        m = DATE_RE.search(label) or DATE_RE.search(context)
        date = f"{int(m[1]):04d}-{int(m[2]):02d}-{int(m[3]):02d}" if m else None
        title = squash(DATE_RE.sub("", label)) or squash(DATE_RE.sub("", context))[:80]
        title = re.sub(r"\s+[^\s]*。[^\s]*$", "", title)          # リンクに付いた説明文を外す
        title = re.sub(r"\s*[（(]PDF[^）)]*[）)]\s*$", "", title)    # 「（PDF 396.1KB）」を外す
        prev = out.get(url)
        if prev is None or (not prev["title"] and title):
            out[url] = {"url": url, "title": title, "date_label": date}
    return list(out.values())


# ---------------------------------------------------------------- pdf text
def pdf_to_text(pdf: Path) -> str:
    try:
        r = subprocess.run(["pdftotext", "-enc", "UTF-8", str(pdf), "-"],
                           capture_output=True, timeout=120, check=True)
        return r.stdout.decode("utf-8", "replace")
    except FileNotFoundError:
        sys.exit("pdftotext が見つかりません（poppler-utils を入れてください）")
    except subprocess.SubprocessError as e:
        print(f"  ! 文字の取り出しに失敗: {pdf.name}: {e}", file=sys.stderr)
        return ""


# ---------------------------------------------------------------- matching
_STRIP = re.compile(r"[\s「」『』（）()【】・、。,.:：!！?？~〜～\-ー―‐]")


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s or "")
    s = s.replace("(仮称)", "")
    return _STRIP.sub("", s).lower()


def paragraphs(text: str) -> list[str]:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text)]
    return [p for p in paras if p]


def load_targets(cfg: dict, root: Path) -> tuple[list[dict], str]:
    """照合に使う「集まり」と「会場」の一覧を作る。"""
    real = root / cfg["gatherings_file"]
    src = real if real.exists() else root / cfg["seed_gatherings_file"]
    data = json.loads(src.read_text(encoding="utf-8"))
    overrides_path = root / cfg["match_overrides_file"]
    overrides = json.loads(overrides_path.read_text(encoding="utf-8")) if overrides_path.exists() else {}
    venues = {v["id"]: v for v in data.get("venues", [])}
    targets: list[dict] = []
    for g in data.get("gatherings", []):
        onorm = {norm(k): v for k, v in overrides.items() if not k.startswith("_")}
        keys = overrides.get(g["id"], onorm.get(norm(g["name"]), [g["name"]]))
        keys = [norm(k) for k in keys if len(norm(k)) >= 3]
        if keys:
            targets.append({"gathering_id": g["id"], "venue_id": g.get("venue_id"),
                            "label": g["name"], "keys": keys})
    for v in venues.values():
        for part in re.split(r"[・/／]", v.get("name", "")):
            part = re.sub(r"\s*\d+\s*階$", "", part)  # 「3階」などは外す
            k = norm(part)
            if len(k) >= 4:
                targets.append({"gathering_id": None, "venue_id": v["id"],
                                "label": part.strip(), "keys": [k]})
    return targets, str(src.relative_to(root))


_NAME_RE = re.compile(r"[一-龥々ァ-ヶー]{1,5}(?:[ 　][一-龥々ァ-ヶー〇]{1,5})?(?=\s*(?:さん|氏|先生|様|くん|ちゃん)(?![一-龥]))")
_LABELED_NAME_RE = re.compile(r"((?:名前|氏名|執筆|文責|担当|撮影)\s*[:：]\s*)[一-龥々ァ-ヶー]{1,5}(?:[ 　][一-龥々ァ-ヶー]{1,5})?")
_KEEP = {"ごーこ", "つーさ", "地域の", "職員の", "講師の", "皆", "皆様", "皆さん"}


def redact(s: str) -> str:
    """公開リポジトリと Issue に人の名前を出さないよう、「〇〇さん」などの名前を伏せる。"""
    s = _LABELED_NAME_RE.sub(lambda m: m[1] + "〇〇", s)
    return _NAME_RE.sub(lambda m: m[0] if m[0] in _KEEP else "〇〇", s)


def find_candidates(text: str, targets: list[dict], source: dict) -> list[dict]:
    paras = paragraphs(text)
    normed = [norm(p) for p in paras]
    found = []
    order = sorted(targets, key=lambda t: t["gathering_id"] is None)  # 集まりを先、会場を後
    for i, n in enumerate(normed):
        hit_venues = set()
        for t in order:
            hit = next((k for k in t["keys"] if k in n), None)
            if not hit or (t["gathering_id"] is None and t["venue_id"] in hit_venues):
                continue
            if t["gathering_id"] and t["venue_id"]:
                hit_venues.add(t["venue_id"])
            excerpt = paras[i]
            if len(norm(excerpt)) < 60 and i + 1 < len(paras):  # 見出しだけなら次の段落も
                excerpt += "\n" + paras[i + 1]
            excerpt = redact(excerpt[:600])
            cid = hashlib.sha1(f"{t['gathering_id']}|{t['venue_id']}|{source['url']}|{norm(excerpt)}".encode()).hexdigest()[:12]
            found.append({
                "id": cid,
                "gathering_id": t["gathering_id"],
                "venue_id": t["venue_id"],
                "matched": t["label"],
                "source_title": source.get("title"),
                "source_date": source.get("date_label"),
                "source_url": source["url"],
                "excerpt": excerpt,
                "status": "未確認",
            })
    return found


# ---------------------------------------------------------------- main
def load_json(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def save_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def kind_of(cfg: dict, title: str, url: str) -> str:
    for k in cfg["kinds"]:
        if re.search(k["label_pattern"], f"{title} {url}"):
            return k["kind"]
    return "other"


def slug_for(url: str) -> str:
    p = urllib.parse.urlsplit(url)
    name = Path(p.path).stem
    return f"{hashlib.sha1(url.encode()).hexdigest()[:8]}-{re.sub(r'[^A-Za-z0-9_-]', '', name)[:40]}"


def run(root: Path, cfg: dict, offline_dir: Path | None = None, rematch: bool = False) -> int:
    out = root / cfg["out_dir"]
    manifest_path, cand_path = out / "manifest.json", out / "candidates.json"
    manifest = load_json(manifest_path, {"pages": {}, "pdfs": {}})
    candidates = load_json(cand_path, [])
    known_ids = {c["id"] for c in candidates}
    fetcher = PoliteFetcher(cfg["user_agent"], cfg["min_interval_sec"], cfg["timeout_sec"])
    changes: list[str] = []
    errors: list[str] = []
    stamp = now_iso()

    # 1. ページを読んで PDF の一覧を作る
    listed: dict[str, dict] = {}
    for page in cfg["pages"]:
        try:
            if offline_dir:
                html = (offline_dir / f"{page['id']}.html").read_text(encoding="utf-8")
            else:
                _, body, _ = fetcher.get(page["url"])
                html = body.decode("utf-8", "replace")
        except Exception as e:  # 1ページ失敗しても他は続ける
            errors.append(f"ページを読めませんでした: {page['url']} ({e})")
            continue
        links = extract_pdf_links(html, page["url"], page.get("pdf_filter"))
        manifest["pages"][page["id"]] = {"url": page["url"], "checked": stamp, "pdf_count": len(links)}
        for link in links:
            listed.setdefault(link["url"], {**link, "page": page["id"]})

    # 2. PDF を取りに行く（新規・更新のみ保存）
    for url, link in listed.items():
        rec = manifest["pdfs"].get(url)
        kind = kind_of(cfg, link["title"], url)
        if rec is None:
            rec = {"url": url, "first_seen": stamp, "kind": kind}
        rec.update({"title": link["title"] or rec.get("title"), "page": link["page"], "last_listed": stamp, "kind": kind})
        old_date = rec.get("date_label")
        rec["date_label"] = link["date_label"] or old_date
        if old_date and link["date_label"] and old_date != link["date_label"]:
            changes.append(f"- 日付の表示が変わりました: **{rec['title']}** {old_date} → {link['date_label']}")
        slug = slug_for(url)
        # 公開リポジトリに載せるのはマップの文字だけ。広報紙などの文字とPDFは保存しない（.gitignore）
        txt_dir = "text-map" if kind == "map" else "text"
        txt_path = out / txt_dir / f"{slug}.txt"
        need_text = rematch and not txt_path.exists()  # 手元に文字がなければ取り直す
        try:
            if offline_dir:
                local = offline_dir / Path(urllib.parse.urlsplit(url).path).name
                status, body, headers = (200, local.read_bytes(), {}) if local.exists() else (404, None, {})
            elif need_text:
                status, body, headers = fetcher.get(url)
            else:
                status, body, headers = fetcher.get(url, rec.get("etag"), rec.get("last_modified"))
        except Exception as e:
            errors.append(f"PDFを読めませんでした: {url} ({e})")
            manifest["pdfs"][url] = rec
            continue
        rec["last_checked"] = stamp
        if status == 304 or body is None:
            manifest["pdfs"][url] = rec
            continue
        rec["etag"], rec["last_modified"] = headers.get("ETag"), headers.get("Last-Modified")
        sha = hashlib.sha256(body).hexdigest()
        is_new = "sha256" not in rec
        changed = sha != rec.get("sha256")
        if changed or need_text:
            pdf_path = out / "pdf" / f"{slug}.pdf"
            pdf_path.parent.mkdir(parents=True, exist_ok=True)
            txt_path.parent.mkdir(parents=True, exist_ok=True)
            old_text = txt_path.read_text(encoding="utf-8") if txt_path.exists() else ""
            pdf_path.write_bytes(body)
            text = pdf_to_text(pdf_path)
            txt_path.write_text(text, encoding="utf-8")
            chars = len(norm(text))
            rec.update({"sha256": sha, "text_file": str(txt_path.relative_to(root)), "text_chars": chars,
                        "needs_ocr": chars < 300})
            rec.pop("file", None)
            rec["_rematch"] = True
        if changed:
            rec["last_changed"] = stamp
            verb = "新しいPDF" if is_new else "中身が変わったPDF"
            changes.append(f"- {verb}: **{rec['title']}**（{rec.get('date_label') or '日付なし'}） {url}")
            if rec["needs_ocr"]:
                changes.append("  - 文字がほとんど取り出せませんでした（画像のPDF）。人が目で確認してください。")
            if not is_new and rec["kind"] == "map" and old_text:
                diff = list(difflib.unified_diff(old_text.splitlines(), text.splitlines(), "前の版", "新しい版", n=0, lineterm=""))
                if diff:
                    changes.append("  - おでかけマップの文字の差分（先頭60行）:\n\n```diff\n" + "\n".join(diff[:60]) + "\n```")
        manifest["pdfs"][url] = rec

    for url, rec in manifest["pdfs"].items():
        if url not in listed and not rec.get("delisted"):
            rec["delisted"] = stamp
            changes.append(f"- ページから消えたPDF: **{rec.get('title')}** {url}")
        elif url in listed:
            rec.pop("delisted", None)

    # 3. 補足候補を探す（おでかけマップ自体は除く）
    targets, target_src = load_targets(cfg, root)
    new_cands = []
    for url, rec in manifest["pdfs"].items():
        if not (rec.pop("_rematch", False) or rematch) or rec["kind"] == "map" or not rec.get("text_file") \
                or not (root / rec["text_file"]).exists():
            continue
        text = (root / rec["text_file"]).read_text(encoding="utf-8")
        for c in find_candidates(text, targets, rec):
            if c["id"] not in known_ids:
                c["found"] = stamp
                candidates.append(c)
                known_ids.add(c["id"])
                new_cands.append(c)
    if new_cands:
        changes.append(f"- 新しい補足候補: {len(new_cands)}件（照合に使った一覧: {target_src}）")
        for c in new_cands[:30]:
            first = squash(c["excerpt"])[:70]
            changes.append(f"  - {c['matched']} ← {c['source_title']}：「{first}…」")
        if len(new_cands) > 30:
            changes.append(f"  - ほか {len(new_cands) - 30}件は candidates.json を見てください")

    manifest["last_run"] = stamp
    save_json(manifest_path, manifest)
    save_json(cand_path, candidates)

    report = out / "changes.md"
    body = []
    if changes:
        body += [f"## 包括センターの情報に変化がありました（{stamp[:10]}）", "", *changes, ""]
    if errors:
        body += ["### 読めなかったもの", "", *[f"- {e}" for e in errors], ""]
    if body:
        body += ["補足候補は `data/collector/candidates.json` にあります。使うものは status を「採用」に、使わないものは「不採用」にしてください。印刷物には「採用」になったものだけが使われます。"]
    report.write_text("\n".join(body), encoding="utf-8")
    print("\n".join(body) if body else "変化はありませんでした。")
    # ページがひとつも読めなかったときだけ失敗扱い（Actions で気づけるように）
    return 1 if errors and not manifest["pages"] else 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=Path(__file__).resolve().parent.parent, type=Path)
    ap.add_argument("--offline", type=Path, help="ネットに出ず、このフォルダの HTML/PDF を使う（テスト用）")
    ap.add_argument("--rematch", action="store_true", help="保存済みの全PDFで補足候補を探し直す")
    a = ap.parse_args()
    cfg = json.loads((a.root / "collector" / "config.json").read_text(encoding="utf-8"))
    sys.exit(run(a.root, cfg, a.offline, a.rematch))


if __name__ == "__main__":
    main()
