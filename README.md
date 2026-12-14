# 單字記憶卡

間隔重複（spaced repetition）背單字網頁 App。可在 iPhone、iPad、Android 和電腦瀏覽器上使用，支援多帳號。帳號和學習紀錄只存在各自裝置的瀏覽器裡（IndexedDB），不需要伺服器。

## 放上 GitHub Pages

1. 在 GitHub 建一個新的 repo（例如 `vocab-cards`），設為 Public。
2. 把這個資料夾裡的**所有檔案和資料夾**上傳到 repo 根目錄：在 repo 頁面按 **Add file → Upload files**，把整包內容拖進去，再按 **Commit changes**。
3. 到 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 **Save**。
4. 等 1–2 分鐘，網址會是 `https://<你的帳號>.github.io/vocab-cards/`。

更新程式或單字資料後，請把 `sw.js` 裡的 `VERSION` 改一下（例如加日期），手機才會抓到新版。

## 在手機上使用

- **iPhone／iPad**：用 Safari 打開網址 → 分享 → **加入主畫面**。圖示會用 Safari 開啟（iOS 18 的主畫面網頁 App 模式在部分裝置上叫不出鍵盤，所以改用 Safari）。
- **Android**：用 Chrome 打開 → 選單 → **安裝應用程式**／加入主畫面。

加入主畫面後可以離線使用，資料也比較不會被瀏覽器自動清掉。iOS Safari 在長時間沒開啟時可能清除網站資料，建議登入雲端同步。

## 功能

- 四個作答按鈕（按鈕上會顯示下次多久後出現，參考 Anki）：
  - ✕ 不會：翻到 B 面，5 秒後重來。已熟記（≥6 天）的字答錯時，改成 10 分鐘後重學，之後從 1 天接回去，倍數 −0.2。
  - △ 模糊：翻到 B 面，留在同一關；熟記後間隔 ×1.2，倍數 −0.15。
  - ✓ 會：前進一關。新字第一次按「會」從 2 分鐘開始。
  - ★ 簡單：跳兩關；新字直接排到 6 天後；倍數 +0.15。
- 關卡：5 秒 → 25 秒 → 2 分 → 10 分 → 1 小時 → 5 小時 → 1 天 → 6 天，之後每次乘上這個字自己的倍數（起始 2.5，介於 1.3–3.5）。1 天以上的間隔隨機 ±5%。
- 先複習到期的舊字，再學新字；不限制每日新字數。
- A 面：新字和剛學的字（上次間隔不到 1 小時）顯示例句，單字用彩色標出；記得較久的字（1 小時以上的關卡）只顯示單字，測試是否真的記得。出現時自動念單字，點彩色單字重聽、「聽整句」念整句、點其他字看意思。
- A 面的拼讀圖與「發音」按鈕：單字上方用自然發音（Synthetic Phonics）的方式畫出字母組合（底線；a-e 這類分開的組合用弧線連起來）。按「發音」依序唸每個音素並讓對應字母亮起，最後整個字亮起、用系統語音唸整字。拆字資料和音素錄音直接讀同網域的[自然發音查詢](https://konguly.github.io/phonics/)（`phon.js`），縮寫（TV、Mr. 等）沒有拼讀圖。測試頁：`phontest.html`。
- 深色模式：帳號首頁的 🌓 可選「跟隨手機設定／淺色／深色」，記在這台裝置。
- B 面：單字、詞性、音標、中文解釋、英文解釋、同義字與反義字（點一下可看意思並發音）、字首字根字尾（自動念出單字和中文）。點例句裡的單字會跳出中英文意思並發音，點其他地方或滑動就消失。
- 學習進度：學過/熟記字數、連續天數、14 天答題圖、未來 7 天複習量、各單字庫進度。
- 匯入 CSV：欄位 `word, pos, 中文, English, 例句`，只填單字也可以；缺的資料先查內建字庫，再連網查（dictionaryapi.dev、MyMemory）。
- 帳號可設 4 位數密碼。
- 雲端同步（Firebase）：首頁按「☁️ 未登入」，用 Google 帳號或 Email 登入後，這台裝置上的所有學習帳號會同步到雲端；在其他裝置用同一個帳號登入即可接著學。資料庫規則限制每個登入帳號只能讀寫自己的資料（`users/{uid}/…`）。

## 內建單字庫

| 單字庫 | 字數 | 來源 |
|---|---|---|
| 入門 A1 | 1,060 | CEFR-J Wordlist A1 |
| 國小高年級–國二 A2–B1 | 3,422 | CEFR-J Wordlist A2–B1（＋補充 40 字） |
| 國二以上 B1–B2 | 5,187 | CEFR-J Wordlist B1–B2（＋補充 630 字） |
| 高中以上：大考 L4–6 ＋ AWL | 5,684 | 大考中心《高中英文參考詞彙表》Level 4–6、Coxhead AWL（＋補充 2,398 字） |

新字從所選單字庫中還沒學過的字隨機出題。B1 字同時出現在第二、三庫，學習進度依單字共用。

補充字：2026-12 比對 Wordly Wise 3000、Vocabulary Workshop、4000 Essential English Words 三套書的字表，把四個單字庫都沒有的 3,068 字依程度接在第二、三、四庫的最後面（不影響已有的學習進度）。這些字的中英文解釋和例句為另行撰寫，存在 `tools/extra_words.json`；`tools/split_data.py` 執行完會自動呼叫 `tools/add_extra.py` 把它們加回去。

## 資料來源與授權

- CEFR-J Wordlist Ver1.6（東京外國語大學 投野由紀夫研究室），需註明出處。
- 大學入學考試中心《高中英文參考詞彙表》（108 版），著作權屬財團法人大學入學考試中心基金會，僅供非營利使用，轉載請註明出處。
- Academic Word List（Averil Coxhead, 2000）。
- ECDICT（skywind3000，MIT License）：中文解釋、音標、詞形變化。
- WordNet 3.0（Princeton University）：英文解釋、部分例句。
- Tatoeba（CC BY 2.0 FR）：例句與例句翻譯。
- MorphoLEX-en（Sánchez-Gutiérrez 等，CC BY-NC-SA 4.0）：約 3,600 字的字首／字根／字尾拆解；中文意思見 `tools/morph_meanings.tsv`。
- ARASAAC 象形圖（約 3,400 字）：作者 Sergio Palao，來源 ARASAAC（https://arasaac.org），擁有者西班牙亞拉岡自治區政府，授權 CC BY-NC-SA 4.0。對應表在 `tools/arasaac.json`。
- 其餘具體名詞用系統 emoji（`tools/emoji.json`）；仍沒有圖的字，可由管理者用「🎨 單字圖片工具」以 ChatGPT 畫好後上傳到 Firestore。
- 約 2,000 句例句和少數解釋為另行撰寫（`tools/examples/`、`tools/overrides.tsv`）。

中英文解釋多為自動整理，可能有不夠精準的地方。若要修正，可在 `tools/overrides.tsv` 加一行 `單字<TAB>z<TAB>中文`（e＝英文解釋，x＝例句），再執行 `tools/build_data.py` 重新產生 `data/`（腳本裡的原始資料路徑需依你的電腦調整）。

本專案為非營利學習用途。
