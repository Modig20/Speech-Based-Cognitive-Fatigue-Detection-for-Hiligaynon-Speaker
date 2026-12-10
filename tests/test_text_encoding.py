from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
MOJIBAKE = (
    "\u00e2\u20ac\u00a6",
    "\u00c2\u00b7",
    "\u00e2\u0153\u201c",
    "\u00e2\u2020\u2018",
    "\u00e2\u2020\u201c",
    "\u00e2\u2020\u2022",
    "\u00e2\u02c6\u2019",
    "\u00e2\u20ac\u201c",
)


class TextEncodingTests(unittest.TestCase):
    def test_app_text_files_are_utf8_without_bom_or_known_mojibake(self):
        paths = [
            *ROOT.joinpath("static").glob("*.js"),
            *ROOT.joinpath("static").glob("*.css"),
            *ROOT.joinpath("templates").glob("*.html"),
            ROOT / "main.py",
        ]
        self.assertTrue(paths, "Expected app text files to be present")

        for path in paths:
            with self.subTest(path=path.relative_to(ROOT)):
                raw = path.read_bytes()
                self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), "UTF-8 BOM found")
                text = raw.decode("utf-8")
                for sequence in MOJIBAKE:
                    self.assertNotIn(sequence, text, f"Mojibake sequence found: {sequence!r}")

    def test_html_templates_declare_utf8(self):
        for path in ROOT.joinpath("templates").glob("*.html"):
            with self.subTest(path=path.relative_to(ROOT)):
                text = path.read_text(encoding="utf-8")
                self.assertRegex(
                    text.lower(),
                    r'<meta\s+charset=["\']utf-8["\']',
                    "Template must declare UTF-8",
                )


if __name__ == "__main__":
    unittest.main()
