"""고정된 공개 지침을 준비하거나, 준비된 파일을 네트워크 없이 검사한다."""
import argparse
import hashlib
import json
import os
import re
import stat
import statistics
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "benchmarks/corpus.json"
CACHE = ROOT / ".hv/oss30/inputs"
CLI = ROOT / "dist/cli.mjs"
MANIFEST_KEYS = frozenset(("repo", "commit", "path", "sha256"))
MIN_SAMPLES = 30
SEGMENT_RE = re.compile(r"[.A-Za-z0-9_-]+")
COMMIT_RE = re.compile(r"[0-9a-f]{40}")
SHA256_RE = re.compile(r"[0-9a-f]{64}")


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_row(row):
    require(isinstance(row, dict), "표본 항목 형식 오류")
    require(set(row.keys()) == MANIFEST_KEYS, "표본 키 구성 오류")
    require(all(isinstance(row[k], str) for k in MANIFEST_KEYS), "표본 값 형식 오류")
    for key in ("repo", "path"):
        parts = row[key].split("/")
        require(all(SEGMENT_RE.fullmatch(p) and p not in (".", "..")
                    for p in parts), "잘못된 표본 경로")
    require(len(row["repo"].split("/")) == 2, "저장소 형식 오류")
    require(COMMIT_RE.fullmatch(row["commit"]) is not None, "커밋 형식 오류")
    require(SHA256_RE.fullmatch(row["sha256"]) is not None, "해시 형식 오류")


def validate_manifest(rows):
    require(isinstance(rows, list), "표본 목록 형식 오류")
    require(len(rows) >= MIN_SAMPLES, "표본 수 부족")
    for row in rows:
        validate_row(row)
    require(len({r["repo"].casefold() for r in rows}) == len(rows), "중복된 저장소 표본")
    require(len({r["sha256"] for r in rows}) == len(rows), "중복된 해시 표본")
    return rows


def _check_no_symlinks(path):
    cur = CACHE
    require(not cur.is_symlink(), "표본 경로에 링크가 있음")
    for part in path.relative_to(CACHE).parts:
        cur = cur / part
        require(not cur.is_symlink(), "표본 경로에 링크가 있음")
    require(path.resolve() == path, "표본 경로에 링크가 있음")


def checked_path(row):
    validate_row(row)
    path = CACHE / row["repo"] / row["path"]
    _check_no_symlinks(path)
    return path


def verify_scope(row, path):
    validate_row(row)
    base = CACHE / row["repo"]
    expected = base / row["path"]
    require(path == expected, "표본 경로 불일치")
    _check_no_symlinks(path)
    require(base.is_dir() and not base.is_symlink(), "표본 캐시 디렉터리를 확인하세요")
    allowed_dirs = {base / p for p in Path(row["path"]).parents}
    found_target = False
    stack = [base]
    while stack:
        current = stack.pop()
        try:
            entries = list(os.scandir(current))
        except OSError:
            require(False, "표본 캐시 디렉터리를 읽을 수 없음")
        for entry in entries:
            entry_path = Path(entry.path)
            require(not entry.is_symlink(), "표본 캐시에 허용되지 않은 심볼릭 링크가 있음")
            if entry.is_dir(follow_symlinks=False):
                require(entry_path in allowed_dirs, "표본 캐시에 목록 외 디렉터리가 있음")
                stack.append(entry_path)
            else:
                require(
                    entry_path == path and entry.is_file(follow_symlinks=False),
                    "표본 캐시에 목록 외 파일이 있음",
                )
                found_target = True
    require(found_target, "표본 파일을 확인하세요")


def verify_cli(cli_path=None):
    target = CLI if cli_path is None else Path(cli_path)
    try:
        st = target.lstat()
    except OSError:
        raise SystemExit("CLI 파일을 찾을 수 없음") from None
    require(
        not target.is_symlink() and stat.S_ISREG(st.st_mode) and st.st_size > 0,
        "CLI 파일이 일반 파일이 아니거나 심볼릭 링크임",
    )
    require(target.resolve() == target.absolute(), "CLI 경로에 심볼릭 링크가 있음")
    return target


def download(row, path):
    url = "https://raw.githubusercontent.com/{repo}/{commit}/{path}".format(**row)
    with urllib.request.urlopen(url, timeout=20) as response:
        require(response.url == url, "고정 원본 주소가 변경됨")
        data = response.read(2097153)
    require(0 < len(data) <= 2097152, "공개 파일 크기 오류")
    require(digest(data) == row["sha256"], "공개 파일 해시 불일치")
    require(not path.exists() and not path.is_symlink(), "기존 표본 파일을 덮어쓸 수 없음")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as stream:
            tmp_path = Path(stream.name)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(tmp_path, 0o644)
        require(not path.exists() and not path.is_symlink(), "기존 표본 파일을 덮어쓸 수 없음")
        os.replace(tmp_path, path)
        tmp_path = None
    finally:
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def verify(row, path):
    require(
        not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= 2097152,
        "표본 파일을 확인하세요",
    )
    require(digest(path.read_bytes()) == row["sha256"], "캐시 해시 불일치")


def inspect(row):
    base = CACHE / row["repo"]
    begin = time.monotonic_ns()
    try:
        proc = subprocess.run(
            ["node", str(CLI), "scan", str(base), "--no-config", "--format", "json"],
            capture_output=True, timeout=15, cwd=ROOT)
    except subprocess.TimeoutExpired:
        raise SystemExit("검사 실행 시간 초과") from None
    except (OSError, subprocess.SubprocessError) as exc:
        raise SystemExit(f"검사 프로세스 실행 오류: {exc}") from None
    duration = (time.monotonic_ns() - begin) / 1e6
    require(proc.returncode in (0, 1), f"검사 실행 실패 (종료 코드 {proc.returncode})")
    try:
        result = json.loads(proc.stdout.decode("utf8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SystemExit(f"검사 출력 JSON 파싱 실패: {exc}") from None
    require(isinstance(result, dict), "검사 출력 형식 오류")
    require(
        result.get("complete") is True
        and not result.get("skipped")
        and result.get("scannedFiles") == [row["path"]]
        and isinstance(result.get("findings"), list)
        and isinstance(result.get("warnings"), list),
        "표본 검사 누락 또는 범위 변경",
    )
    summary = (proc.returncode, len(result["findings"]), len(result["warnings"]))
    return summary, duration


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="검사 없이 고정된 문서만 준비")
    args = parser.parse_args()
    try:
        rows = json.loads(MANIFEST.read_text(encoding="utf8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f"표본 목록을 읽을 수 없음: {exc}") from None
    validate_manifest(rows)
    if not args.fetch:
        verify_cli()
    paths = [checked_path(r) for r in rows]
    for row, path in zip(rows, paths):
        if args.fetch and not path.exists():
            download(row, path)
        verify_scope(row, path)
        verify(row, path)
    if args.fetch:
        print(f"공개 지침 {len(rows)}개 준비 완료")
        return
    findings = warnings = 0
    medians = []
    for row, path in zip(rows, paths):
        verify_scope(row, path)
        results = [inspect(row) for _ in range(3)]
        require(len({s for s, _ in results}) == 1, "반복 검사 집계 불일치")
        _, found, warned = results[0][0]
        findings += found
        warnings += warned
        medians.append(statistics.median(t for _, t in results))
        verify_scope(row, path)
        verify(row, path)
    print(json.dumps(dict(projects=len(rows), files=len(paths), findings=findings,
                          warnings=warnings, runsPerFile=3,
                          medianMs=round(statistics.median(medians), 2),
                          cliSha256=digest(CLI.read_bytes()),
                          manifestSha256=digest(MANIFEST.read_bytes())), indent=2))


if __name__ == "__main__":
    main()
