# 單字記憶卡

間隔重複（spaced repetition）背單字網頁 App。可在 iPhone、iPad、Android 和電腦瀏覽器上使用，支援多帳號。帳號和學習紀錄只存在各自裝置的瀏覽器裡（IndexedDB），不需要伺服器。

## 放上 GitHub Pages

1. 在 GitHub 建一個新的 repo（例如 `vocab-cards`），設為 Public。
2. 把這個資料夾裡的**所有檔案和資料夾**上傳到 repo 根目錄：在 repo 頁面按 **Add file → Upload files**，把整包內容拖進去，再按 **Commit changes**。
3. 到 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 **Save**。
4. 等 1–2 分鐘，網址會是 `https://<你的帳號>.github.io/vocab-cards/`。

更新程式或單字資料後，請把 `sw.js` 裡的 `VERSION` 改一下（例如加日期），手機才會抓到新版。

## 在手機上使用

- **iPhone／iPad**：用 Safari 打開網址 → 分享 → **加入主畫面**。
- **Android**：用 Chrome 打開 → 選單 → **安裝應用程式**／加入主畫面。

加入主畫面後可以離線使用，資料也比較不會被瀏覽器自動清掉。iOS Safari 在長時間沒開啟時可能清除網站資料，請定期在「帳號設定 → 備份此帳號」下載備份檔。

## 功能

- 複習間隔：5 秒 → 25 秒 → 2 分 → 10 分 → 1 小時 → 5 小時 → 1 天 → 6 天 → 15 天 → 38 天 → 95 天 …（之後每次 ×2.5）。按 ✕ 就從頭開始。
- 每天三個時段（早上 04–11、中午 11–17、晚上 17–隔天 04），每個時段一次，預設 20 分鐘（可在帳號設定改）。上方倒數條是番茄鐘，切到背景時會暫停。
- 先複習到期的舊字，再學新字；每日新字上限預設 20（可調整）。
- A 面：單字＋詞性，點單字發音；✓ 下一張、✕ 翻到 B 面。
- B 面：單字、詞性、音標、中文解釋、英文解釋、例句（自動念出單字和中文）。點例句裡的單字會跳出中英文意思並發音，點其他地方或滑動就消失。
- 學習進度：學過/熟記字數、連續天數、14 天答題圖、未來 7 天複習量、各單字庫進度。
- 匯入 CSV：欄位 `word, pos, 中文, English, 例句`，只填單字也可以；缺的資料先查內建字庫，再連網查（dictionaryapi.dev、MyMemory）。
- 帳號可設 4 位數密碼；可備份與還原。

## 內建單字庫

| 單字庫 | 字數 | 來源 |
|---|---|---|
| 入門 A1 | 1,060 | CEFR-J Wordlist A1 |
| 國小高年級–國二 A2–B1 | 3,382 | CEFR-J Wordlist A2–B1 |
| 國二以上 B1–B2 | 4,557 | CEFR-J Wordlist B1–B2 |
| 高中以上：大考 L4–6 ＋ AWL | 3,286 | 大考中心《高中英文參考詞彙表》Level 4–6、Coxhead AWL |

新字從所選單字庫中還沒學過的字隨機出題。B1 字同時出現在第二、三庫，學習進度依單字共用。

## 資料來源與授權

- CEFR-J Wordlist Ver1.6（東京外國語大學 投野由紀夫研究室），需註明出處。
- 大學入學考試中心《高中英文參考詞彙表》（108 版），著作權屬財團法人大學入學考試中心基金會，僅供非營利使用，轉載請註明出處。
- Academic Word List（Averil Coxhead, 2000）。
- ECDICT（skywind3000，MIT License）：中文解釋、音標、詞形變化。
- WordNet 3.0（Princeton University）：英文解釋、部分例句。
- Tatoeba（CC BY 2.0 FR）：例句與例句翻譯。
- 約 2,000 句例句和少數解釋為另行撰寫（`tools/examples/`、`tools/overrides.tsv`）。

中英文解釋多為自動整理，可能有不夠精準的地方。若要修正，可在 `tools/overrides.tsv` 加一行 `單字<TAB>z<TAB>中文`（e＝英文解釋，x＝例句），再執行 `tools/build_data.py` 重新產生 `data/`（腳本裡的原始資料路徑需依你的電腦調整）。

本專案為非營利學習用途。
