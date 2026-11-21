import shutil
import subprocess
from pathlib import Path

import pytest

GUARD = Path(__file__).resolve().parents[1] / "scripts" / "check-git-hygiene.sh"


@pytest.fixture
def repo(tmp_path):
    shell = shutil.which("sh")
    if not shell:
        pytest.skip("Git-compatible sh is unavailable")

    def git(*args):
        return subprocess.run(["git", *args], cwd=tmp_path, check=True, capture_output=True)

    def scan(mode):
        return subprocess.run([shell, str(GUARD), mode], cwd=tmp_path, check=False, capture_output=True, text=True)

    git("init")
    git("config", "user.email", "example@example.invalid")
    git("config", "user.name", "Git hygiene test")
    (tmp_path / "source.py").write_text("safe = True\n", encoding="utf-8")
    git("add", "source.py")
    git("commit", "-m", "Clean tree")
    return tmp_path, git, scan


def test_staged_guard_rejects_case_insensitive_raw_archives_and_sensitive_env(repo):
    root, git, scan = repo
    assert scan("--staged").returncode == 0
    for name in ("research-qa-demofile.BDF", "research-qa-archive.7Z", ".env.local",
                 "output/research-output-test/timeline_mapping.csv", "external-predictions-test/predictions.csv", "epochs.npy"):
        test_file = root / name
        test_file.parent.mkdir(parents=True, exist_ok=True)
        test_file.write_text("harmless test fixture", encoding="utf-8")
        git("add", "--", name)
        result = scan("--staged")
        assert result.returncode == 1
        assert "prohibited" in result.stderr
        assert name not in result.stderr + result.stdout
        git("reset", "--", name)


def test_credential_errors_are_redacted_in_staged_and_historical_checks(repo):
    root, git, scan = repo
    sentinel = "gh" + "p_" + "Z" * 39
    path = root / "source.py"
    path.write_text(f"credential = {sentinel!r}\n", encoding="utf-8")
    git("add", "source.py")
    for mode in ("--staged", "--history"):
        if mode == "--history":
            git("commit", "-m", "Historical scanner test only")
            path.write_text("safe = True\n", encoding="utf-8")
            git("add", "source.py")
            git("commit", "-m", "Remove placeholder test value")
        result = scan(mode)
        assert result.returncode == 1
        assert "credential" in result.stderr
        assert sentinel not in result.stderr + result.stdout
