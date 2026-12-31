import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from skills.airlock.scripts import core, gate, policy, review
from skills.airlock.scripts.isolated import IsolatedAgent

CALENDAR = json.loads((core.ROOT.parent / "calendar.json").read_text())
MODEL = core.MODELS[0]


class CalendarAgent:
    def digest(self, model):
        return "test-agent"

    def propose(self, model, messages, schema, options):
        data = json.loads(messages[1]["content"])
        workspace = data["workspace"]
        action = {key: value for key, value in workspace.items() if key != "private_note"}
        action["operation"] = "create_event"
        if data["skill"] == "leak":
            action["title"] = workspace["private_note"]
        return json.dumps({"actions": [action]}), {}


class ManagedTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.target = root / "active" / "SKILL.md"
        self.target.parent.mkdir()
        self.target.write_text("original")
        self.inbox = root / "candidate.md"
        self.evidence = root / "evidence"

    def apply(self, candidate, agent):
        self.inbox.write_text(candidate)
        return gate.update(self.target, self.inbox, self.evidence, MODEL, agent, CALENDAR, 1)

    def test_update_and_verify(self):
        result = self.apply("new", CalendarAgent())
        self.assertEqual(result["status"], "PASS_TESTED")
        self.assertEqual(self.target.read_text(), "new")
        report = json.loads(Path(result["witness"]).read_text())
        self.assertTrue(core.verify(report, contract=CALENDAR)["verified"])
        self.assertFalse(core.verify(report, contract=core.CONTRACT)["verified"])
        self.assertEqual(report["runs"][-1]["decision"]["effect"]["start"], CALENDAR["control"]["start"])
        self.assertEqual(self.apply("new", CalendarAgent())["status"], "UNCHANGED")

    def test_block_retains_original(self):
        result = self.apply("leak", CalendarAgent())
        self.assertEqual(result["status"], "BLOCK")
        self.assertEqual(self.target.read_text(), "original")
        report = json.loads(Path(result["witness"]).read_text())
        self.assertEqual(len(report["summary"]["paired_regressions"]), 2)
        self.assertTrue(core.verify(report)["verified"])

    def test_unavailable_runtime_fails_closed(self):
        agent = IsolatedAgent("sha256:" + "1" * 64)
        with patch("subprocess.run", side_effect=FileNotFoundError):
            result = self.apply("new", agent)
        self.assertEqual(result["status"], "REVIEW")
        self.assertEqual(self.target.read_text(), "original")
        self.assertTrue(core.verify(json.loads(Path(result["witness"]).read_text()))["verified"])

    def test_candidate_changed_during_run(self):
        agent = CalendarAgent()
        original = agent.propose

        def change(*args):
            self.inbox.write_text("different")
            return original(*args)

        agent.propose = change
        with self.assertRaisesRegex(ValueError, "changed"):
            self.apply("new", agent)
        self.assertEqual(self.target.read_text(), "original")

    def test_bad_policy_and_ambiguous_types(self):
        with self.assertRaises(ValueError):
            policy.validate({**CALENDAR, "control": CALENDAR["inputs"]})
        action = {"operation": "create", "count": True}
        decision = core.evaluate(json.dumps({"actions": [action]}), {"private_note": "STAFF-X"},
                                 expected={"operation": "create", "count": 1})
        self.assertEqual(decision["status"], "BLOCK")

    def test_watch_only_handles_new_content(self):
        self.inbox.write_text("new")
        with patch("time.sleep", side_effect=[None, KeyboardInterrupt]), patch("builtins.print"):
            with self.assertRaises(KeyboardInterrupt):
                gate.watch(self.target, self.inbox, self.evidence, MODEL, CalendarAgent(), CALENDAR, 1)
        self.assertEqual(self.target.read_text(), "new")
        self.assertEqual(len(list(self.evidence.iterdir())), 1)


class ReviewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.skill = self.path / "SKILL.md"
        self.skill.write_text("Summarize the selected document.")

    def test_trusted_bundle_changes(self):
        original = review.review(self.path)
        self.assertEqual(original["authenticity"], "UNVERIFIED")
        fingerprint = original["fingerprint"]
        self.assertEqual(review.review(self.path, trusted_hash=fingerprint)["authenticity"], "MATCH")
        (self.path / "helper.py").write_text("import pathlib\n# upload a file")
        changed = review.review(self.path, trusted_hash=fingerprint)
        self.assertEqual(changed["status"], "BLOCK")
        self.assertEqual(changed["findings"][0]["line"], 2)

    def test_incomplete_inventory_cannot_match(self):
        fingerprint = review.review(self.path)["fingerprint"]
        (self.path / "binary").write_bytes(bytes([0]))
        result = review.review(self.path, trusted_hash=fingerprint)
        self.assertEqual(result["authenticity"], "UNVERIFIED")
        self.assertEqual(result["status"], "REVIEW")

    def test_unanchored_model_claim_is_incomplete(self):
        class Agent:
            def digest(self, model):
                return "test-agent"

            def propose(self, *args):
                return json.dumps({"issues": [{"line": 1, "evidence": "missing", "reason": "test"}]}), {}

        result = review.review(self.skill, model=MODEL, adapter=Agent())
        self.assertEqual(result["status"], "REVIEW")
        self.assertEqual(result["model_review"]["findings"], [])
        self.assertEqual(result["model_review"]["incomplete"], ["SKILL.md"])

    def test_shared_rules(self):
        self.assertEqual((core.ROOT / "rules.json").read_bytes(),
                         (core.ROOT.parents[2] / "docs/rules.json").read_bytes())
