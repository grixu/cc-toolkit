"""get_changes.py against real git repositories built per test."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "get_changes.py"


def git(repo: Path, *args: str) -> str:
    res = subprocess.run(
        ["git", *args], cwd=repo, capture_output=True, text=True, check=True
    )
    return res.stdout


def commit(repo: Path, name: str, body: str) -> None:
    (repo / name).write_text(body)
    git(repo, "add", name)
    git(repo, "commit", "-m", f"add {name}")


def run_script(repo: Path, *args: str) -> dict:
    res = subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        cwd=repo, capture_output=True, text=True, check=True,
    )
    return json.loads(res.stdout)


@pytest.fixture
def origin_repo(tmp_path: Path) -> Path:
    """A clone whose branch tracks its own pushed counterpart on origin."""
    upstream = tmp_path / "origin.git"
    seed = tmp_path / "seed"
    seed.mkdir()
    git(seed, "init", "-b", "main")
    git(seed, "config", "user.email", "t@example.com")
    git(seed, "config", "user.name", "T")
    commit(seed, "base.ts", "export const a = 1\n")
    git(seed, "clone", "--bare", str(seed), str(upstream))

    work = tmp_path / "work"
    subprocess.run(["git", "clone", str(upstream), str(work)], check=True,
                   capture_output=True)
    git(work, "config", "user.email", "t@example.com")
    git(work, "config", "user.name", "T")
    git(work, "checkout", "-b", "feature")
    commit(work, "feature.ts", "export const b = 2\n")
    git(work, "push", "-u", "origin", "feature")
    return work


def test_committed_reports_alternate_base_when_upstream_sees_nothing(origin_repo: Path):
    out = run_script(origin_repo, "--scope", "committed")

    assert out["count"] == 0
    alt = out["alternate"]
    assert alt["ref"] == "origin/main"
    assert alt["count"] == 1
    files = run_script(origin_repo, "--scope", "committed", "--base", alt["ref"])["files"]
    assert [f["path"] for f in files] == ["feature.ts"]


def test_the_base_is_named_by_its_branch(origin_repo: Path):
    assert run_script(origin_repo, "--scope", "committed")["base_ref"] == "origin/feature"
    assert run_script(origin_repo, "--scope", "both", "--base", "origin/main")["base_ref"] == "origin/main"
    assert run_script(origin_repo, "--scope", "uncommitted")["base_ref"] is None


def test_alternate_appears_until_the_resolved_base_sees_the_change(origin_repo: Path):
    git(origin_repo, "commit", "--allow-empty", "-m", "unpushed")

    out = run_script(origin_repo, "--scope", "committed")

    assert out["count"] == 0  # the empty commit touches no file
    assert "alternate" in out  # …but origin/main still holds feature.ts

    commit(origin_repo, "later.ts", "export const c = 3\n")
    out = run_script(origin_repo, "--scope", "committed")
    assert [f["path"] for f in out["files"]] == ["later.ts"]
    assert "alternate" not in out


def test_explicit_base_never_gets_an_alternate(origin_repo: Path):
    out = run_script(origin_repo, "--scope", "committed", "--base", "HEAD")

    assert out["count"] == 0
    assert "alternate" not in out


def test_dash_c_reviews_another_checkout(origin_repo: Path, tmp_path: Path):
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()

    res = subprocess.run(
        [sys.executable, str(SCRIPT), "-C", str(origin_repo), "--scope", "committed",
         "--base", "origin/main"],
        cwd=elsewhere, capture_output=True, text=True, check=True,
    )

    assert [f["path"] for f in json.loads(res.stdout)["files"]] == ["feature.ts"]


def test_a_deleted_file_is_listed_with_its_status(origin_repo: Path):
    git(origin_repo, "rm", "-q", "base.ts")
    git(origin_repo, "commit", "-m", "drop base.ts")

    out = run_script(origin_repo, "--scope", "committed", "--base", "origin/main")

    assert {f["path"]: f["status"] for f in out["files"]} == {"base.ts": "D", "feature.ts": "A"}


def test_a_rename_is_still_a_rename(origin_repo: Path):
    git(origin_repo, "mv", "feature.ts", "renamed.ts")
    git(origin_repo, "commit", "-m", "rename")

    out = run_script(origin_repo, "--scope", "committed", "--base", "HEAD~1")

    assert [(f["path"], f["status"]) for f in out["files"]] == [("renamed.ts", "R")]


def test_non_ascii_paths_are_listed_as_they_are(origin_repo: Path):
    commit(origin_repo, "żółć.ts", "export const c = 3\n")
    (origin_repo / "nowość.ts").write_text("export const d = 4\n")

    out = run_script(origin_repo, "--scope", "both", "--base", "origin/main")

    assert {"żółć.ts", "nowość.ts"} <= {f["path"] for f in out["files"]}


def test_a_path_that_is_not_utf8_leaves_the_other_files_listed(origin_repo: Path):
    # Written to the index alone: macOS refuses such a name on disk.
    blob = git(origin_repo, "rev-parse", "HEAD:feature.ts").strip()
    subprocess.run(
        ["git", "update-index", "--index-info"],
        cwd=origin_repo, input=f"100644 {blob} 0\t".encode() + b"caf\xe9.ts\n", check=True,
    )
    git(origin_repo, "commit", "-m", "add a Latin-1 name")

    out = run_script(origin_repo, "--scope", "committed", "--base", "origin/main")

    assert out["count"] == 2
    assert "feature.ts" in {f["path"] for f in out["files"]}
