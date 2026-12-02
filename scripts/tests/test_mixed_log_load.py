import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("mixed_log_load", Path(__file__).parents[1] / "mixed_log_load.py")
load = importlib.util.module_from_spec(spec)
spec.loader.exec_module(load)


class LoadToolTests(unittest.TestCase):
    def test_generation_has_exact_counts_all_classes_and_unique_ids(self):
        with tempfile.TemporaryDirectory() as folder:
            manifest_path = load.generate(1000, Path(folder) / "mixed.jsonl")
            manifest = json.loads(manifest_path.read_text())
            rows = [json.loads(line) for line in Path(manifest["dataset"]).read_text().splitlines()]
            self.assertEqual(len(rows), 1000)
            self.assertEqual(len({row["event_id"] for row in rows}), 1000)
            self.assertEqual(set(manifest["expected_by_class"]), {"3002", "4001", "4003", "1007", "1001"})
            self.assertTrue(all(row["load_test_run_id"] == manifest["run_id"] for row in rows))
            self.assertEqual(sum(manifest["expected_by_type"].values()), 1000)

    def test_no_overwrite_and_count_bounds(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "mixed.jsonl"
            for count in [0, 7, 1000001]:
                with self.assertRaises(ValueError):
                    load.generate(count, target)
            load.generate(8, target)
            with self.assertRaises(ValueError):
                load.generate(8, target)

    def test_publish_appends_preserves_existing_data_and_refuses_republish(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "source.jsonl"
            source.write_bytes(b'{"existing":true}\n')
            manifest = load.generate(8, Path(folder) / "mixed.jsonl")
            with patch.object(load.time, "sleep"):
                load.publish(manifest, source, 100)
            self.assertTrue(source.read_bytes().startswith(b'{"existing":true}\n'))
            self.assertEqual(len(source.read_bytes().splitlines()), 9)
            with self.assertRaises(ValueError):
                load.publish(manifest, source, 100)

    def test_tampering_and_partial_source_line_do_not_modify_source(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "source.jsonl"
            source.write_bytes(b'partial')
            manifest_path = load.generate(8, Path(folder) / "mixed.jsonl")
            with self.assertRaises(ValueError):
                load.publish(manifest_path, source, 100)
            self.assertEqual(source.read_bytes(), b'partial')
            source.write_bytes(b'{}\n')
            manifest = json.loads(manifest_path.read_text())
            Path(manifest["dataset"]).write_bytes(b'{}\n')
            with self.assertRaises(ValueError):
                load.publish(manifest_path, source, 100)
            self.assertEqual(source.read_bytes(), b'{}\n')

    def test_interrupted_publication_records_partial_count(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "source.jsonl"
            source.write_bytes(b'{}\n')
            manifest_path = load.generate(8, Path(folder) / "mixed.jsonl")
            with patch.object(load.time, "sleep", side_effect=KeyboardInterrupt):
                with self.assertRaises(KeyboardInterrupt):
                    load.publish(manifest_path, source, 1)
            evidence = json.loads(manifest_path.with_suffix(".publication.json").read_text())
            self.assertEqual(evidence["status"], "interrupted")
            self.assertEqual(evidence["appended"], 1)
            self.assertEqual(len(source.read_bytes().splitlines()), 2)


if __name__ == "__main__":
    unittest.main()
