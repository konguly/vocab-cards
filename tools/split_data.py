"""Split build output (bank-*.json, lexicon.json) into small files for fast loading.
Usage: python3 split_data.py <build_data_dir> <repo_data_dir>"""
import json, os, sys, shutil
SRC, DST = sys.argv[1], sys.argv[2]
CH = 150
PICTO = json.load(open(os.path.join(os.path.dirname(__file__), 'arasaac.json')))
MORPH = json.load(open(os.path.join(os.path.dirname(__file__), 'morph.json')))
EMOJI = json.load(open(os.path.join(os.path.dirname(__file__), 'emoji.json')))
idx = json.load(open(f'{SRC}/banks.json'))
# 學習者辭典風格內容（自行撰寫）：tools/learner/<bank>.tsv
# 欄位：單字、英英解釋、例句（*目標字*）、搭配詞（|分隔）、片語（片語=中文，|分隔）、主題
import glob, re
LEARN = {}
for fn in sorted(glob.glob(os.path.join(os.path.dirname(__file__), 'learner', '*.tsv'))):
    for line in open(fn, encoding='utf-8'):
        if not line.strip() or line.startswith('#'): continue
        c = (line.rstrip('\n').split('\t') + [''] * 6)[:6]
        w, d, x, co, pr, tp = [t.strip() for t in c]
        LEARN[w] = {'d': d, 'x': x, 'co': [t.strip() for t in co.split('|') if t.strip()],
                    'pr': [[t.split('=', 1)[0].strip(), t.split('=', 1)[1].strip() if '=' in t else ''] for t in pr.split('|') if t.strip()],
                    'tp': tp}
# 主題字群：同主題的字，依單字庫順序（先簡單後難）
TOPIC = {}
for b in idx:
    for w in json.load(open(f"{SRC}/bank-{b['id']}.json"))['words']:
        L_ = LEARN.get(w['w'])
        if L_ and L_['tp'] and w['w'] not in TOPIC.get(L_['tp'], []): TOPIC.setdefault(L_['tp'], []).append(w['w'])
def apply_learner(w):
    L_ = LEARN.get(w['w'])
    if not L_: return
    if L_['d']: w['e'] = L_['d']
    if L_['x']:
        w['xw'] = re.findall(r'\*([^*]+)\*', L_['x'])
        w['x'] = L_['x'].replace('*', '')
        w.pop('xz', None)
    if L_['co']: w['co'] = L_['co']
    if L_['pr']: w['pr'] = L_['pr']
    if L_['tp']:
        w['tp'] = L_['tp']
        lst = TOPIC.get(L_['tp'], []); i = lst.index(w['w']) if w['w'] in lst else 0
        w['tg'] = sorted([t for t in lst if t != w['w']], key=lambda t: abs(lst.index(t) - i))[:10]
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
            apply_learner(w)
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
    v = [v[0], (LEARN[w]['d'] if w in LEARN and LEARN[w]['d'] else v[1])[:90]]
    groups.setdefault(key(w), {'lex': {}, 'forms': {}})['lex'][w] = v
for f, lem in L['forms'].items():
    groups.setdefault(key(f), {'lex': {}, 'forms': {}})['forms'][f] = lem
for k, g in groups.items():
    json.dump(g, open(f'{DST}/lex/{k}.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
# 補充字（三套字表比對後加入，接在各庫最後面）
import subprocess
subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'add_extra.py'), DST], check=True)
