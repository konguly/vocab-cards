"""Split build output (bank-*.json, lexicon.json) into small files for fast loading.
Usage: python3 split_data.py <build_data_dir> <repo_data_dir>"""
import json, os, sys, shutil
SRC, DST = sys.argv[1], sys.argv[2]
CH = 150
PICTO = json.load(open(os.path.join(os.path.dirname(__file__), 'arasaac.json')))
MORPH = json.load(open(os.path.join(os.path.dirname(__file__), 'morph.json')))
EMOJI = json.load(open(os.path.join(os.path.dirname(__file__), 'emoji.json')))
idx = json.load(open(f'{SRC}/banks.json'))
for b in idx:
    if os.path.isdir(f"{DST}/{b['id']}"):
        shutil.rmtree(f"{DST}/{b['id']}")
new_idx = []
for b in idx:
    words = json.load(open(f"{SRC}/bank-{b['id']}.json"))['words']
    os.makedirs(f"{DST}/{b['id']}", exist_ok=True)
    for i in range(0, len(words), CH):
        chunk = [{k: v for k, v in w.items() if k != 'f'} for w in words[i:i + CH]]
        for w in chunk:
            e = EMOJI.get(w['w']) or EMOJI.get(w['w'].lower())
            if e: w['em'] = e
            if w['w'] in PICTO: w['pg'] = PICTO[w['w']]
            if w['w'] in MORPH: w['mo'] = MORPH[w['w']]
        json.dump({'words': chunk}, open(f"{DST}/{b['id']}/c{i // CH}.json", 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'id': b['id'], 'chunk': CH, 'words': [w['w'] for w in words]},
              open(f"{DST}/{b['id']}/index.json", 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    b = dict(b); b['file'] = f"data/{b['id']}/index.json"; b['desc'] = b['desc'].replace('，依常用度排序', '')
    new_idx.append(b)
json.dump(new_idx, open(f'{DST}/banks.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
L = json.load(open(f'{SRC}/lexicon.json'))
if os.path.isdir(f'{DST}/lex'):
    shutil.rmtree(f'{DST}/lex')
os.makedirs(f'{DST}/lex')
groups = {}
def key(w):
    w = w.lower()
    a = w[0] if 'a' <= w[0] <= 'z' else '_'
    b = w[1] if len(w) > 1 and 'a' <= w[1] <= 'z' else '_'
    return a + b
for w, v in L['lex'].items():
    v = [v[0], v[1][:90]]
    groups.setdefault(key(w), {'lex': {}, 'forms': {}})['lex'][w] = v
for f, lem in L['forms'].items():
    groups.setdefault(key(f), {'lex': {}, 'forms': {}})['forms'][f] = lem
for k, g in groups.items():
    json.dump(g, open(f'{DST}/lex/{k}.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
