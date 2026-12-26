"""Check the entry point, browser-only contribution and installed assets."""

from importlib.metadata import distribution
import json
from types import SimpleNamespace
import unittest


class InstalledTests(unittest.TestCase):
    def setUp(self):
        package = distribution("deerflow-extension-notebook-preview")
        (entry,) = package.entry_points.select(group="deerflow.extensions")
        self.assertEqual(entry.name, "notebook-preview")
        self.install = entry.load()
        self.installed = package.locate_file("deerflow_extension_notebook_preview")
        self.items = []
        self.registry = SimpleNamespace(
            plugin=lambda item: self.items.append(item) or True
        )

    def test_assets_and_permissions(self):
        self.install(self.registry, {})
        (item,) = self.items
        self.assertEqual(item.namespace, "notebook-preview")
        self.assertTrue(item.enabled)
        self.assertFalse(item.backend or item.tools)
        root = item.frontend.root
        self.assertEqual(item.frontend.module, item.namespace)
        spec = json.loads((self.installed / "ui_manifest.json").read_bytes())
        self.assertEqual(spec["entry"], "static/dist/index.mjs")
        self.assertIn("static/dist/parse.mjs", spec["files"])
        self.assertIn("static/dist/workspace.mjs", spec["files"])
        self.assertIn("static/dist/single.mjs", spec["files"])
        self.assertIn("static/dist/links.mjs", spec["files"])
        self.assertIn("static/dist/trace.mjs", spec["files"])
        self.assertIn("static/dist/metric-path.mjs", spec["files"])
        self.assertIn("static/dist/example-notes.mjs", spec["files"])
        self.assertIn("static/dist/interval.mjs", spec["files"])
        self.assertIn("static/dist/operands.mjs", spec["files"])
        self.assertIn("static/dist/precomputed.mjs", spec["files"])
        self.assertIn("static/dist/scorecard.mjs", spec["files"])
        self.assertIn("static/dist/vector-path.mjs", spec["files"])
        self.assertIn("static/dist/heatmap.mjs", spec["files"])
        self.assertIn("static/dist/walkthrough.mjs", spec["files"])
        self.assertIn("static/dist/single-view.mjs", spec["files"])
        self.assertIn("static/dist/replay.mjs", spec["files"])
        self.assertIn("static/dist/findings.mjs", spec["files"])
        self.assertIn("static/dist/chart.mjs", spec["files"])
        self.assertIn("static/dist/signals.mjs", spec["files"])
        self.assertIn("static/dist/classification.mjs", spec["files"])
        self.assertIn("static/dist/audit.mjs", spec["files"])
        for f in spec["files"]:
            self.assertEqual((self.installed / f).read_bytes(), (root / f).read_bytes())
        self.assertEqual(
            json.loads((root / "deerflow-extension.json").read_bytes())["id"],
            item.namespace,
        )

    def test_disable_and_reject_invalid_settings(self):
        self.install(self.registry, {"enabled": False})
        self.assertFalse(self.items[0].enabled)
        with self.assertRaises(ValueError):
            self.install(self.registry, {"enabled": "false"})
        with self.assertRaises(RuntimeError):
            self.install(SimpleNamespace(plugin=lambda item: False), {})


if __name__ == "__main__":
    unittest.main()
