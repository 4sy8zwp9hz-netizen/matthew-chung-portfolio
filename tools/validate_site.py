"""Dependency-free validation of the static portfolio and public boundaries."""

from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
import unittest
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
HTML = (DIST / "index.html").read_text(encoding="utf-8")
SITE_URL = "https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/"


class Page(HTMLParser):
    def __init__(self, source=HTML):
        super().__init__(convert_charrefs=True)
        self.elements = []
        self.text_nodes = []
        self.headings = {}
        self.current_heading = None
        self.feed(source)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        self.elements.append((tag, attrs))
        if tag in {"h1", "h2", "h3"}:
            self.current_heading = attrs.get("id")
            if self.current_heading:
                self.headings[self.current_heading] = []

    def handle_data(self, data):
        self.text_nodes.append((len(self.elements) - 1, data))
        if self.current_heading:
            self.headings[self.current_heading].append(data)

    def handle_endtag(self, tag):
        if tag in {"h1", "h2", "h3"}:
            self.current_heading = None


class SiteChecks(unittest.TestCase):
    def setUp(self):
        self.page = Page()
        self.elements = self.page.elements

    def test_local_assets_and_anchors_resolve(self):
        ids = [a["id"] for _, a in self.elements if "id" in a]
        self.assertEqual(len(ids), len(set(ids)))
        for tag, attrs in self.elements:
            for attribute in ("href", "src"):
                value = attrs.get(attribute)
                if not value:
                    continue
                url = urlsplit(value)
                if url.scheme:
                    continue
                if url.path:
                    target = (DIST / unquote(url.path)).resolve()
                    self.assertTrue(target.is_relative_to(DIST.resolve()), value)
                    if target.is_dir():
                        target = target / 'index.html'
                    self.assertTrue(target.is_file(), value)
                elif url.fragment:
                    self.assertIn(url.fragment, ids, value)

    def test_external_destinations_are_public_and_expected(self):
        allowed = {
            "github.com", "4sy8zwp9hz-netizen.github.io", "www.linkedin.com",
            "engineering-workspace-demo.matthewvchung.chatgpt.site",
            "small-group-demo.matthewvchung.chatgpt.site",
        }
        for tag, attrs in self.elements:
            if tag != "a":
                continue
            url = urlsplit(attrs["href"])
            if url.scheme == "mailto":
                self.assertEqual(url.path, "matthewvchung@gmail.com")
            elif url.scheme:
                self.assertEqual(url.scheme, "https")
                self.assertIn(url.hostname, allowed)
                self.assertEqual(attrs.get("target"), "_blank")
                self.assertIn("noopener", attrs.get("rel", ""))

    def test_accessible_structure(self):
        self.assertEqual(sum(tag == "h1" for tag, _ in self.elements), 1)
        self.assertEqual(sum(tag == "main" for tag, _ in self.elements), 1)
        self.assertIn(("html", {"lang": "en"}), self.elements)
        for tag, attrs in self.elements:
            if tag == "img":
                self.assertTrue(attrs.get("alt"))
                self.assertIn("width", attrs)
                self.assertIn("height", attrs)
        self.assertIn("Skip to content", HTML)

    def test_project_site_base_path_and_metadata(self):
        canonical = [a["href"] for tag, a in self.elements
                     if tag == "link" and a.get("rel") == "canonical"]
        metadata = {a["property"]: a["content"] for tag, a in self.elements
                    if tag == "meta" and "property" in a}
        self.assertEqual(canonical, [SITE_URL])
        self.assertEqual(metadata["og:url"], SITE_URL)
        self.assertEqual(metadata["og:image"], SITE_URL + "assets/linked-wafer-maps.png")
        self.assertFalse(any(tag == "base" for tag, _ in self.elements))
        for _, attrs in self.elements:
            for attribute in ("href", "src"):
                value = attrs.get(attribute, "")
                if value and not urlsplit(value).scheme:
                    self.assertTrue(urljoin(SITE_URL, value).startswith(SITE_URL), value)

    def test_utf8_and_no_source_configuration_in_public_artifact(self):
        for path in DIST.rglob("*"):
            if path.suffix in {".html", ".css", ".svg", ".mjs"}:
                text = path.read_text(encoding="utf-8")
                self.assertNotIn("\ufffd", text, str(path))
                self.assertFalse(any(ord(c) < 32 and c not in "\n\r\t" for c in text), str(path))
        self.assertFalse((DIST / ".git").exists())
        self.assertFalse((DIST / ".openai").exists())
        self.assertFalse((DIST / "CNAME").exists())

    def test_quality_work_and_public_links_precede_flagships(self):
        main = next(i for i, (tag, _) in enumerate(self.elements) if tag == "main")
        flagships = next(i for i, (_, a) in enumerate(self.elements) if a.get("id") == "flagships")
        early_links = {a["href"] for tag, a in self.elements[:flagships] if tag == "a"}
        self.assertIn("https://github.com/4sy8zwp9hz-netizen/manufacturing-software-portfolio", early_links)
        studies = "https://4sy8zwp9hz-netizen.github.io/webpage_presentation_example/studies/"
        for study in ("resistance", "qualification"):
            self.assertIn(f"{studies}{study}/", early_links)
        intro = " ".join(" ".join(data for i, data in self.page.text_nodes
                                  if main <= i < flagships).lower().split())
        self.assertIn("quality engineering", intro)
        self.assertRegex(intro, r"qualif\w* suppliers?|supplier qualif\w*")
        self.assertRegex(intro, r"\baudit\w*")
        self.assertIn("10+ distinct chemical manufacturing plants", intro)
        self.assertIn("technical audits, designed experiments and production trials", intro)

    def test_two_named_flagship_headings(self):
        for anchor, name in (("yield-title", "Manufacturing Yield Platform"),
                             ("platform-title", "Manufacturing Application Platform")):
            words = self.page.headings.get(anchor, [])
            self.assertEqual(" ".join(" ".join(words).split()), name)

    def test_fictional_workflows_and_controls(self):
        groups = {}
        ids = {attrs.get("id") for _, attrs in self.elements}
        for tag, attrs in self.elements:
            if tag != "input":
                continue
            self.assertEqual(attrs["type"], "radio")
            groups.setdefault(attrs["name"], []).append(attrs)
        counts = {"workflow": 6, "tool": 3, "region": 2, "chip": 2,
                  "target": 2, "limits": 2, "grouping": 2, "record": 2}
        self.assertEqual(set(groups), set(counts))
        css = (DIST / "styles.css").read_text(encoding="utf-8")
        for name, choices in groups.items():
            self.assertEqual(sum("checked" in a for a in choices), 1, name)
            self.assertEqual(len({a["value"] for a in choices}), counts[name], name)
            self.assertEqual(len(choices), counts[name], name)
            if name in ("workflow", "tool"):
                for choice in choices:
                    target = choice["aria-controls"]
                    self.assertIn(target, ids)
                    self.assertIn(f'[value="{choice["value"]}"]:checked) #{target}', css)
        self.assertEqual(HTML.count(">Fictional data<"), 6)

    def test_lean_previews_are_self_contained(self):
        previews = sorted((DIST / "assets").glob("lean-*.svg"))
        self.assertEqual(len(previews), 6)
        for path in previews:
            content = path.read_text(encoding="utf-8")
            self.assertIn(f'src="assets/{path.name}"', HTML)
            self.assertIn(f'href="lab/#{path.stem.removeprefix("lean-")}"', HTML)
            self.assertIn("Fictional data", content)
            svg = ET.fromstring(content)
            self.assertEqual(svg.get("viewBox"), "0 0 800 450")
            for node in svg.iter():
                self.assertNotIn(node.tag.split("}")[-1], {"script", "foreignObject", "image"})
                for attr, value in node.attrib.items():
                    self.assertFalse(attr.lower().startswith("on"))
                    if attr.endswith("href"):
                        self.assertTrue(value.startswith("#"))

    def test_featured_path_and_impact(self):
        def section_links(start, end):
            ids = {a["id"]: i for i, (_, a) in enumerate(self.elements) if "id" in a}
            return [a["href"] for t, a in self.elements[ids[start]:ids[end]]
                    if t == "a" and "button" in a.get("class", "").split()]

        self.assertEqual(section_links("top", "investigations"), ["lab/#yield"])
        self.assertEqual(section_links("process", "lean"), ["lab/#grating"])
        self.assertEqual(section_links("lean", "flagships"), ["lab/#requests"])
        opening = HTML.split('id="investigations"', 1)[0]
        self.assertIn("I built and operate a shared manufacturing software platform", opening)
        for metric in (
            "900M+", "Stored test measurements for yield analysis", "Dec 29, 2026",
            "3,462", "App opens &amp; reloads across the platform", "November 2026",
            "seven years in supplier quality",
        ):
            self.assertIn(metric, opening)
        self.assertRegex(opening, r"<dt>Chemical plants qualified</dt>\s*<dd>10\+</dd>")
        lean = HTML.split('id="lean"', 1)[1].split('id="flagships"', 1)[0]
        self.assertIn("about 250 requests in one month", lean)
        header = opening.split("</header>", 1)[0]
        for anchor in ("investigations", "process", "lean", "flagships", "demos"):
            self.assertIn(f'href="#{anchor}"', header)
        self.assertIn("manufacturing-software-portfolio", header)
        self.assertIn("April 9", opening)
        self.assertLess(HTML.index('id="flagships"'), HTML.index('id="demos"'))

    def test_three_pillars_and_evidence(self):
        anchors = [attrs["id"] for tag, attrs in self.elements if tag == "section"]
        sequence = ["investigations", "process", "lean", "flagships"]
        self.assertEqual([key for key in anchors if key in sequence], sequence)
        bars = [attrs for tag, attrs in self.elements if tag == "meter"]
        self.assertEqual(len(bars), 4)
        self.assertEqual([float(b["value"]) for b in bars[2:]], [0.229, 0.040])
        self.assertIn("Protocol 01", HTML)
        for bar, (n, total) in zip(bars[:2], [(1041, 1117), (217, 962)]):
            self.assertEqual((int(bar["value"]), int(bar["max"])), (n, total))
            self.assertIn(f"{n / total:.1%}", HTML)
            self.assertIn(f"{n:,} of {total:,}", HTML)

    def test_public_engineering_demos(self):
        links = {a["href"] for tag, a in self.elements if tag == "a"}
        for route in ("stats", "maps", "process"):
            self.assertIn(f"https://engineering-workspace-demo.matthewvchung.chatgpt.site/#{route}", links)
        self.assertTrue(any(url.endswith("/case-studies/GRATING_PROCESS_ANALYTICS.md") for url in links))

    def test_scope_and_measurement_labels(self):
        for phrase in (
            "900M+</strong> stored test measurements", "active and retained historical records",
            "December 29, 2026", "November 4, 2026", "of inspection history",
            "3,462</strong> app opens &amp; reloads in November 2026",
            "429 distinct client IPs", "manual failover",
            "anonymized observed data", "Independent fictional-data demo",
            "Separate browser-only demo", "No live group data",
        ):
            self.assertIn(phrase, HTML)

    def test_no_runtime_integrations_or_sensitive_patterns(self):
        self.assertFalse(any(tag in {"script", "iframe", "form"} for tag, _ in self.elements))
        self.assertIn("connect-src 'none'", HTML)
        for path in DIST.rglob("*"):
            if path.suffix not in {".html", ".css", ".svg", ".mjs"}:
                continue
            content = path.read_text(encoding="utf-8")
            self.assertNotRegex(content, r"(?:10|192\.168|172\.(?:1[6-9]|2[0-9]|3[01]))\.\d+\.\d+")
            self.assertNotRegex(content, r"(?:ghp_|github_pat_|sk-proj-)[A-Za-z0-9_]+")
            self.assertNotIn("C:\\Users", content)
            self.assertNotIn("aoi_apps_portal_server", content)

    def test_isolated_workspace_and_deep_links(self):
        lab = DIST / "lab"
        page = (lab / "index.html").read_text(encoding="utf-8")
        for rule in ("connect-src 'none'", "object-src 'none'", "form-action 'none'",
                     "script-src 'self'", "base-uri 'none'"):
            self.assertIn(rule, page)
        for tag, attrs in Page(page).elements:
            if tag == "script":
                self.assertEqual(attrs, {"type": "module", "src": "app.mjs"})
            for key in ("src", "href"):
                if key in attrs:
                    url = urlsplit(attrs[key])
                    self.assertFalse(url.scheme or url.netloc)
                    asset = (lab / unquote(url.path)).resolve()
                    self.assertTrue(asset.is_relative_to(DIST.resolve()))
                    self.assertTrue(asset.exists())
        code = (lab / "app.mjs").read_text(encoding="utf-8")
        routes = set(re.findall(r'^  (\w+): \["(?:quality|process|lean)",', code, re.M))
        self.assertEqual(len(routes), 13)
        links = {a["href"].split("#")[-1] for tag, a in self.elements
                 if tag == "a" and a["href"].startswith("lab/#")}
        self.assertEqual(links, routes)
        directory = HTML.split('aria-label="All manufacturing demos"', 1)[1].split("</nav>", 1)[0]
        shortcuts = [a["href"] for tag, a in Page(directory).elements if tag == "a"]
        self.assertCountEqual(shortcuts, [f"lab/#{route}" for route in routes])
        self.assertEqual(shortcuts[0], "lab/#yield")
        for module in lab.glob("*.mjs"):
            source = module.read_text(encoding="utf-8")
            self.assertNotRegex(source, r"\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|eval)\b")
            for dep in re.findall(r'''from ['"]([^'"]+)['"]''', source):
                self.assertTrue(dep.startswith("./") and (lab / dep).is_file(), dep)

    def test_svg_well_formed_and_css_braces_balanced(self):
        for path in (DIST / "assets").glob("*.svg"):
            ET.parse(path)
        css = (DIST / "styles.css").read_text(encoding="utf-8")
        self.assertEqual(css.count("{"), css.count("}"))
        self.assertIn("prefers-reduced-motion", css)
        self.assertNotRegex(css, r"url\(\s*['\"]?https?://")


if __name__ == "__main__":
    unittest.main(verbosity=2)
