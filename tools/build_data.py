"""Build word-bank JSON files for the vocab app.

Sources (all open / non-profit use):
- CEFR-J Wordlist (A1-B2)            -> levels for bank 1 & 2
- CEEC 高中英文參考詞彙表 (108)       -> bank 3 levels 4-6
- Coxhead Academic Word List         -> bank 3
- ECDICT (MIT)                       -> Chinese meanings, phonetics, inflections
- WordNet 3.0 (via NLTK)             -> English definitions, fallback examples
- Tatoeba eng-cmn pairs (CC-BY 2.0)  -> example sentences + Chinese translation
- wordfreq                           -> frequency ordering
"""
import csv, json, re, sys, os, collections
import openpyxl, opencc, nltk
from wordfreq import zipf_frequency

DL = '/home/claude/dl'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/build/data'
os.makedirs(OUT, exist_ok=True)
nltk.data.path.insert(0, DL + '/wnroot')
from nltk.corpus import wordnet as wn

cc = opencc.OpenCC('s2twp')
csv.field_size_limit(10**9)

# ---------- ECDICT ----------
EC = {}
EC_EXACT = {}
for row in csv.DictReader(open(DL + '/ecdict/ecdict.csv', encoding='utf-8')):
    w = row['word']
    lw = w.lower()
    EC_EXACT[w] = row
    if lw in EC and EC[lw]['word'] == lw:
        continue  # prefer lowercase entry
    EC[lw] = row
print('ecdict', len(EC))

# inflection -> lemma
FORM2LEMMA = {}
LEMMA_FORMS = collections.defaultdict(set)
for lw, row in EC.items():
    ex = row['exchange']
    if not ex:
        continue
    for part in ex.split('/'):
        if ':' not in part:
            continue
        k, v = part.split(':', 1)
        v = v.lower()
        if k in 'pdi3srt' and v and v != lw and ' ' not in v:
            LEMMA_FORMS[lw].add(v)
            FORM2LEMMA.setdefault(v, lw)

POSMAP = {'n': 'n', 'v': 'v', 'vt': 'v', 'vi': 'v', 'a': 'adj', 'adj': 'adj', 'ad': 'adv', 'adv': 'adv',
          'prep': 'prep', 'conj': 'conj', 'pron': 'pron', 'int': 'int', 'interj': 'int', 'num': 'num',
          'art': 'art', 'aux': 'aux', 'det': 'det', 'abbr': 'abbr'}

BAD = re.compile(r'(过去式|過去式|过去分词|過去分詞|复数|複數|现在分词|現在分詞|第三人称|第三人稱|比较级|比較級|最高级|最高級|的变体|=)')


def clean_item(s):
    s = re.sub(r'[（(][^）)]*[）)]', '', s)
    s = re.sub(r'\[[^\]]*\]', '', s)
    s = re.sub(r'<[^>]*>', '', s)
    s = s.strip(' ,，;；.。…')
    return s


def ec_meanings(lw):
    """return OrderedDict pos -> [meanings] (simplified)"""
    row = EC.get(lw)
    res = collections.OrderedDict()
    if not row:
        return res
    for line in row['translation'].replace('\\n', '\n').split('\n'):
        line = line.strip()
        if not line or line.startswith('['):
            continue
        m = re.match(r'^([a-z]+)\.\s*(.*)$', line)
        if m and m.group(1) in POSMAP:
            pos, body = POSMAP[m.group(1)], m.group(2)
        else:
            pos, body = '?', line
        if BAD.search(body) and len(body) < 40:
            continue
        for it in re.split(r'[,，;；]', body):
            it = clean_item(it)
            if not it or BAD.search(it) or len(it) > 8 or re.search(r'[A-Za-z]{3,}', it):
                continue
            lst = res.setdefault(pos, [])
            if it not in lst:
                lst.append(it)
    return res


def zh_for(lw, poses, maxn=3):
    mm = ec_meanings(lw)
    if not mm:
        return ''
    parts = []
    used = set()
    want = []
    for p in poses:
        alts = {'det': ['det', 'adj', 'pron'], 'aux': ['aux', 'v'], 'art': ['art', 'adj']}.get(p, [p])
        want.append((p, alts))
    for p, alts in want:
        items = []
        for a in alts:
            if a in mm:
                items = [x for x in mm[a] if x not in used]
                break
        if items:
            items = items[:maxn if not parts else 2]
            used.update(items)
            parts.append((p, items))
    if not parts:
        k = next(iter(mm))
        parts = [(k if k != '?' else (poses[0] if poses else ''), mm[k][:maxn])]
    if len(parts) == 1:
        s = '、'.join(parts[0][1])
    else:
        s = '；'.join(f'{p}. ' + '、'.join(it) for p, it in parts)
    return cc.convert(s)


def zh_short(lw):
    mm = ec_meanings(lw)
    items = []
    for k, v in mm.items():
        for x in v:
            if x not in items:
                items.append(x)
            if len(items) >= 3:
                break
        if len(items) >= 3:
            break
    return cc.convert('、'.join(items))


WNPOS = {'n': ['n'], 'v': ['v'], 'adj': ['a', 's'], 'adv': ['r']}


OVR = {}
AUTH = {}
import glob
for fn in glob.glob('/home/claude/build/examples/*.tsv'):
    for line in open(fn, encoding='utf-8'):
        p = line.rstrip('\n').split('\t')
        if len(p) == 2 and p[1]:
            AUTH[p[0]] = p[1]
if os.path.exists('/home/claude/build/overrides.tsv'):
    for line in open('/home/claude/build/overrides.tsv', encoding='utf-8'):
        if line.strip() and not line.startswith('#'):
            p = line.rstrip('\n').split('\t')
            if len(p) >= 3:
                OVR.setdefault(p[0], {})[p[1]] = p[2]
EN_SRC = {}


def clean_def(d):
    segs = [x.strip() for x in d.split(';')]
    segs = [x for x in segs if x and ' - ' not in x and not x.startswith('"')]
    return '; '.join(segs[:2])


def en_def(word, poses):
    r = _en_def(word, poses)
    return r


def _en_def(word, poses):
    key = word.replace(' ', '_')
    EN_SRC[word] = 'wn'
    if set(poses) & {'det', 'prep', 'conj', 'pron', 'aux', 'art', 'int'} and len(poses) == 1:
        EN_SRC[word] = 'fn'
        return ''
    best = None
    for p in poses:
        for wp in WNPOS.get(p, []):
            for s in wn.synsets(key, wp):
                lem = [l for l in s.lemmas() if l.name().lower() == key.lower() and l.name()[0].islower() == key[0].islower()]
                if lem:
                    c = lem[0].count()
                    if best is None or c > best[0]:
                        best = (c, s)
                    break
    if best:
        return clean_def(best[1].definition())
    for p in poses:
        for wp in WNPOS.get(p, []):
            for s in wn.synsets(key, wp):
                names = [l.name().lower() for l in s.lemmas()]
                if key.lower() in names:
                    return s.definition()
    for s in wn.synsets(key):
        return clean_def(s.definition())
    EN_SRC[word] = 'ec'
    return ''
    row = EC.get(word.lower())
    if row and row['definition']:
        line = row['definition'].replace('\\n', '\n').split('\n')[0]
        line = re.sub(r'^[a-z]+\.\s*', '', line).strip()
        line = re.sub(r'\s+', ' ', line)
        if 3 < len(line) < 160:
            return line
    return ''


# ---------- Tatoeba ----------
TOK = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?")
sents = []
seen = set()
for line in open(DL + '/repos/Tensorflow2.0_cmntoEng_byJiLinCheng/cmn.txt', encoding='utf-8'):
    parts = line.rstrip('\n').split('\t')
    if len(parts) < 2:
        continue
    en, zh = parts[0].strip(), parts[1].strip()
    if en in seen:
        continue
    seen.add(en)
    toks = [t.lower() for t in TOK.findall(en)]
    if 4 <= len(toks) <= 16:
        sents.append((en, zh, toks))
print('sentences', len(sents))
TOKIDX = collections.defaultdict(list)
for i, (_, _, toks) in enumerate(sents):
    for t in set(toks):
        TOKIDX[t].append(i)

ZIPF = {}


def zf(t):
    if t not in ZIPF:
        ZIPF[t] = zipf_frequency(t, 'en')
    return ZIPF[t]


USED = collections.Counter()


def sent_score(i, forms):
    en, zh, toks = sents[i]
    others = [t for t in toks if t not in forms]
    hard = max([max(0.0, 5.0 - zf(t)) for t in others] + [0])
    return hard * 2 + abs(len(toks) - 9) * 0.3 + USED[i] * 3


def pick_example(word):
    lw = word.lower()
    if ' ' in lw:
        words = lw.split()
        cand = set(TOKIDX.get(words[0], []))
        for w in words[1:]:
            cand &= set(TOKIDX.get(w, []))
        cand = [i for i in cand if re.search(r'\b' + re.escape(lw) + r'\b', sents[i][0].lower())]
        forms = set(words)
    else:
        forms = {lw} | LEMMA_FORMS.get(lw, set())
        pre = lw[:max(3, len(lw) - 2)]
        tier1 = {f for f in forms if f.startswith(pre)}
        cand = set()
        for f in tier1:
            cand |= set(TOKIDX.get(f, []))
        if not cand:
            for f in forms:
                cand |= set(TOKIDX.get(f, []))
        cand = list(cand)
    if cand:
        best = min(cand, key=lambda i: sent_score(i, forms))
        USED[best] += 1
        return sents[best][0], cc.convert(sents[best][1])
    # WordNet fallback
    key = word.replace(' ', '_')
    best = None
    for s in wn.synsets(key):
        for ex in s.examples():
            toks = [t.lower() for t in TOK.findall(ex)]
            ok = (lw in ex.lower()) if ' ' in lw else any(t in forms for t in toks)
            if ok and 4 <= len(toks) <= 18:
                sc = abs(len(toks) - 9)
                if best is None or sc < best[0]:
                    best = (sc, ex)
        if best:
            break
    if best:
        ex = best[1].strip().strip('"')
        ex = ex[0].upper() + ex[1:]
        if ex[-1] not in '.!?':
            ex += '.'
        return ex, ''
    return '', ''


def syn_ant(word, poses):
    key = word.replace(' ', '_')
    lk = key.lower()
    cands = []
    for p in poses:
        for wp in WNPOS.get(p, []):
            for s in wn.synsets(key, wp):
                lem = [l for l in s.lemmas() if l.name().lower() == lk]
                if lem:
                    cands.append((lem[0].count(), s, lem[0]))
    cands.sort(key=lambda x: -x[0])
    syn, ant = [], []
    multi = ' ' in word or '-' in word
    def ok(n, minz):
        if n.lower() == word.lower() or any(ch.isupper() for ch in n):
            return False
        if not multi and (' ' in n or '-' in n):
            return False
        return zipf_frequency(n, 'en') >= minz
    if cands:
        top = cands[0][0]
        use = [c for i, c in enumerate(cands[:2]) if i == 0 or c[0] >= max(5, top * 0.5)]
        pool = []
        for _, s, l in use:
            pool += [(o.count(), o.name()) for o in s.lemmas() if o.count() >= 1]
        pool.sort(key=lambda x: -x[0])
        for _, n in pool:
            n = n.replace('_', ' ')
            if ok(n, 3.3) and n not in syn:
                syn.append(n)
    for _, s, l in cands[:4]:
        for a in l.antonyms():
            n = a.name().replace('_', ' ')
            if ok(n, 2.8) and n not in ant:
                ant.append(n)
    if cands and not ant and cands[0][1].pos() in 'as':
        for sim in cands[0][1].similar_tos():
            for o in sim.lemmas():
                for a in o.antonyms():
                    n = a.name().replace('_', ' ')
                    if ok(n, 3.3) and n not in ant:
                        ant.append(n)
    return syn[:4], ant[:3]


SYNANT = {}
for line in open('/home/claude/build/synant.tsv', encoding='utf-8'):
    if line.startswith('#') or not line.strip():
        continue
    p = (line.rstrip('\n').split('\t') + ['', ''])[:3]
    SYNANT[p[0]] = ([x.strip() for x in p[1].split(',') if x.strip()], [x.strip() for x in p[2].split(',') if x.strip()])


def phon(lw):
    row = EC.get(lw)
    if not row or not row['phonetic']:
        return ''
    return row['phonetic'].replace('ә', 'ə').replace('ɒ', 'ɔ')


ABBR = {'noun': 'n', 'verb': 'v', 'adjective': 'adj', 'adverb': 'adv', 'pronoun': 'pron', 'preposition': 'prep',
        'determiner': 'det', 'conjunction': 'conj', 'number': 'num', 'modal auxiliary': 'aux', 'be-verb': 'v',
        'interjection': 'int', 'do-verb': 'v', 'have-verb': 'v', 'infinitive-to': 'prep'}


def first_variant(h):
    return h.split('/')[0].strip()


# ---------- word lists ----------
cefr = collections.OrderedDict()  # word -> {'levels':set,'pos':[]}
for r in csv.DictReader(open(DL + '/cefrj/cefrj.csv')):
    w = first_variant(r['headword'])
    d = cefr.setdefault(w, {'levels': set(), 'pos': []})
    d['levels'].add(r['CEFR'])
    p = ABBR.get(r['pos'], 'n')
    if p not in d['pos']:
        d['pos'].append(p)

ws = openpyxl.load_workbook(DL + '/repos/hs6k/高中6K字-108版_含中譯.xlsx', read_only=True)['字表（ word list ）']
ceec = collections.OrderedDict()
for row in list(ws.iter_rows(values_only=True))[1:]:
    if not row[0]:
        continue
    w = first_variant(str(row[0]))
    poses = [p.strip('.') for p in str(row[1] or 'n.').split('/') if p.strip('.')]
    if w not in ceec:
        ceec[w] = {'level': int(row[2]), 'pos': poses}

awl = []
for line in open(DL + '/repos/awl/data/AWL.txt', encoding='utf-8', errors='ignore'):
    if not line.strip() or line.startswith('Sublist') or line[0] in '\t ':
        continue
    awl.append(line.strip())
awl = list(dict.fromkeys(awl))
print('cefr', len(cefr), 'ceec', len(ceec), 'awl', len(awl))


def guess_pos(lw):
    mm = ec_meanings(lw)
    ks = [k for k in mm if k != '?']
    return ks[:2] or ['n']


def entry(w, poses):
    lw = w.lower()
    if w != lw and w in EC_EXACT:
        EC[lw] = EC_EXACT[w]
    z = zh_for(lw, poses)
    if not z and lw in FORM2LEMMA:
        z = zh_for(FORM2LEMMA[lw], poses)
    e = en_def(w, poses)
    x, xz = pick_example(w)
    if not x and w in AUTH:
        x = AUTH[w]
    o = OVR.get(w, {})
    z = o.get('z', z); e = o.get('e', e)
    if 'x' in o:
        x, xz = o['x'], o.get('xz', '')
    sy, an = syn_ant(w, poses)
    if w in SYNANT:
        sy, an = SYNANT[w]
    d = {'w': w, 'p': '/'.join(p + '.' for p in poses), 'ph': phon(lw), 'z': z, 'e': e, 'x': x, 'xz': xz,
            'f': round(zipf_frequency(w, 'en') - (2.5 if any(ch.isupper() for ch in w) else 0), 2)}
    if sy: d['sy'] = sy
    if an: d['an'] = an
    return d


ENTRY_CACHE = {}


def get_entry(w, poses):
    k = (w, tuple(poses))
    if k not in ENTRY_CACHE:
        ENTRY_CACHE[k] = entry(w, poses)
    return ENTRY_CACHE[k]


banks = [
    {'id': 'a1', 'name': '入門 A1', 'desc': '國小中高年級．最基礎常用字（CEFR-J A1）',
     'words': [(w, d['pos']) for w, d in cefr.items() if 'A1' in d['levels']]},
    {'id': 'a2b1', 'name': '國小高年級–國二 A2–B1', 'desc': 'CEFR-J A2–B1 字表，依常用度排序',
     'words': [(w, d['pos']) for w, d in cefr.items() if d['levels'] & {'A2', 'B1'} and 'A1' not in d['levels']]},
    {'id': 'b1b2', 'name': '國二以上 B1–B2', 'desc': 'CEFR-J B1–B2 字表，依常用度排序',
     'words': [(w, d['pos']) for w, d in cefr.items() if d['levels'] & {'B1', 'B2'} and not d['levels'] & {'A1', 'A2'}]},
    {'id': 'adv', 'name': '高中以上：大考 L4–6 ＋ AWL', 'desc': '大考中心高中英文參考詞彙表 Level 4–6 與學術字彙 AWL 570 字族',
     'words': [(w, d['pos']) for w, d in ceec.items() if d['level'] >= 4] +
              [(w, guess_pos(w.lower())) for w in awl]},
]

lexicon_tokens = set()
gaps = collections.defaultdict(list)
index = []
for b in banks:
    seen_w = set()
    items = []
    for w, poses in b['words']:
        if w.lower() in seen_w or w[0] in "'’":
            continue
        seen_w.add(w.lower())
        items.append(get_entry(w, poses))
    items.sort(key=lambda d: -d['f'])
    for it in items:
        for k in ('z', 'e', 'x'):
            if not it[k]:
                gaps[k].append(it['w'])
        for t in TOK.findall(it['x']):
            lexicon_tokens.add(t.lower())
        lexicon_tokens.add(it['w'].lower())
        for n in it.get('sy', []) + it.get('an', []):
            lexicon_tokens.add(n.lower())
    json.dump({'id': b['id'], 'name': b['name'], 'desc': b['desc'], 'words': items},
              open(f"{OUT}/bank-{b['id']}.json", 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    index.append({'id': b['id'], 'name': b['name'], 'desc': b['desc'], 'count': len(items), 'file': f"data/bank-{b['id']}.json"})
    print(b['id'], len(items))

json.dump(index, open(f'{OUT}/banks.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# ---------- popup lexicon ----------
lex = {}
forms = {}
for t in sorted(lexicon_tokens):
    lemma = t if t in EC and ec_meanings(t) else FORM2LEMMA.get(t, t)
    if t != lemma:
        forms[t] = lemma
    if lemma in lex:
        continue
    z = zh_short(lemma)
    if not z:
        continue
    e = ''
    ss = wn.synsets(lemma)
    if ss:
        def cnt(s):
            return sum(l.count() for l in s.lemmas() if l.name().lower() == lemma)
        e = clean_def(max(ss, key=cnt).definition())
    else:
        e = en_def(lemma, [])
    lex[lemma] = [z, e[:120]]
json.dump({'lex': lex, 'forms': forms}, open(f'{OUT}/lexicon.json', 'w', encoding='utf-8'), ensure_ascii=False,
          separators=(',', ':'))
print('lexicon', len(lex), 'forms', len(forms))
json.dump(gaps, open('/home/claude/build/gaps.json', 'w'), ensure_ascii=False, indent=0)
print({k: len(v) for k, v in gaps.items()})
uniq = {k: sorted(set(v)) for k, v in gaps.items()}
json.dump(uniq, open('/home/claude/build/gaps_uniq.json', 'w'), ensure_ascii=False, indent=0)
print({k: len(v) for k, v in uniq.items()})
