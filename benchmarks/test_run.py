"""고정 목록과 캐시 경계를 네트워크 없이 검증한다."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

_HERE = str(Path(__file__).resolve().parent)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import run


class CorpusTests(unittest.TestCase):
    def setUp(self):
        self.rows = json.loads(run.MANIFEST.read_text(encoding='utf8'))

    def test_schema(self):
        for change in [{'path': 3}, {'sha256': None}, {'repo': '../bad'},
                       {'commit': 'z' * 40}, {'extra': 'test'}]:
            with self.subTest(change=change), self.assertRaises(SystemExit):
                run.validate_manifest([{**self.rows[0], **change}, *self.rows[1:]])
        for bad in [None, {}, self.rows[:1], self.rows + self.rows, [None] * 34]:
            with self.subTest(), self.assertRaises(SystemExit):
                run.validate_manifest(bad)

    def test_unlisted_inputs(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(run, 'CACHE', Path(temp)):
            row = self.rows[0]
            path = run.checked_path(row)
            path.parent.mkdir(parents=True)
            path.write_bytes(b'copy')
            for extra in ['package.json', '.harnessvet.json', 'nested/README.md']:
                other = run.CACHE / row['repo'] / extra
                other.parent.mkdir(exist_ok=True)
                other.write_bytes(b'{}')
                with self.assertRaises(SystemExit):
                    run.verify_scope(row, path)
                other.unlink()
            (path.parent / 'alias').symlink_to(path)
            with self.assertRaises(SystemExit):
                run.verify_scope(row, path)

    def test_valid_manifest_and_edge_cases(self):
        self.assertEqual(run.validate_manifest(self.rows), self.rows)
        missing_key = {k: v for k, v in self.rows[0].items() if k != 'sha256'}
        with self.assertRaises(SystemExit):
            run.validate_manifest([missing_key, *self.rows[1:]])
        for change in [
            {'commit': True},
            {'sha256': self.rows[0]['sha256'].upper()},
            {'path': '/AGENTS.md'},
            {'path': 'a//AGENTS.md'},
            {'path': r'a\AGENTS.md'},
            {'repo': 'owner/repo/extra'},
            {'repo': self.rows[1]['repo'].upper()},
            {'sha256': self.rows[1]['sha256']},
        ]:
            with self.subTest(change=change), self.assertRaises(SystemExit):
                run.validate_manifest([{**self.rows[0], **change}, *self.rows[1:]])

    def test_validate_manifest_no_file_access(self):
        with patch.object(run, 'CACHE', Path('/nonexistent-harnessvet-cache')), \
             patch.object(Path, 'resolve', side_effect=AssertionError('resolve called')):
            run.validate_manifest(self.rows)
            with self.assertRaises(SystemExit):
                run.validate_manifest([{**self.rows[0], 'repo': '../bad'}, *self.rows[1:]])

    def test_verify_scope_valid_and_symlinks(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(run, 'CACHE', Path(temp)):
            row = self.rows[0]
            path = run.checked_path(row)
            path.parent.mkdir(parents=True)
            path.write_bytes(b'copy')
            run.verify_scope(row, path)

            # 목록 외 빈 디렉터리 거부
            extra_dir = run.CACHE / row['repo'] / 'empty-dir'
            extra_dir.mkdir()
            with self.assertRaises(SystemExit):
                run.verify_scope(row, path)
            extra_dir.rmdir()
            run.verify_scope(row, path)

            # 단독 심볼릭 링크(파일 링크, 디렉터리 링크, 깨진 링크) 거부
            outside = Path(temp) / 'outside.txt'
            outside.write_bytes(b'outside')
            for name, target in [
                ('alias', path),
                ('dir-link', path.parent),
                ('broken', Path(temp) / 'missing-target'),
            ]:
                link = path.parent / name
                link.symlink_to(target)
                with self.subTest(link=name), self.assertRaises(SystemExit):
                    run.verify_scope(row, path)
                link.unlink()

            # 표본 파일 자체가 심볼릭 링크인 경우 거부
            path.unlink()
            path.symlink_to(outside)
            with self.assertRaises(SystemExit):
                run.verify_scope(row, path)

    def test_main_rejects_before_inspect(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            cache = root / 'inputs'
            manifest = root / 'corpus.json'
            rows = []
            for idx in range(30):
                content = f'# Guide {idx}\nKeep instructions clear.\n'.encode('utf8')
                row = {
                    'repo': f'org/repo-{idx:02d}',
                    'commit': f'{idx:040x}',
                    'path': 'AGENTS.md',
                    'sha256': run.digest(content),
                }
                rows.append(row)
                target = cache / row['repo'] / row['path']
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(content)

            cli = root / 'cli.mjs'
            cli.write_text('console.log("ok")\n', encoding='utf8')

            # 1) 깨진 manifest 거부 (inspect 미호출)
            manifest.write_text(json.dumps(rows[:1]), encoding='utf8')
            with patch.object(run, 'CACHE', cache), \
                 patch.object(run, 'MANIFEST', manifest), \
                 patch.object(run, 'CLI', cli), \
                 patch.object(run, 'inspect') as mock_inspect, \
                 patch('sys.argv', ['run.py']):
                with self.assertRaises(SystemExit):
                    run.main()
                mock_inspect.assert_not_called()

            # 정상 manifest 작성
            manifest.write_text(json.dumps(rows), encoding='utf8')

            # 2) 목록 외 파일 거부 (inspect 미호출)
            extra = cache / rows[0]['repo'] / '.harnessvet.json'
            extra.write_bytes(b'{}')
            with patch.object(run, 'CACHE', cache), \
                 patch.object(run, 'MANIFEST', manifest), \
                 patch.object(run, 'CLI', cli), \
                 patch.object(run, 'inspect') as mock_inspect, \
                 patch('sys.argv', ['run.py']):
                with self.assertRaises(SystemExit):
                    run.main()
                mock_inspect.assert_not_called()
            extra.unlink()

            # 3) 심볼릭 링크 거부 (inspect 미호출)
            link = cache / rows[0]['repo'] / 'alias.md'
            link.symlink_to(cache / rows[0]['repo'] / 'AGENTS.md')
            with patch.object(run, 'CACHE', cache), \
                 patch.object(run, 'MANIFEST', manifest), \
                 patch.object(run, 'CLI', cli), \
                 patch.object(run, 'inspect') as mock_inspect, \
                 patch('sys.argv', ['run.py']):
                with self.assertRaises(SystemExit):
                    run.main()
                mock_inspect.assert_not_called()
            link.unlink()

    def test_verify_cli_and_main_rejects_invalid_cli(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            valid_cli = root / 'cli.mjs'
            valid_cli.write_text('console.log("ok")\n', encoding='utf8')
            run.verify_cli(valid_cli)

            missing_cli = root / 'missing.mjs'
            empty_cli = root / 'empty.mjs'
            empty_cli.write_bytes(b'')
            dir_cli = root / 'cli-dir'
            dir_cli.mkdir()
            link_cli = root / 'cli-link.mjs'
            link_cli.symlink_to(valid_cli)
            real_sub = root / 'real-sub'
            real_sub.mkdir()
            (real_sub / 'cli.mjs').write_text('console.log("ok")\n', encoding='utf8')
            link_dir = root / 'link-sub'
            link_dir.symlink_to(real_sub)
            via_link_dir_cli = link_dir / 'cli.mjs'
            for bad_cli in [missing_cli, empty_cli, dir_cli, link_cli, via_link_dir_cli]:
                with self.subTest(bad_cli=str(bad_cli)), self.assertRaises(SystemExit):
                    run.verify_cli(bad_cli)

            cache = root / 'inputs'
            manifest = root / 'corpus.json'
            rows = []
            for idx in range(30):
                content = f'# Guide {idx}\nKeep instructions clear.\n'.encode('utf8')
                row = {
                    'repo': f'org/repo-{idx:02d}',
                    'commit': f'{idx + 1:040x}',
                    'path': 'AGENTS.md',
                    'sha256': run.digest(content),
                }
                rows.append(row)
                target = cache / row['repo'] / row['path']
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(content)
            manifest.write_text(json.dumps(rows), encoding='utf8')

            for bad_cli in [missing_cli, dir_cli, link_cli]:
                with self.subTest(main_cli=bad_cli.name), \
                     patch.object(run, 'CACHE', cache), \
                     patch.object(run, 'MANIFEST', manifest), \
                     patch.object(run, 'CLI', bad_cli), \
                     patch.object(run, 'inspect') as mock_inspect, \
                     patch('sys.argv', ['run.py']):
                    with self.assertRaises(SystemExit):
                        run.main()
                    mock_inspect.assert_not_called()

    def test_inspect_errors_raise_system_exit(self):
        row = self.rows[0]
        with patch.object(
            run.subprocess,
            'run',
            side_effect=subprocess.TimeoutExpired(cmd=['node'], timeout=15),
        ):
            with self.assertRaises(SystemExit):
                run.inspect(row)

        with patch.object(
            run.subprocess,
            'run',
            side_effect=FileNotFoundError('node not found'),
        ):
            with self.assertRaises(SystemExit):
                run.inspect(row)

        bad_procs = [
            subprocess.CompletedProcess(['node'], returncode=2, stdout=b'', stderr=b'err'),
            subprocess.CompletedProcess(['node'], returncode=0, stdout=b'{broken', stderr=b''),
            subprocess.CompletedProcess(['node'], returncode=0, stdout=b'\xff\xfe', stderr=b''),
            subprocess.CompletedProcess(['node'], returncode=0, stdout=b'{}', stderr=b''),
            subprocess.CompletedProcess(['node'], returncode=0, stdout=b'[]', stderr=b''),
        ]
        for proc in bad_procs:
            with self.subTest(rc=proc.returncode, out=proc.stdout), \
                 patch.object(run.subprocess, 'run', return_value=proc):
                with self.assertRaises(SystemExit):
                    run.inspect(row)

    def test_download_atomic_replace_and_no_partial_leftover(self):
        data = b'# Safe guide\nFollow repo conventions.\n'
        row = {
            'repo': 'sample/repo',
            'commit': 'a' * 40,
            'path': 'AGENTS.md',
            'sha256': run.digest(data),
        }
        expected_url = 'https://raw.githubusercontent.com/{repo}/{commit}/{path}'.format(**row)

        def fake_urlopen(url, timeout=20):
            resp = MagicMock()
            resp.url = expected_url
            resp.read.return_value = data
            resp.__enter__.return_value = resp
            resp.__exit__.return_value = False
            return resp

        with tempfile.TemporaryDirectory() as temp, patch.object(run, 'CACHE', Path(temp)):
            path = run.checked_path(row)
            with patch.object(run.urllib.request, 'urlopen', side_effect=fake_urlopen), \
                 patch.object(run.os, 'replace', wraps=os.replace) as spy_replace:
                run.download(row, path)
                self.assertEqual(spy_replace.call_count, 1)
                src_arg, dst_arg = spy_replace.call_args.args
                self.assertNotEqual(Path(src_arg), path)
                self.assertEqual(Path(src_arg).parent, path.parent)
                self.assertEqual(Path(dst_arg), path)
            self.assertEqual(path.read_bytes(), data)
            self.assertEqual(list(path.parent.iterdir()), [path])

            # 기존 파일 덮어쓰기 거부 확인
            with patch.object(run.urllib.request, 'urlopen', side_effect=fake_urlopen):
                with self.assertRaises(SystemExit):
                    run.download(row, path)
            self.assertEqual(list(path.parent.iterdir()), [path])

            # 실패 시 대상 파일과 임시 파일이 전혀 남지 않아야 함
            path.unlink()
            with patch.object(run.urllib.request, 'urlopen', side_effect=fake_urlopen), \
                 patch.object(run.os, 'replace', side_effect=OSError('replace failed')):
                with self.assertRaises(OSError):
                    run.download(row, path)
            self.assertFalse(path.exists())
            self.assertEqual(list(path.parent.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
