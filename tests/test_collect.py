"""オフラインでの動作テスト: python3 -m unittest discover -s tests"""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "collector"))
import collect  # noqa: E402

TOP_HTML = """<html><body>
<section id="sec-area"><h2>地域情報マップ</h2><ul>
<li><a href="/wp3/wp-content/uploads/2026/04/map-kougo.pdf">庚午小学校区おでかけマップ</a><span>2026年07月02日</span></li>
<li><a href="/wp3/wp-content/uploads/2026/04/map-kusatsu.pdf">草津小学校区おでかけマップ 2026年07月02日</a></li>
</ul></section>
<section id="sec-news"><h2>お知らせ</h2><ul>
<li><time>2026年07月17日</time><a href="https://dohen.or.jp/wp3/wp-content/uploads/2026/07/times18.pdf">庚草タイムス 第18号 暮らしや健康に役立つ情報とセンターからのお知らせです。</a></li>
<li><a href="/kougo/about">広島市の取り組み</a></li>
</ul></section></body></html>"""


def make_pdf(path: Path, lines: list[str]) -> None:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    if "wqy" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("wqy", "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", subfontIndex=0))
    c = canvas.Canvas(str(path))
    c.setFont("wqy", 11)
    y = 800
    for line in lines:
        if line:
            c.drawString(40, y, line)
        y -= 30 if not line else 16
    c.save()


MAP_V1 = ["庚午小学校区おでかけマップ 2026年7月現在", "", "② (仮称)みどりの家 毎週火曜10:00～11:00 無料 いきいき百歳体操",
          "", "㉕ 縁側サロン ひなたぼっこ 庚午中央会館 毎週月曜 10:00～11:00", "", "連絡先 広島市庚午地域包括支援センター TEL 507-1210"] * 3
TIMES18 = ["庚草タイムス 第18号", "", "あなたのまちの通いの場「百歳体操」", "庚午みどりの家（西区庚午北2丁目5-5）1階 毎週火曜 10:00～11:00",
           "今年5月に始まったばかりで参加者を募集中です。椅子に座って行う運動なので、誰でも無理なく参加できます。", "",
           "認知症フェスpart5を開催しました", "草津公民館で、ともしびの輪のメンバーや中学生など多くの方が集まりました。", "",
           "いきいき体操は広島銀行庚午支店3階会議室で毎週木曜に行っています。持ち物は飲み物とタオルです。"] * 2


class CollectTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        shutil.copytree(ROOT / "collector", self.tmp / "collector")
        self.site = self.tmp / "site"
        self.site.mkdir()
        (self.site / "kougo-top.html").write_text(TOP_HTML, encoding="utf-8")
        (self.site / "kougo-news.html").write_text("<html><body>なし</body></html>", encoding="utf-8")
        (self.site / "city-ninchisho-cafe.html").write_text("<html></html>", encoding="utf-8")
        make_pdf(self.site / "map-kougo.pdf", MAP_V1)
        make_pdf(self.site / "map-kusatsu.pdf", ["草津小学校区おでかけマップ", "", "① かもめ体操 草津診療所 毎週月 10:00～11:00"] * 4)
        make_pdf(self.site / "times18.pdf", TIMES18)
        self.cfg = json.loads((self.tmp / "collector/config.json").read_text(encoding="utf-8"))
        self.out = self.tmp / "data/collector"

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_once(self):
        collect.run(self.tmp, self.cfg, offline_dir=self.site)
        return (self.out / "changes.md").read_text(encoding="utf-8")

    def test_links_and_dates(self):
        links = {l["url"].rsplit("/", 1)[-1]: l for l in collect.extract_pdf_links(TOP_HTML, "https://dohen.or.jp/kougo/")}
        self.assertEqual(set(links), {"map-kougo.pdf", "map-kusatsu.pdf", "times18.pdf"})
        self.assertEqual(links["map-kougo.pdf"]["date_label"], "2026-07-02")
        self.assertEqual(links["map-kusatsu.pdf"]["title"], "草津小学校区おでかけマップ")
        self.assertEqual(links["times18.pdf"]["date_label"], "2026-07-17")
        self.assertEqual(links["times18.pdf"]["title"], "庚草タイムス 第18号")

    def test_first_run_then_quiet_then_map_change(self):
        first = self.run_once()
        self.assertIn("新しいPDF", first)
        cands = json.loads((self.out / "candidates.json").read_text(encoding="utf-8"))
        matched = {(c["gathering_id"], c["venue_id"]) for c in cands}
        self.assertIn(("kougo-02", "v02"), matched)          # 庚午みどりの家
        self.assertNotIn((None, "v02"), matched)             # 同じ段落で会場だけの候補は重ねない
        self.assertTrue(any(c["matched"] == "広島銀行 庚午支店" for c in cands))  # 会場名で
        self.assertTrue(all(c["status"] == "未確認" for c in cands))
        self.assertFalse(any("おでかけマップ" in (c["source_title"] or "") for c in cands))

        # 2回目は何も変わらない
        self.assertEqual(self.run_once().strip(), "")
        self.assertEqual(len(json.loads((self.out / "candidates.json").read_text(encoding="utf-8"))), len(cands))

        # 人が「採用」にした印は、次の回でも残る
        cands[0]["status"] = "採用"
        (self.out / "candidates.json").write_text(json.dumps(cands, ensure_ascii=False), encoding="utf-8")

        # マップが更新されたら差分が出る
        make_pdf(self.site / "map-kougo.pdf", [l.replace("毎週火曜10:00", "毎週水曜10:00") for l in MAP_V1])
        third = self.run_once()
        self.assertIn("中身が変わったPDF", third)
        self.assertIn("毎週水曜10:00", third)
        after = json.loads((self.out / "candidates.json").read_text(encoding="utf-8"))
        self.assertEqual(after[0]["status"], "採用")

    def test_delisted(self):
        self.run_once()
        (self.site / "kougo-top.html").write_text(TOP_HTML.replace("times18.pdf", "times19.pdf"), encoding="utf-8")
        make_pdf(self.site / "times19.pdf", ["庚草タイムス 第19号", "", "かもめ体操の様子を紹介します。草津診療所で毎週月曜に行っています。"] * 3)
        out = self.run_once()
        self.assertIn("ページから消えたPDF", out)
        self.assertIn("かもめ体操", out)

    def test_public_safety(self):
        self.run_once()
        m = json.loads((self.out / "manifest.json").read_text(encoding="utf-8"))
        for rec in m["pdfs"].values():
            want = "text-map/" if rec["kind"] == "map" else "text/"
            self.assertIn(want, rec["text_file"])
            self.assertNotIn("file", rec)
        self.assertEqual((self.out / ".gitignore").read_text() if (self.out / ".gitignore").exists() else "pdf/\ntext/\n", "pdf/\ntext/\n")
        self.assertEqual(collect.redact("講師は佐藤優子先生、中井さん。ごーこちゃん"), "講師は〇〇先生、〇〇さん。ごーこちゃん")
        self.assertEqual(collect.redact("施設長 岩田 学 氏。名前：大江 亮 職種"), "施設長 〇〇 氏。名前：〇〇 職種")

    def test_rematch_refetches_missing_text(self):
        self.run_once()
        shutil.rmtree(self.out / "text")  # Actions では広報紙の文字は残らない
        (self.out / "candidates.json").write_text("[]", encoding="utf-8")
        collect.run(self.tmp, self.cfg, offline_dir=self.site, rematch=True)
        cands = json.loads((self.out / "candidates.json").read_text(encoding="utf-8"))
        self.assertTrue(cands)

    def test_robots_blocks(self):
        f = collect.PoliteFetcher("test", 0, 5)
        import urllib.robotparser
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(["User-agent: *", "Disallow: /private/"])
        f._robots["https://example.org"] = rp
        self.assertFalse(f.allowed("https://example.org/private/a.pdf"))
        self.assertTrue(f.allowed("https://example.org/a.pdf"))


if __name__ == "__main__":
    unittest.main()
