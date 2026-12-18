"""고정된 공개 지침을 준비하거나, 준비된 파일을 네트워크 없이 검사한다."""
import argparse
import hashlib
import json
import re
import statistics
import subprocess
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "benchmarks/corpus.json"
CACHE = ROOT / ".hv/oss30/inputs"
CLI = ROOT / "dist/cli.mjs"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked_path(row):
    for key in ("repo", "path"):
        parts = row[key].split("/")
        require(all(re.fullmatch(r"[.A-Za-z0-9_-]+", p) and p not in (".", "..")
                    for p in parts), "잘못된 표본 경로")
    require(len(row["repo"].split("/")) == 2, "저장소 형식 오류")
    require(re.fullmatch("[0-9a-f]{40}", row["commit"]), "커밋 형식 오류")
    require(re.fullmatch("[0-9a-f]{64}", row["sha256"]), "해시 형식 오류")
    path = CACHE / row["repo"] / row["path"]
    require(path.resolve() == path, "표본 경로에 링크가 있음")
    return path


def download(row, path):
    url = "https://raw.githubusercontent.com/{repo}/{commit}/{path}".format(**row)
    with urllib.request.urlopen(url, timeout=20) as response:
        require(response.url == url, "고정 원본 주소가 변경됨")
        data = response.read(2097153)
    require(digest(data) == row["sha256"], "공개 파일 해시 불일치")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as stream:
        stream.write(data)


def verify(row, path):
    require(path.is_file() and 0 < path.stat().st_size <= 2097152, "표본 파일을 확인하세요")
    require(digest(path.read_bytes()) == row["sha256"], "캐시 해시 불일치")


def inspect(row):
    base = CACHE / row["repo"]
    begin = time.monotonic_ns()
    proc = subprocess.run(
        ["node", str(CLI), "scan", str(base), "--no-config", "--format", "json"],
        capture_output=True, timeout=15, cwd=ROOT)
    duration = (time.monotonic_ns() - begin) / 1e6
    require(proc.returncode in (0, 1), "검사 실행 실패")
    result = json.loads(proc.stdout)
    require(result["complete"] and not result["skipped"] and
            result["scannedFiles"] == [row["path"]], "표본 검사 누락 또는 범위 변경")
    summary = (proc.returncode, len(result["findings"]), len(result["warnings"]))
    return summary, duration


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="검사 없이 고정된 문서만 준비")
    args = parser.parse_args()
    rows = json.loads(MANIFEST.read_text(encoding="utf8"))
    require(len(rows) >= 30 and all(len({r[k] for r in rows}) == len(rows)
            for k in ("repo", "sha256")), "표본 부족 또는 중복")
    paths = [checked_path(r) for r in rows]
    for row, path in zip(rows, paths):
        if args.fetch and not path.exists():
            download(row, path)
        verify(row, path)
    if args.fetch:
        print(f"공개 지침 {len(rows)}개 준비 완료")
        return
    findings = warnings = 0
    medians = []
    for row, path in zip(rows, paths):
        results = [inspect(row) for _ in range(3)]
        require(len({s for s, _ in results}) == 1, "반복 검사 집계 불일치")
        _, found, warned = results[0][0]
        findings += found
        warnings += warned
        medians.append(statistics.median(t for _, t in results))
        verify(row, path)
    print(json.dumps(dict(projects=len(rows), files=len(paths), findings=findings,
                          warnings=warnings, runsPerFile=3,
                          medianMs=round(statistics.median(medians), 2),
                          cliSha256=digest(CLI.read_bytes()),
                          manifestSha256=digest(MANIFEST.read_bytes())), indent=2))


if __name__ == "__main__":
    main()
