"""비밀값이 밖으로 나가는 일과 맡기지 않은 곳으로 푸시하는 일을 실제 git으로 확인한다."""

import json
import unittest

from support import Case

from omapi.guard import scan, secrets
from omapi.guard.push import allowed_branch, same_place

TOKEN = "ghp_" + "a1B2" * 9


class Guard(Case):
    def setUp(self):
        super().setUp()
        self.mine, self.other = self.dir / "mine.git", self.dir / "other.git"
        for bare in (self.mine, self.other):
            self.git("init", "-q", "--bare", str(bare), cwd=self.dir)
        self.git("init", "-q", "-b", "work")
        for key, value in (("user.name", "t"), ("user.email", "t@example.com"), ("commit.gpgsign", "false")):
            self.git("config", key, value)
        self.git("remote", "add", "origin", str(self.mine))
        self.git("remote", "add", "other", str(self.other))
        self.home.mkdir()
        self.trust(["*"])
        self.env = self.omapi("hook-env")[1]["env"]

    def trust(self, branches, waived=()):
        to = {"url": str(self.mine), "branches": branches, "waived": list(waived)}
        (self.home / "settings.json").write_text(json.dumps({"push": {str(self.project): to}}), encoding="utf-8")

    def commit(self, name, text, hooked=True):
        (self.project / name).write_text(text, encoding="utf-8")
        self.git("add", "-f", name)
        return self.git("commit", "-q", "-m", name, env=self.env if hooked else None)

    def push(self, *args):
        return self.git("push", "-q", *args, env=self.env)

    def test_commit_with_a_secret_stops_and_names_the_file(self):
        got = self.commit("설정.py", f"x = 1\nkey = '{TOKEN}'\n")
        self.assertNotEqual(got.returncode, 0)
        self.assertIn("설정.py:2", got.stderr)
        self.assertNotIn(TOKEN, got.stderr + got.stdout)
        self.git("rm", "-q", "--cached", "설정.py")
        self.assertNotEqual(self.commit(".env", "A=1\n").returncode, 0)
        self.git("rm", "-q", "--cached", ".env")
        self.assertEqual(self.commit("secret-scan.ts", "export const a = 1\n").returncode, 0)

    def test_session_without_the_variables_is_untouched(self):
        self.assertEqual(self.commit("a.py", f"key = '{TOKEN}'\n", hooked=False).returncode, 0)

    def test_push_finds_a_secret_removed_by_a_later_commit(self):
        self.commit("a.py", f"key = '{TOKEN}'\n", hooked=False)
        self.commit("a.py", "key = None\n", hooked=False)
        got = self.push("origin", "work")
        self.assertNotEqual(got.returncode, 0)
        self.assertIn("a.py:1", got.stderr)
        self.assertEqual(self.git("branch", cwd=self.mine).stdout, "")
        found = scan.scan_commits(str(self.project), "work")["findings"]
        self.trust(["*"], [f["id"] for f in found])
        self.assertEqual(self.push("origin", "work").returncode, 0)

    def test_push_goes_only_where_the_person_allowed(self):
        self.commit("a.py", "a = 1\n")
        self.assertEqual(self.push("origin", "work").returncode, 0)
        for args in (["other", "work"], ["origin", "work:main"], [str(self.other), "work"], ["origin", "work:refs/tags/v1"],
                     ["origin", ":work"]):
            self.assertNotEqual(self.push(*args).returncode, 0, args)
        self.assertEqual(self.git("for-each-ref", cwd=self.other).stdout, "")
        self.git("commit", "-q", "--amend", "-m", "바꿈")
        self.assertNotEqual(self.push("--force", "origin", "work").returncode, 0)
        self.trust(["main"])
        self.assertEqual(self.push("origin", "work:main").returncode, 0)

    def test_broken_or_missing_settings_block_the_push(self):
        self.commit("a.py", "a = 1\n")
        for text in ("{", "{}"):
            (self.home / "settings.json").write_text(text, encoding="utf-8")
            self.assertNotEqual(self.push("origin", "work").returncode, 0)

    def test_own_hooks_of_the_project_still_run(self):
        hooks = self.project / "my-hooks"
        hooks.mkdir()
        self.git("config", "core.hooksPath", "my-hooks")
        for name, body in (("pre-commit", 'echo ran >> "$PWD/seen"; exit "${STOP:-0}"'), ("commit-msg", 'cat "$1" >> "$PWD/seen"'),
                           ("pre-push", 'cat >> "$PWD/seen"; echo "$1" >> "$PWD/seen"')):
            (hooks / name).write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
            (hooks / name).chmod(0o755)
        self.assertEqual(self.commit("a.py", "a = 1\n").returncode, 0)
        self.assertEqual(self.push("origin", "work").returncode, 0)
        seen = (self.project / "seen").read_text(encoding="utf-8")
        self.assertIn("ran\na.py\n", seen)
        self.assertRegex(seen, r"refs/heads/work [0-9a-f]{40} refs/heads/work 0{40}\norigin\n")
        self.env["STOP"] = "1"
        self.assertNotEqual(self.commit("b.py", "b = 1\n").returncode, 0)

    def test_same_repository_in_different_spellings(self):
        for url in ("https://github.com/Me/App.git", "https://me:pw@github.com/me/app", "git@github.com:me/app.git",
                    "ssh://git@github.com:22/me/app.git/"):
            self.assertEqual(same_place(url), "github.com/me/app")
        self.assertNotEqual(same_place("https://github.com/you/app"), "github.com/me/app")
        self.assertFalse(allowed_branch("main", ["*"]))

    def test_every_shared_pattern_is_reached(self):
        samples = {"AWS": "AKIA" + "A1" * 8, "GitLab": "glpat-" + "a1" * 12, "Anthropic": "sk-ant-" + "a1" * 12,
                   "Slack": "xoxb-" + "a1" * 8, "npm": "npm_" + "a1" * 18, "HF": "hf_" + "a1" * 17,
                   "PEM": "-----BEGIN OPENSSH " + "PRIVATE KEY-----", "Google": "AIza" + "a1b2c" * 7}
        for name, value in samples.items():
            self.assertIsNotNone(secrets.scan_line(f"x {value} y"), name)
        for ok in ("postgres://user:password1@localhost/db", "password = 'changeme123'", "max_tokens: 12345678"):
            self.assertIsNone(secrets.scan_line(ok, "a.yml"), ok)


if __name__ == "__main__":
    unittest.main()
