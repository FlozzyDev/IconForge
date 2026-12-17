import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient
from PIL import Image

from backend.api import dependencies
from backend.api.app import app
from backend.clean_svg import assistant, study

real_popen = subprocess.Popen


class Api(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        (self.root / "assets" / "input_images").mkdir(parents=True)
        Image.new("RGBA", (64, 64), (200, 40, 40, 255)).save(self.root / "assets" / "input_images" / "red.png")
        for patch in (mock.patch.object(dependencies, "get_project_root", lambda: self.root),
                      mock.patch.object(study, "WORK", self.root / "work")):
            patch.start()
            self.addCleanup(patch.stop)
        self.client = TestClient(app)

    def test_the_page_is_told_its_options(self):
        found = self.client.get("/api/work/options").json()
        self.assertEqual([m["id"] for m in found["cutouts"]], ["best", "fast"])
        self.assertTrue(found["assistant_model"])

    def test_an_unknown_cutout_model_is_refused(self):
        reply = self.client.post("/api/work", json={"image": "red.png", "cutout": "u2net"})
        self.assertEqual(reply.status_code, 400)

    def test_a_path_in_the_name_cannot_leave_the_input_folder(self):
        self.assertEqual(self.client.post("/api/work", json={"image": "../../pyproject.toml"}).status_code, 404)
        self.assertEqual(self.client.get("/api/images/input/..%5C..%5Cpyproject.toml").status_code, 404)

    def test_an_upload_lands_in_the_input_folder_as_png(self):
        import io
        buffer = io.BytesIO()
        Image.new("RGB", (30, 20), "blue").save(buffer, "JPEG")
        reply = self.client.post("/api/upload", files={"file": ("../shot.jpg", buffer.getvalue(), "image/jpeg")})
        self.assertEqual(reply.json(), {"filename": "shot.png", "width": 30, "height": 20})
        self.assertIn("shot.png", [i["filename"] for i in self.client.get("/api/images/input").json()])
        bad = self.client.post("/api/upload", files={"file": ("x.png", b"not a picture", "image/png")})
        self.assertEqual(bad.status_code, 400)

    def test_a_picture_is_started_changed_and_downloaded(self):
        started = self.client.post("/api/work", json={"image": "red.png"}).json()
        self.assertEqual(started["name"], "red")
        self.assertIn("<svg", started["svg"])
        self.assertEqual(started["report"]["first"]["nodes"], started["report"]["nodes"])
        self.assertEqual([w["name"] for w in self.client.get("/api/work").json()], ["red"])
        recipe = {**started["recipe"], "palette": ["#00ff00"]}
        changed = self.client.put("/api/work/red/recipe", json={"recipe": recipe}).json()
        self.assertIn('fill="#00ff00"', changed["svg"])
        self.assertEqual(self.client.get("/api/work/red/download/svg").text, changed["svg"])
        self.assertEqual(self.client.get("/api/work/red/download/webp").headers["content-type"], "image/webp")

    def test_a_bad_recipe_is_refused_and_the_old_one_stays(self):
        self.client.post("/api/work", json={"image": "red.png"})
        for recipe in ({"palette": ["red"]}, {"keep": [{"box": [5, 5, 1, 1]}]}, {"settings": {"zoom": 2}}, {"extra": 1}):
            reply = self.client.put("/api/work/red/recipe", json={"recipe": recipe})
            self.assertEqual(reply.status_code, 400, recipe)
        self.assertEqual(self.client.get("/api/work/red").json()["recipe"]["palette"], [])

    def test_work_names_cannot_leave_the_folder(self):
        for name in ("Red", "a.b", "-x", "a" * 80):
            self.assertIn(self.client.get(f"/api/work/{name}").status_code, (404, 405), name)

    def test_a_change_can_be_undone(self):
        started = self.client.post("/api/work", json={"image": "red.png"}).json()
        self.assertEqual(started["undo"], 0)
        changed = self.client.put("/api/work/red/recipe", json={"recipe": {"palette": ["#00ff00"]}}).json()
        self.assertEqual(changed["undo"], 1)
        back = self.client.post("/api/work/red/undo").json()
        self.assertEqual((back["recipe"]["palette"], back["undo"]), ([], 0))
        self.assertEqual(self.client.post("/api/work/red/undo").status_code, 400)

    def test_asking_needs_the_page_header_and_a_local_host(self):
        self.client.post("/api/work", json={"image": "red.png"})
        self.assertEqual(self.client.post("/api/work/red/ask", json={"text": "fewer colours"}).status_code, 403)
        self.assertEqual(self.client.get("/api/work", headers={"Host": "evil.example"}).status_code, 400)

    def test_a_request_runs_claude_code_and_streams_what_it_did(self):
        self.client.post("/api/work", json={"image": "red.png"})
        script = self.root / "fake_claude.py"
        script.write_text(
            "import json, pathlib, sys\n"
            f"pathlib.Path(r'{self.root / 'asked.txt'}').write_text(sys.stdin.read())\n"
            "print(json.dumps({'type': 'system', 'subtype': 'init', 'session_id': 's1'}))\n"
            f"pathlib.Path(r'{self.root / 'work' / 'red' / 'recipe.json'}').write_text(json.dumps({{'palette': ['#0000ff']}}))\n"
            "print(json.dumps({'type': 'assistant', 'message': {'content': [{'type': 'text', 'text': 'Now blue.'}]}}))\n")
        fake = mock.patch.object(assistant.subprocess, "Popen", lambda command, **kw: real_popen([sys.executable, str(script)], **kw))
        with fake, mock.patch.object(assistant.shutil, "which", lambda name: "claude"):
            reply = self.client.post("/api/work/red/ask", json={"text": "make it blue"}, headers={"X-IconForge": "page"})
        lines = [json.loads(line) for line in reply.text.splitlines()]
        self.assertIn({"kind": "say", "text": "Now blue."}, lines)
        self.assertEqual(lines[-1], {"kind": "done", "changed": True})
        after = self.client.get("/api/work/red").json()
        self.assertIn('fill="#0000ff"', after["svg"])
        self.assertEqual(after["undo"], 1)
        self.assertIn("Request: make it blue", (self.root / "asked.txt").read_text())
        with fake, mock.patch.object(assistant.shutil, "which", lambda name: "claude"):
            self.client.post("/api/work/red/ask", json={"polish": True}, headers={"X-IconForge": "page"})
        self.assertIn("first clean-up pass", (self.root / "asked.txt").read_text())

    def test_hand_edits_are_saved_replaced_by_a_trace_and_brought_back_by_undo(self):
        started = self.client.post("/api/work", json={"image": "red.png"}).json()
        edited = started["svg"].replace('fill="#c82828"', 'fill="#123456"')
        self.assertNotEqual(edited, started["svg"])
        saved = self.client.put("/api/work/red/svg", json={"svg": edited}).json()
        self.assertEqual((saved["svg"], saved["report"]["edited"], saved["undo"]), (edited, True, 1))
        self.assertEqual(self.client.get("/api/work/red/download/svg").text, edited)
        traced = self.client.put("/api/work/red/recipe", json={"recipe": {"palette": ["#00ff00"]}}).json()
        self.assertEqual((traced["report"]["edited"], traced["undo"]), (False, 2))
        self.assertNotIn("#123456", traced["svg"])
        back = self.client.post("/api/work/red/undo").json()
        self.assertEqual((back["svg"], back["report"]["edited"], back["undo"]), (edited, True, 1))
        first = self.client.post("/api/work/red/undo").json()
        self.assertEqual((first["svg"], first["report"]["edited"], first["undo"]), (started["svg"], False, 0))

    def test_only_plain_shapes_can_be_saved(self):
        good = self.client.post("/api/work", json={"image": "red.png"}).json()["svg"]
        shape = good.split("\n")[1]
        for bad in (
            good.replace("</svg>", "<script>alert(1)</script>\n</svg>"),
            good.replace(shape, shape.replace("/>", ' onload="x"/>')),
            good.replace(shape, shape.replace('fill="#c82828"', 'fill="url(http://example.com)"')),
            good.replace('width="', 'width="9'),
            good.replace(shape + "\n", ""),
            "not an svg",
        ):
            self.assertNotEqual(bad, good)
            self.assertEqual(self.client.put("/api/work/red/svg", json={"svg": bad}).status_code, 400, bad[:200])
        after = self.client.get("/api/work/red").json()
        self.assertEqual((after["svg"], after["undo"]), (good, 0))


if __name__ == "__main__":
    unittest.main()
