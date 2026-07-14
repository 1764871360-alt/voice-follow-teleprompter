import pathlib
import sys


if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')


ROOT = pathlib.Path(__file__).resolve().parents[1]
SKIP_PARTS = {'.git', '.venv', 'venv', 'build', 'dist', '.runtime', 'recordings', 'user-data', '__pycache__'}
TEXT_SUFFIXES = {'.html', '.css', '.js', '.mjs', '.py', '.md', '.txt', '.ps1', '.cmd', '.yml', '.yaml', '.json'}
FORBIDDEN = [
    '王' + '永泉',
    '小' + '明',
    'D' + 'in',
    '西南' + '民族大学',
    'C:' + '\\' + 'Users' + '\\',
    '面试' + '逐字稿',
    '9个' + '问题',
]
MAX_TRACKED_SIZE = 10 * 1024 * 1024


def main():
    failures = []
    for path in ROOT.rglob('*'):
        if not path.is_file() or any(part in SKIP_PARTS for part in path.relative_to(ROOT).parts):
            continue
        relative = path.relative_to(ROOT)
        if path.stat().st_size > MAX_TRACKED_SIZE:
            failures.append(f'{relative}: 超过10MB')
        if path == pathlib.Path(__file__) or path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        try:
            text = path.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            failures.append(f'{relative}: 不是有效UTF-8文本')
            continue
        for needle in FORBIDDEN:
            if needle in text:
                failures.append(f'{relative}: 命中隐私词 {needle!r}')
    if failures:
        print('隐私扫描失败：')
        print('\n'.join(f'- {item}' for item in failures))
        return 1
    print('隐私扫描通过：未发现私人标识或异常大文件。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
