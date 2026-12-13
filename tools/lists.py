"""Чеклісти кінозалу: IMDb Top 250, «Оскар» за найкращий фільм, «Золота пальмова гілка».

Запуск (з кореня репозиторію):  python tools/lists.py
Результат: docs/lists.json — сайт читає його сам, після цього лишається закомітити й запушити.

Звідки дані:
  * Top 250 — офіційні бази IMDb для некомерційного використання (datasets.imdbws.com).
    Точну формулу IMDb не публікує, тому це наближення: зважена оцінка фільмів
    з великою кількістю голосів. Зазвичай збігається з офіційним списком на ~95%.
  * «Оскар» і Канни — Wikidata (нагорода P166), точні списки.
  * Українські назви — Wikidata, постери — підказки пошуку IMDb (як і в пошуку на сайті).
Бази IMDb (~250 МБ) кешуються в tools/.cache на добу; ключ --fresh качає заново.
"""
import csv
import gzip
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools', '.cache')
OUT = os.path.join(ROOT, 'docs', 'lists.json')
UA = 'HallOfFame-lists/1.0 (personal, non-commercial)'
MIN_VOTES = 25000   # поріг IMDb для Top 250
M = 25000           # вага «середнього» у формулі
csv.field_size_limit(10 ** 7)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def get(url, data=None, headers=None, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:  # мережа буває нестабільна
            if i == tries - 1:
                raise
            print('  повтор:', e)
            time.sleep(3 * (i + 1))


def dataset(name, fresh):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if fresh or not os.path.exists(path) or time.time() - os.path.getmtime(path) > 86400:
        print('Завантажую', name, '…')
        tmp = path + '.part'
        req = urllib.request.Request('https://datasets.imdbws.com/' + name, headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=300) as r, open(tmp, 'wb') as f:
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                f.write(chunk)
        os.replace(tmp, path)
    return path


def rows(path):
    with gzip.open(path, 'rt', encoding='utf-8', newline='') as f:
        rd = csv.reader(f, delimiter='\t', quoting=csv.QUOTE_NONE)
        next(rd)
        yield from rd


def top250(fresh):
    ratings = {}
    for tid, avg, votes in rows(dataset('title.ratings.tsv.gz', fresh)):
        if int(votes) >= MIN_VOTES:
            ratings[tid] = (float(avg), int(votes))
    films = []
    for r in rows(dataset('title.basics.tsv.gz', fresh)):
        tid, ttype, title, _orig, _adult, year = r[:6]
        genres = r[8] if len(r) > 8 else ''
        if ttype != 'movie' or tid not in ratings or 'Documentary' in genres:
            continue
        avg, votes = ratings[tid]
        films.append({'imdb': tid, 'en': title, 'y': int(year) if year.isdigit() else None, 'r': avg, 'v': votes})
    c = sum(f['r'] for f in films) / len(films)
    for f in films:
        f['wr'] = (f['v'] / (f['v'] + M)) * f['r'] + (M / (f['v'] + M)) * c
    films.sort(key=lambda f: -f['wr'])
    out = []
    for i, f in enumerate(films[:250]):
        out.append({'n': i + 1, 'imdb': f['imdb'], 'en': f['en'], 'y': f['y'], 'r': f['r']})
    return out


def sparql(q):
    body = urllib.parse.urlencode({'query': q}).encode()
    d = json.loads(get('https://query.wikidata.org/sparql', body, {'Accept': 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded'}))
    return d['results']['bindings']


def award(qid):
    q = f'''SELECT ?imdb ?en ?y WHERE {{
  ?film p:P166 ?st. ?st ps:P166 wd:{qid}. OPTIONAL {{ ?st pq:P585 ?t }}
  ?film wdt:P345 ?imdb. FILTER(STRSTARTS(?imdb, "tt"))
  OPTIONAL {{ ?film rdfs:label ?en FILTER(lang(?en) = "en") }}
  BIND(YEAR(?t) AS ?y)
}}'''
    seen, out = set(), []
    for b in sparql(q):
        tid = b['imdb']['value']
        if tid in seen:
            continue
        seen.add(tid)
        out.append({'imdb': tid, 'en': b.get('en', {}).get('value', tid), 'aw': int(b['y']['value']) if 'y' in b else None})
    out.sort(key=lambda x: -(x['aw'] or 0))
    for i, x in enumerate(out):
        x['n'] = i + 1
    return out


def uk_and_year(ids):
    res = {}
    ids = sorted(ids)
    for i in range(0, len(ids), 150):
        vals = ' '.join(f'"{x}"' for x in ids[i:i + 150])
        q = f'''SELECT ?imdb (SAMPLE(?uk) AS ?u) (MIN(YEAR(?d)) AS ?y) WHERE {{
  VALUES ?imdb {{ {vals} }} ?film wdt:P345 ?imdb.
  OPTIONAL {{ ?film rdfs:label ?uk FILTER(lang(?uk) = "uk") }} OPTIONAL {{ ?film wdt:P577 ?d }}
}} GROUP BY ?imdb'''
        for b in sparql(q):
            res[b['imdb']['value']] = (b.get('u', {}).get('value'), int(b['y']['value']) if 'y' in b else None)
        time.sleep(1)
    return res


def posters(ids):
    path = os.path.join(CACHE, 'posters.json')
    cache = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
    todo = [x for x in ids if x not in cache]
    for k, tid in enumerate(todo):
        try:
            d = json.loads(get(f'https://v3.sg.media-imdb.com/suggestion/x/{tid}.json'))
            hit = next((x for x in d.get('d', []) if x.get('id') == tid), None)
            u = hit and hit.get('i', {}).get('imageUrl')
            cache[tid] = re.sub(r'\._V1_.*\.jpg$', '._V1_SX600.jpg', u) if u and u.startswith('https://m.media-amazon.com/images/') else None
        except Exception as e:
            print('  без постера', tid, e)
        if k % 25 == 24:
            print(f'  постери {k + 1}/{len(todo)}')
            json.dump(cache, open(path, 'w', encoding='utf-8'))
        time.sleep(0.15)
    json.dump(cache, open(path, 'w', encoding='utf-8'))
    return cache


def main():
    fresh = '--fresh' in sys.argv
    print('IMDb Top 250 …')
    top = top250(fresh)
    print('«Оскар» і Канни з Wikidata …')
    oscar = award('Q102427')   # Academy Award for Best Picture
    palme = award('Q179808')   # Palme d'Or
    ids = {x['imdb'] for lst in (top, oscar, palme) for x in lst}
    print('Українські назви …')
    meta = uk_and_year(ids)
    print('Постери …')
    post = posters(sorted(ids))
    for lst in (top, oscar, palme):
        for x in lst:
            uk, y = meta.get(x['imdb'], (None, None))
            if uk:
                x['t'] = uk
            if not x.get('y') and y:
                x['y'] = y
            if post.get(x['imdb']):
                x['p'] = post[x['imdb']]
    doc = {
        'at': date.today().isoformat(),
        'lists': [
            {'id': 'top250', 'name': 'IMDb Top 250', 'src': 'за базами IMDb, наближено', 'items': top},
            {'id': 'oscar', 'name': '«Оскар» за найкращий фільм', 'src': 'Wikidata', 'items': oscar},
            {'id': 'palme', 'name': 'Золота пальмова гілка', 'src': 'Wikidata', 'items': palme},
        ],
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Готово: {OUT} — Top 250: {len(top)}, «Оскар»: {len(oscar)}, Канни: {len(palme)}')
    print('Перші 10:', ', '.join(x.get('t') or x['en'] for x in top[:10]))


if __name__ == '__main__':
    main()
