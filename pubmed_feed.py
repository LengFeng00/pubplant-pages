"""Incremental PubMed feed. No package dependencies, no taxonomy sent to NCBI."""
import calendar
import datetime as dt
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'
TERM = ('((genome[ti] AND (assembl*[ti] OR sequence[ti] OR reference[ti] OR draft[ti] '
        'OR "high quality"[ti] OR chromosome[ti] OR chromosomal[ti] OR complete[ti] OR haplotype*[ti])) '
        'OR "telomere-to-telomere"[ti] OR T2T[ti] OR "gap-free"[ti] OR gapless[ti] '
        'OR "chromosome-scale"[ti] OR "chromosome-level"[ti]) '
        'NOT (chloroplast*[ti] OR mitochondri*[ti] OR plastome*[ti] OR mitogenome*[ti] '
        'OR plastid*[ti] OR bacteri*[ti] OR bacteriophage*[ti] OR phage*[ti] OR virus[ti] '
        'OR review[pt] OR "Retracted Publication"[pt] OR "Published Erratum"[pt] OR "Preprint"[pt])')
ZONE = dt.timezone(dt.timedelta(hours=8))


def now():
    return dt.datetime.now(ZONE).replace(microsecond=0)


def request(url, timeout=55):
    for attempt in range(4):
        try:
            time.sleep(.4)
            with urllib.request.urlopen(urllib.request.Request(
                    url, headers={'User-Agent': 'PubPlantLocal/3.0 (botanical bibliography)'}),
                    timeout=timeout) as res:
                return res.read()
        except (OSError, urllib.error.URLError) as exc:
            if attempt == 3 or (isinstance(exc, urllib.error.HTTPError)
                                and exc.code not in (408, 429, 500, 502, 503, 504)):
                raise
            retry = getattr(exc, 'headers', {}).get('Retry-After', '')
            time.sleep(max(2 ** attempt, min(90, int(retry)) if retry.isdigit() else 0))


def api(endpoint, **params):
    return request(BASE + endpoint + '.fcgi?' + urllib.parse.urlencode(
        dict(db='pubmed', tool='PubPlantLocal', **params)))


def search(first, last, log):
    days = f"{first:%Y/%m/%d}:{last:%Y/%m/%d}"
    term = f'({TERM}) AND ({days}[dp] OR {days}[crdt] OR {days}[epdat])'
    data = json.loads(api('esearch', term=term, retmode='json', retmax=9999))['esearchresult']
    if data.get('errorlist') or data.get('ERROR') or data.get('warninglist', {}).get('phrasesignored'):
        raise ValueError('PubMed 查询字段或关键词异常')
    count = int(data['count'])
    if count > 9999:
        if first >= last:
            raise ValueError('单日结果超过 PubMed 上限')
        mid = first + (last - first) // 2
        return search(first, mid, log) | search(mid + dt.timedelta(days=1), last, log)
    ids = set(data['idlist'])
    if len(ids) != count or any(not s.isdigit() for s in ids):
        raise ValueError('PubMed ID 列表不完整')
    log.append({'query': term, 'count': count})
    return ids


def txt(n):
    return ' '.join(''.join(n.itertext()).split()) if n is not None else ''


def pubdate(el):
    if el is None:
        return ''
    year = el.findtext('Year') or (el.findtext('MedlineDate') or '')[:4]
    if not re.fullmatch(r'\d{4}', year):
        return ''
    month = el.findtext('Month', '')
    m = int(month) if month.isdigit() else next(
        (i for i, name in enumerate(calendar.month_abbr) if i and month[:3].title() == name), 0)
    if m not in range(1, 13):
        return year
    day = el.findtext('Day', '')
    ym = f'{year}-{m:02}'
    return ym + f'-{int(day):02}' if day.isdigit() and 1 <= int(day) <= calendar.monthrange(int(year), m)[1] else ym


def parse_article(el):
    a = el.find('MedlineCitation/Article')
    history = el.find('PubmedData/History')
    dates = [pubdate(d) for d in a.findall('ArticleDate')]
    if history is not None:
        dates += [pubdate(d) for d in history if d.get('PubStatus') in ('epublish', 'aheadofprint')]
    dates = [d for d in dates if d] or [pubdate(a.find('Journal/JournalIssue/PubDate'))]
    pmid = el.findtext('MedlineCitation/PMID')
    return dict(pmid=pmid, doi=txt(el.find('PubmedData/ArticleIdList/ArticleId[@IdType="doi"]'))
                or txt(a.find('ELocationID[@EIdType="doi"]')),
                date=min(dates), title=txt(a.find('ArticleTitle')),
                journal=txt(a.find('Journal/Title')),
                abstract=' '.join(txt(t) for t in a.findall('Abstract/AbstractText')),
                types=[txt(t).lower() for t in a.findall('PublicationTypeList/PublicationType')])


def fetch(ids):
    root = ET.fromstring(api('efetch', id=','.join(ids), retmode='xml'))
    records = [parse_article(el) for el in root.findall('PubmedArticle')]
    other = {txt(el) for el in root.findall('PubmedBookArticle/BookDocument/PMID')}
    if {r['pmid'] for r in records} | other != set(ids):
        raise ValueError('PubMed 批次题录不完整，未推进检索日期')
    return records


def norm(s):
    return re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()


def names_in(p, index):
    title = ' ' + norm(p['title']) + ' '
    abstract = ' ' + norm(p['abstract']) + ' '
    for genus in sorted(set((title + abstract).split()) & index.keys()):
        for name, token in index[genus]:
            if token in title or token in abstract:
                yield name, token in title


def level(title):
    t = norm(title)
    for pattern, label in [
        (r'\b(?:near|nearly|almost) (?:t2t|telomere|complete|gap)', 'near-complete'),
        (r'\b(?:t2t|telomere to telomere)\b', 't2t-reported'),
        (r'\bgap ?(?:free|less)\b', 'gap-free'),
        (r'\bchromosom(?:e|al) (?:resolved|level|scale)\b', 'chromosome'),
        (r'\bcontig level\b', 'contig'), (r'\bscaffold level\b', 'scaffold')]:
        if re.search(pattern, t):
            return label
    return 'unknown'


def eligible(paper):
    t = paper['title'].lower()
    if set(paper['types']) & {'review', 'preprint', 'retracted publication',
                             'retraction of publication', 'published erratum'}:
        return False
    if re.search(r'\b(?:retract\w*|erratum|corrigendum|correction|expression of concern|'
                 r'\w*virus\w*|phage\w*|endophyt\w*|pathogen of|microsymbiont\w*|'
                 r'isolated from|host jump|isolate|bacillus|streptomyces|coprinellus)\b', t):
        return False
    return bool(re.search(r'assembl(?:y|ies|ed)|genome sequence\b|reference genome|'
                          r'(?:high.quality|complete|draft|gap.free) genome|telomere.to.telomere|'
                          r'\bt2t\b|gapless|chromosom(?:al|e).(?:scale|level|resolved)', t))


# Rejected associations from abstract review. Keep these out on overlap reruns.
EXCLUSIONS = {
    ('42919903', 'Vitis vinifera'): 'heterologous expression host',
    ('42921958', 'Amaranthus palmeri'): 'closest relative of A. spinosus',
    ('43015293', 'Cardamine hirsuta'): 'reference for C. amara',
    ('43075517', 'Setaria viridis'): 'overexpression host for a sorghum gene',
    ('43106568', 'Passiflora edulis'): 'comparison with P. maliformis',
}


def filter_matches(paper, matches):
    if not eligible(paper):
        return []
    direct = any(flag for name, flag in matches)
    return [(name, flag) for name, flag in matches
            if (flag or not direct) and (paper['pmid'], name) not in EXCLUSIONS]


def discover(names, first, last, progress):
    queries = []
    index = {}
    for name in names:
        token = norm(name)
        index.setdefault(token.split()[0], []).append((name, ' ' + token + ' '))
    progress('正在查询 PubMed')
    ids = sorted(search(first, last, queries))
    matched = []
    for i in range(0, len(ids), 100):
        progress(f'核对题录与学名 {i} / {len(ids)}')
        for paper in fetch(ids[i:i+100]):
            if not paper['date'] or paper['date'] > last.isoformat() or not paper['title']:
                continue
            matches = filter_matches(paper, list(names_in(paper, index)))
            if matches:
                matched.append({**paper, 'matches': matches})
    return dict(start=str(first), end=str(last), source='PubMed', queries=queries,
                screened=len(ids), species=len(names), papers=matched)
