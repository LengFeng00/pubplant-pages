"""Merge PubMed results without changing the original tree or reviewed evidence."""
import json
import os
from pathlib import Path
import re
from urllib.parse import unquote
import uuid

from pubmed_feed import level, norm

def leaves(n):
    if n['isLeaf']:
        yield n
    for child in n.get('children', []):
        yield from leaves(child)


def identities(r):
    keys = set()
    for s in [r.get('doi'), r.get('id'), r.get('url')]:
        m = re.search(r'(?:^|doi\.org/|doi:)(10\.\d{4,9}/[^\s?#]+)', unquote(str(s)).lower())
        if m:
            keys.add('doi:' + m[1])
    pmid = str(r.get('pmid') or r.get('pubmed') or '')
    if pmid.isdigit():
        keys.add('pmid:' + pmid)
    if not keys:
        keys.add('title:' + norm(r['title']))
    return keys


def merge(p, batch, stamp):
    end = batch['end']
    nodes = {n['name']: n for n in leaves(p['tree'])}
    if len(nodes) != batch['species'] or end < p['annotationDate']:
        raise ValueError('树版本或时间窗口不一致')
    known = set()
    for n in nodes.values():
        for r in n['assemblyRecords']:
            known.update(identities(r))
    added, affected, fresh, newest = [], set(), set(), ''
    for item in batch['papers']:
        if not item['date'] or item['date'] > end:
            continue
        keys = identities(item)
        for name, in_title in item['matches']:
            dest = nodes[name]['assemblyRecords']
            if any(identities(r) & keys for r in dest):
                continue
            # Additional safeguard for older PubPlant entries that only have a title.
            if any(norm(r['title']) == norm(item['title']) and 'doi:' not in
                   ''.join(identities(r)) for r in dest):
                continue
            doi = item['doi'].strip()
            pmid = item['pmid']
            rec = dict(id=doi or 'MED:' + pmid, pubmed=pmid, date=item['date'],
                       title=item['title'], journal=item['journal'], discovered=end,
                       url='https://doi.org/' + doi if doi else f'https://pubmed.ncbi.nlm.nih.gov/{pmid}/',
                       level=level(item['title']), material='材料与版本待核',
                       review='title-reported' if in_title else 'abstract-candidate',
                       evidence='题名含该物种学名，完成度待核。' if in_title else '仅摘要命中学名，组装对象待核。',
                       source='PubMed', checked=None, addedAt=stamp)
            dest.append(rec)
            dest.sort(key=lambda r: r.get('date') or '', reverse=True)
            if not known & keys:
                fresh.add(pmid)
            known.update(keys)
            added.append([nodes[name]['uid'], pmid])
            affected.add(name)
            newest = max(newest, item['date'])
            nodes[name]['literatureSearch']['resultCount'] += 1
    for n in nodes.values():
        s = n['literatureSearch']
        s.setdefault('baselineDate', s.get('date'))
        s.update(date=end, complete=True, source='Europe PMC 历史记录 + PubMed 增量')
    result = dict(lastSuccess=stamp, start=batch['start'], end=end, screened=batch['screened'],
                  matched=len(batch['papers']), newArticles=len(fresh), newLinks=len(added),
                  affected=len(affected), newest=newest, source='PubMed', links=added)
    p['schema'] = 3
    p['annotationDate'] = end
    lit = p['literature']
    lit.setdefault('baselineDate', lit['date'])
    lit['date'] = end
    lit['update'] = result
    lit['totalNew'] = lit.get('totalNew', 0) + len(fresh)
    lit['linkedArticles'] = len({next(iter(sorted(identities(r)))) for n in nodes.values()
                               for r in n['assemblyRecords']})
    p['revision'] = uuid.uuid4().hex
    return result


