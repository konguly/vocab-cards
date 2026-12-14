"""Append the extra words in tools/extra_words.json (words from Wordly Wise 3000,
Vocabulary Workshop and 4000 Essential English Words that the banks lacked)
to the end of each bank in data/.  Run after split_data.py.
Words are appended at the end so saved progress (keyed by word) is unaffected.
Usage: python3 add_extra.py <repo_data_dir>"""
import json, os, sys
DST = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'data')
T = os.path.dirname(__file__)
EXTRA = json.load(open(os.path.join(T, 'extra_words.json'), encoding='utf-8'))
PICTO = json.load(open(os.path.join(T, 'arasaac.json')))
MORPH = json.load(open(os.path.join(T, 'morph.json')))
EMOJI = json.load(open(os.path.join(T, 'emoji.json')))
banks = json.load(open(f'{DST}/banks.json', encoding='utf-8'))
have = set()
for b in banks:
    have.update(json.load(open(f"{DST}/{b['id']}/index.json", encoding='utf-8'))['words'])
def dump(o, fn):
    json.dump(o, open(fn, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
added = {}
for b in banks:
    new = [dict(e) for e in EXTRA if e['b'] == b['id'] and e['w'] not in have]
    if not new: continue
    idx = json.load(open(f"{DST}/{b['id']}/index.json", encoding='utf-8'))
    CH = idx['chunk']
    for e in new:
        e.pop('b', None)
        em = EMOJI.get(e['w']) or EMOJI.get(e['w'].lower())
        if em: e['em'] = em
        if e['w'] in PICTO: e['pg'] = PICTO[e['w']]
        if e['w'] in MORPH: e['mo'] = MORPH[e['w']]
        i = len(idx['words'])
        fn = f"{DST}/{b['id']}/c{i // CH}.json"
        chunk = json.load(open(fn, encoding='utf-8')) if os.path.exists(fn) else {'words': []}
        assert len(chunk['words']) == i % CH, (fn, len(chunk['words']), i % CH)
        chunk['words'].append(e)
        dump(chunk, fn)
        idx['words'].append(e['w'])
        have.add(e['w'])
    dump(idx, f"{DST}/{b['id']}/index.json")
    b['count'] = len(idx['words'])
    added[b['id']] = len(new)
json.dump(banks, open(f'{DST}/banks.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
# dictionary entries for tapping words in examples
def key(w):
    w = w.lower()
    return (w[0] if 'a' <= w[0] <= 'z' else '_') + (w[1] if len(w) > 1 and 'a' <= w[1] <= 'z' else '_')
groups = {}
for e in EXTRA:
    k = key(e['w'])
    if k not in groups:
        fn = f'{DST}/lex/{k}.json'
        groups[k] = json.load(open(fn, encoding='utf-8')) if os.path.exists(fn) else {'lex': {}, 'forms': {}}
    g = groups[k]
    if e['w'] not in g['lex']: g['lex'][e['w']] = [e['z'], e['e'][:90]]
    for f in e.get('xw', []):
        f = f.lower()
        if f != e['w'].lower() and ' ' not in f:
            gk = key(f)
            if gk not in groups:
                fn = f'{DST}/lex/{gk}.json'
                groups[gk] = json.load(open(fn, encoding='utf-8')) if os.path.exists(fn) else {'lex': {}, 'forms': {}}
            if f not in groups[gk]['lex'] and f not in groups[gk]['forms']: groups[gk]['forms'][f] = e['w']
for k, g in groups.items(): dump(g, f'{DST}/lex/{k}.json')
print(added, {b['id']: b['count'] for b in banks})
