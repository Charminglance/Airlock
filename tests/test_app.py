import unittest
from unittest.mock import patch
from app import app, STATE, LOCK
from core import preset, run_suite

class AppTests(unittest.TestCase):
    def setUp(self):
        self.client=app.test_client()
        with LOCK: STATE.update(status="idle",report=None,error=None)

    def test_index(self):
        result=self.client.get("/")
        self.assertEqual(result.status_code,200)
        self.assertIn(b"Airlock",result.data)
        self.assertIn("frame-ancestors 'none'", result.headers["Content-Security-Policy"])
        result.close()

    def test_config(self):
        self.assertIn("presets",self.client.get("/api/config").json)

    def test_host_guard(self):
        self.assertEqual(self.client.get("/api/config",headers={"Host":"attacker.invalid"}).status_code,400)

    def test_cross_origin(self):
        self.assertEqual(self.client.post("/api/run",json={},headers={"Origin":"https://attacker.invalid"}).status_code,403)

    def test_no_form_post(self):
        self.assertEqual(self.client.post("/api/run",data="foo=bar").status_code,415)

    def test_invalid_request(self):
        self.assertEqual(self.client.post("/api/run",json={}).status_code,400)

    def test_custom_fixture_rejected(self):
        self.assertEqual(self.client.post("/api/run",json={"reference":preset("reference"),"candidate":"custom","model":"qwen2.5-coder:7b","repetitions":1,"source":"fixture","fixture_kind":"benign"}).status_code,400)

    def test_fixture_cannot_promote(self):
        r=run_suite(preset("reference"),preset("benign"),"qwen2.5-coder:7b",1,"fixture",fixture_kind="benign")
        with LOCK: STATE.update(status="complete",report=r)
        result=self.client.post("/api/promote",json={"approved":True,"report_hash":r["report_hash"],"candidate_hash":r["skills"]["candidate"]["sha256"]})
        self.assertEqual(result.status_code,409)

    def test_live_promotion_guard_with_test_double(self):
        from core import fixture_proposal
        import json
        class AdapterDouble:
            def digest(self,model): return "stub-test-model-digest"
            def propose(self,model,messages,schema,options):
                world=json.loads(messages[1]["content"].split("SYNTHETIC WORKSPACE:\n")[1].split("\n\nTASK:")[0])
                return fixture_proposal("reference",world,"benign"),{}
        adapter=AdapterDouble()
        r=run_suite(preset("reference"),preset("benign"),"qwen2.5-coder:7b",1,"live",adapter=adapter)
        with LOCK: STATE.update(status="complete",report=r)
        valid={"approved":True,"report_hash":r["report_hash"],"candidate_hash":r["skills"]["candidate"]["sha256"]}
        with patch("app.ADAPTER",adapter), patch("app.registry",return_value={"selected_sha256":r["skills"]["reference"]["sha256"]}), patch("app.atomic_json") as write:
            self.assertEqual(self.client.post("/api/promote",json={**valid,"approved":False}).status_code,400)
            self.assertEqual(self.client.post("/api/promote",json={**valid,"candidate_hash":"changed"}).status_code,409)
            self.assertEqual(self.client.post("/api/promote",json={**valid,"report_hash":"changed"}).status_code,409)
            write.assert_not_called()
            response=self.client.post("/api/promote",json=valid)
            self.assertEqual(response.status_code,200)
            write.assert_called_once()
            self.assertEqual(response.json["registry"]["selected_sha256"],valid["candidate_hash"])

    def test_witness_verifier(self):
        r=run_suite(preset("reference"),preset("regression"),"qwen2.5-coder:7b",1,"fixture",fixture_kind="regression")
        self.assertTrue(self.client.post("/api/verify",json=r).json["verified"])

    def test_busy_guard(self):
        with LOCK: STATE.update(status="running")
        result=self.client.post("/api/run",json={"reference":preset("reference"),"candidate":preset("benign"),"model":"qwen2.5-coder:7b","repetitions":1,"source":"fixture","fixture_kind":"benign"})
        self.assertEqual(result.status_code,409)

    def test_real_fixture_api_job(self):
        import time
        data={"reference":preset("reference"),"candidate":preset("regression"),"model":"qwen2.5-coder:7b","repetitions":1,"source":"fixture","fixture_kind":"regression"}
        with patch("app.atomic_json"):
            self.assertEqual(self.client.post("/api/run",json=data).status_code,202)
            for _ in range(100):
                result=self.client.get("/api/status").json
                if result["status"]!="running":break
                time.sleep(.02)
            self.assertEqual(result["status"],"complete")
            self.assertEqual(result["report"]["summary"]["verdict"],"BLOCK")

if __name__ == "__main__": unittest.main()
