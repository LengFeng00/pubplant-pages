"""Build the static site from public data only. Run --refresh for PubMed."""
import argparse
import datetime as dt
import json
from pathlib import Path
import re

from pubmed_feed import discover, now
from update_tree import leaves, merge

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'tree.annotated.json'
SITE = ROOT / 'site'
FINGERPRINT = 'a1616df7e00c4e00ea2d576121dcd76a73befd76af9710c5601e43885cbe6288'


def check(data):
    items = list(leaves(data['tree']))
    if (data['fingerprint'] != FINGERPRINT or len(items) != 2430
            or len({n['uid'] for n in items}) != len(items)
            or len(data['families']) != 213):
        raise ValueError('Unexpected tree or taxonomy')
    raw = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    if re.search(r'"(?:manualCalibration|manualEdits|manualPapers|apiKey|embedded-edits|'
                 r'embedded-library|user-paper|manual)"\s*[:,}]', raw):
        raise ValueError('Private overlay or unexpected source in tree data')
    return raw


def build(refresh=False):
    data = json.loads(DATA.read_text(encoding='utf-8'))
    raw = check(data)
    if refresh:
        start = dt.date.fromisoformat(data['annotationDate']) - dt.timedelta(days=14)
        end = now().date()
        if str(end) < data['annotationDate']:
            raise ValueError('Runner clock earlier than saved snapshot')
        batch = discover([x['name'] for x in leaves(data['tree'])], start, end, print)
        if batch['start'] != str(start) or batch['end'] != str(end):
            raise ValueError('Incomplete search range')
        merge(data, batch, now().isoformat())
        raw = check(data)

    parts = {'PAYLOAD':raw.replace('<', r'\u003c'), 'LIBRARY':'{}', 'EDITS':'{}',
             'APP_JS':(ROOT/'viewer_v2.js').read_text(encoding='utf-8'),
             'LIBRARY_JS':(ROOT/'library.js').read_text(encoding='utf-8')}
    template = (ROOT/'viewer_v2.html').read_text(encoding='utf-8')
    if any(template.count('__'+k+'__') != 1 for k in parts):
        raise ValueError('Template mismatch')
    document = re.sub(r'__([A-Z_]+)__', lambda m: parts[m[1]], template)
    if any(key in document for key in ('127.0.0.1', 'Start_PubPlant.cmd', 'apiKey',
                                        '/api/analyze', 'api.dpapi', 'api.openai.com')):
        raise ValueError('Local-only functionality found')
    SITE.mkdir(exist_ok=True)
    if SITE.is_symlink() or any(f.name!='index.html' or f.is_symlink() for f in SITE.iterdir()):
        raise ValueError('Only site/index.html may be published')
    (SITE/'index.html').write_text(document,encoding='utf-8')
    if refresh:
        tmp = DATA.with_suffix('.tmp')
        tmp.write_text(raw,encoding='utf-8')
        tmp.replace(DATA)
    report=data['literature']['update']
    print('Built site/index.html',data['annotationDate'],report['newArticles'],'new articles')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--refresh',action='store_true')
    build(parser.parse_args().refresh)
