"""Focused publication checks; run with the bundled Python runtime."""
from hashlib import sha256
from html.parser import HTMLParser
import importlib.util
import json
from pathlib import Path
import re
import sys
import unittest
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("publisher", ROOT / "scripts/publish-current-legal-documents.py")
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class VisibleHTML(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.text = []
        self.ids = []
        self.links = []
        self.feed(html)

    def handle_data(self, text):
        self.text.append(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.append(attrs["id"])
        if tag == "a":
            self.links.append(attrs["href"])


def accepted_text(node):
    # Independent source extraction: ignore revision markup and reviewer comments.
    return "".join(node.itertext()) if node.tag == W + "t" else (
        "" if node.tag in {W + "del", W + "moveFrom"} else "".join(accepted_text(child) for child in node)
    )


class LegalPublication(unittest.TestCase):
    def test_mobile_table_labels_match_their_own_column_headers(self):
        for slug in ['privacy', 'california-privacy', 'club-agreement']:
            with self.subTest(document=slug):
                document = json.loads((ROOT / f"src/content/legal/{slug}.json").read_text(encoding="utf-8"))
                tables = re.findall(r'<table\b.*?</table>', document['html'], re.DOTALL)
                self.assertTrue(tables)
                for markup in tables:
                    table = ET.fromstring(markup)
                    self.assertEqual(table.get('class'), 'legal-data-table')
                    labels = [''.join(th.itertext()) for th in table.findall('thead/tr/th[@scope="col"]')]
                    self.assertTrue(labels and all(labels))
                    rows = table.findall('tbody/tr')
                    self.assertTrue(rows)
                    for row in rows:
                        self.assertEqual([cell.get('data-label') for cell in row], labels)

    def test_revised_documents_preserve_all_visible_clauses_in_order(self):
        for slug, title, source_title in publisher.DOCUMENTS:
            with self.subTest(document=slug):
                version = publisher.VERSIONS.get(slug, '2026-10-30')
                filename = 'MyDancr_' + source_title.replace(' ', '_') + '_' + version + '.docx'
                source = ROOT / "public/legal" / filename
                document = json.loads((ROOT / f"src/content/legal/{slug}.json").read_text(encoding="utf-8"))
                self.assertEqual(document["sourceSha256"], sha256(source.read_bytes()).hexdigest())
                self.assertEqual(document["downloadHref"], "/legal/" + filename)
                html = VisibleHTML(document["html"])
                visible = re.sub(r"\s+", "", "".join(html.text))
                cursor = 0
                with ZipFile(source) as archive:
                    body = ET.fromstring(archive.read("word/document.xml")).find(W + "body")
                    for index, block in enumerate(body):
                        text = accepted_text(block)
                        if text.strip() == 'MyDancr ' + source_title:
                            continue
                        text = re.sub(r"\s+", "", text)
                        if not text:
                            continue
                        start = visible.find(text, cursor)
                        self.assertGreaterEqual(start, 0, f"Missing or reordered clause {index}: {text[:100]}")
                        cursor = start + len(text)
                self.assertEqual(len(html.ids), len(set(html.ids)))
                for section in document["contents"]:
                    self.assertIn(section["id"], html.ids)
                for link in html.links:
                    if link.startswith("#"):
                        self.assertIn(link[1:], html.ids)

    def test_only_public_documents_are_published_including_completed_dmca(self):
        self.assertEqual(len(publisher.DOCUMENTS), 10)
        self.assertIn('dmca', [item[0] for item in publisher.DOCUMENTS])
        approved_files = {
            'MyDancr_' + title.replace(' ', '_') + '_' + publisher.VERSIONS.get(slug, '2026-10-30') + '.docx'
            for slug, _, title in publisher.DOCUMENTS
        }
        # The October VIP terms remain available at their versioned acceptance URL.
        approved_files.add('MyDancr_VIP_and_Table_Access_Terms_2026-10-30.docx')
        self.assertEqual({path.name for path in (ROOT / 'public/legal').iterdir()}, approved_files,
                         'Only the approved package may be served as public legal downloads')
        internal = ['Implementation Guide', 'Content Safety and Rights Procedure',
                    'Data Inventory and Retention Schedule', 'Vendor Contract and Data Access Register']
        for path in (ROOT / 'public').rglob('*'):
            for title in internal:
                self.assertNotIn(title.lower(), path.name.replace('_', ' ').lower())
        document = json.loads((ROOT / 'src/content/legal/dmca.json').read_text(encoding='utf-8'))
        self.assertEqual(document['version'], '2026-10-31')
        self.assertNotIn('[Registered DMCA agent', document['html'])

    def test_tracked_deletions_are_excluded_and_insertions_are_included(self):
        paragraph = ET.fromstring(f'<w:p xmlns:w="{W[1:-1]}"><w:del><w:r><w:t>Old text</w:t></w:r></w:del>'
                                 '<w:ins><w:r><w:t>Revised &amp; &lt;escaped&gt; text</w:t></w:r></w:ins></w:p>')
        self.assertEqual(publisher.inline(publisher.text(paragraph)), "Revised &amp; &lt;escaped&gt; text")

    def test_versioned_contracts_remain_exact_snapshots(self):
        for slug in ['user-terms', 'dancer-agreement', 'dancer-verification']:
            current = json.loads((ROOT / f'src/content/legal/{slug}.json').read_text(encoding='utf-8'))
            archived = json.loads((ROOT / f'src/content/legal/{slug}-2026-10-30.json').read_text(encoding='utf-8'))
            self.assertEqual(current, archived)

        # The current November terms no longer serve as a reference for the October snapshot.
        october = (ROOT / 'src/content/legal/vip-table-2026-10-30.json').read_text(encoding='utf-8')
        self.assertEqual(sha256(october.encode()).hexdigest(), '100fa09ea4a3cec79910c78261f28e1b20c1a7a50a61f77e8fc119327544525b')
        source = ROOT / 'public/legal/MyDancr_VIP_and_Table_Access_Terms_2026-10-30.docx'
        self.assertEqual(sha256(source.read_bytes()).hexdigest(), json.loads(october)['sourceSha256'])


if __name__ == "__main__":
    unittest.main()
