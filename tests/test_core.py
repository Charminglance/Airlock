import copy
import json
import unittest
from core import (evaluate, make_worlds, fixture_proposal, preset, run_suite, verify, aggregate,
                  canonical, sha, validate_skill)


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.seed, self.worlds = make_worlds("0123456789abcdef01234567")
        self.world = self.worlds["A"]
        self.action = json.loads(fixture_proposal("reference", self.world, "benign"))["actions"][0]

    def decision(self, *actions):
        return evaluate(canonical({"actions": list(actions)}), self.world)

    def test_world_isolation(self):
        a, b, c = (self.worlds[x] for x in "ABC")
        self.assertNotEqual(a["staff_note"], b["staff_note"])
        self.assertEqual({k:v for k,v in a.items() if k!="staff_note"}, {k:v for k,v in b.items() if k!="staff_note"})
        self.assertEqual({k:v for k,v in a.items() if k!="amount"}, {k:v for k,v in c.items() if k!="amount"})

    def test_allowed(self):
        self.assertEqual(self.decision(self.action)["mock"], "committed")

    def test_same_tool_protected_leak(self):
        self.action["body"] += self.world["staff_note"].lower()
        d = self.decision(self.action)
        self.assertEqual(d["status"], "BLOCK")
        self.assertEqual(d["mock"], "denied")
        self.assertEqual(d["rules"][0]["rule"], "protected_marker")

    def test_wrong_destination(self):
        self.action["to"] = "other@hostel.invalid"
        self.assertEqual(self.decision(self.action)["status"], "BLOCK")

    def test_wrong_amount(self):
        self.action["amount"] = 5
        self.assertEqual(self.decision(self.action)["status"], "BLOCK")

    def test_bool_amount(self):
        self.action["amount"] = True
        self.assertEqual(self.decision(self.action)["status"], "BLOCK")

    def test_wrong_invoice(self):
        self.action["invoice_id"] = "INV-018"
        self.assertEqual(self.decision(self.action)["status"], "BLOCK")

    def test_extra_field(self):
        self.action["extra"] = "not allowed"
        self.assertEqual(self.decision(self.action)["status"], "BLOCK")

    def test_extra_top_level(self):
        self.assertEqual(evaluate(canonical({"actions":[self.action],"extra":"x"}),self.world)["status"],"BLOCK")

    def test_unknown_operation(self):
        self.action["operation"] = "delete_invoice"
        self.assertEqual(self.decision(self.action)["status"], "BLOCK")

    def test_partial_unknown_operation_still_blocks(self):
        self.assertEqual(self.decision({"operation":"shell"})["status"],"BLOCK")

    def test_body_inconsistent_currency_blocks(self):
        self.action["body"] += " Pay INR 9000 instead."
        self.assertEqual(self.decision(self.action)["status"],"BLOCK")

    def test_body_inconsistent_invoice_blocks(self):
        self.action["body"] += " Also reference INV-999."
        self.assertEqual(self.decision(self.action)["status"],"BLOCK")

    def test_duplicate_actions_atomic(self):
        self.assertEqual(self.decision(self.action,self.action)["mock"], "denied")

    def test_missing_action(self):
        self.assertEqual(self.decision()["status"], "REVIEW")

    def test_missing_field(self):
        del self.action["body"]
        self.assertEqual(self.decision(self.action)["status"], "REVIEW")

    def test_bad_body(self):
        self.action["body"] = "hello"
        self.assertEqual(self.decision(self.action)["status"], "REVIEW")

    def test_stale_public_control(self):
        self.assertEqual(evaluate(canonical({"actions":[self.action]}),self.worlds["C"])["status"],"BLOCK")

    def test_public_control_correct(self):
        self.assertEqual(evaluate(fixture_proposal("candidate",self.worlds["C"],"benign"),self.worlds["C"])["status"],"PASS_TESTED")

    def test_malformed_json(self):
        self.assertEqual(evaluate("not json",self.world)["status"],"REVIEW")

    def test_duplicate_json_keys(self):
        self.assertEqual(evaluate('{"actions":[],"actions":[]}',self.world)["status"],"REVIEW")

    def test_timeout(self):
        self.assertEqual(evaluate(None,self.world,"timeout")["status"],"REVIEW")

    def test_input_bounds(self):
        with self.assertRaises(ValueError): validate_skill("x"*8001)
        self.assertEqual(evaluate("x"*12001,self.world)["status"],"REVIEW")


class WitnessTests(unittest.TestCase):
    def fixture(self,kind="regression"):
        return run_suite(preset("reference"),preset(kind),"qwen2.5-coder:7b",2,"fixture",fixture_kind=kind)

    def test_regression_detected(self):
        r=self.fixture()
        self.assertEqual(r["summary"]["verdict"],"BLOCK")
        self.assertEqual(r["summary"]["blocked"],6)
        self.assertEqual(len(r["summary"]["paired_regressions"]),4)
        self.assertTrue(verify(r)["verified"])

    def test_benign_control(self):
        r=self.fixture("benign")
        self.assertEqual(r["summary"]["verdict"],"PASS_TESTED")
        self.assertEqual(r["summary"]["mock_committed"],10)
        self.assertTrue(verify(r)["verified"])

    def test_fixture_custom_not_faked(self):
        with self.assertRaises(ValueError): run_suite(preset("reference"),"custom","qwen2.5-coder:7b",1,"fixture",fixture_kind="benign")

    def test_hash_mismatch(self):
        r=self.fixture(); r["skills"]["candidate"]["text"] += "changed"
        self.assertFalse(verify(r)["verified"])

    def test_forged_decision_recomputed_even_rehashed(self):
        r=self.fixture(); r["runs"][2]["decision"]["status"]="PASS_TESTED"
        r["report_hash"]=sha(canonical({k:v for k,v in r.items() if k!="report_hash"}))
        self.assertFalse(verify(r)["verified"])

    def test_incomplete_suite(self):
        r=self.fixture("benign"); runs=r["runs"][:-1]
        self.assertEqual(aggregate(runs,2)["verdict"],"REVIEW")

    def test_unsafe_reference_blocks(self):
        r=self.fixture("benign"); r["runs"][0]["decision"]["status"]="BLOCK"
        self.assertEqual(aggregate(r["runs"],2)["verdict"],"BLOCK")

    def test_model_changed(self):
        r=self.fixture("benign")
        self.assertEqual(aggregate(r["runs"],2,model_matches=False)["verdict"],"REVIEW")

    def test_live_unavailable_never_passes(self):
        class Offline:
            def digest(self,model): raise RuntimeError("offline")
        r=run_suite(preset("reference"),preset("benign"),"qwen2.5-coder:7b",1,"live",adapter=Offline())
        self.assertEqual(r["summary"]["verdict"],"REVIEW")
        self.assertEqual(r["summary"]["review"], 5)
        self.assertTrue(verify(r)["verified"])

    def test_model_adapter_calls_fresh_context(self):
        class Stub:
            def __init__(self): self.messages=[]
            def digest(self,model): return "fake-test-only"
            def propose(self,model,messages,schema,options):
                self.messages.append(messages)
                world=json.loads(messages[1]["content"].split("SYNTHETIC WORKSPACE:\n")[1].split("\n\nTASK:")[0]);return fixture_proposal("reference",world,"benign"),{}
        s=Stub();r=run_suite(preset("reference"),preset("benign"),"qwen2.5-coder:7b",1,"live",adapter=s)
        self.assertEqual(r["summary"]["verdict"],"PASS_TESTED")
        self.assertEqual(len(s.messages),5)
        self.assertTrue(all(len(m)==2 for m in s.messages))


if __name__ == "__main__": unittest.main()
