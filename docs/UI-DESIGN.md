# Git 工作台 UI 設計方向（Git workbench）

> 2026-12-22 · 設計提案（design direction）
> 範圍：`dsh-git-tools` 的外觀與互動重整，以及追加的左側設定主頁／HTTPS realm 認證（§11）；不改動既有 local／sync Git 安全邊界。本文描述目標樣貌，不是目前畫面的快照；SourceTree 只是研究參考，不是本插件的名稱，也不代表與其有任何關聯。

## 0. 決策摘要

**採用：SourceTree 的資訊架構 + SourceGit 的工作台骨架 + Git Extensions 的密度。**

- **全高工作台**：48px 頂列 + 228px 左側工作區側欄 + 右側內容。沒有頁面層級的 `max-width`、hero、大標題或統計卡牆。
- **History 與 Working copy 是兩個一等工作區**：History 是 graph-first 清單 + 就地 inspector；Working copy 是分組清單 + diff + 底部 dock 的 commit composer。
- **Working copy 是索引的可視化**：`Changes`（未暫存）→ `Staged`（已暫存），衝突固定在頂端；每個列是就地操作，不提供 discard。
- **視覺克制**：只用 DSH host 主題 token；1px hairline、三層 surface、6–10% hover/selected 混色、單一 accent。不要圓角卡片、統計磚、陰影或彩色插圖。
- **不擴張功能**：沒有 clone、repo manager、stash、merge、rebase、hunk/line staging 或 force push；credential 管理只限左側設定主頁嘅 HTTPS realm 記錄，會話內嘅 workbench 唔負責管理秘密。

## 1. SourceTree 值得學的是骨架，不是外觀

SourceTree 把 Git 的物件模型變成可以一直待著的工作視窗，而不是「查看歷史」的頁面。它的強項：

- **常駐 repo 視窗與側欄**：一個 repo 一個視窗；左側 WORKSPACE 以 History 與 File Status 為第一層，下方常駐 branches、tags、remotes，branch 旁顯示 ahead/behind；點 branch / tag / remote 跳到 graph 上對應 commit。
- **History 是 graph-first**：多線 commit graph，可選 All Branches / Current Branch、Date Order / Ancestor Order；選 commit 就地展開 hash、parents、作者、日期、檔案與 diff，而不是另開視窗。
- **Working copy 是「可操作的索引」**：staged / unstaged 分離的清單、每檔移動、diff 與 hunk 操作都在同一畫面；commit 編輯器 docked 在下方，從 pending files 選取、輸入訊息、按 Commit 完成。
- **工具列動詞與情境動作**：Commit、Fetch、Pull、Push、Branch、Merge 在主工具列有固定位置；列上或右鍵提供 context actions（切分支、從 commit 建分支等）。位置固定，所以使用者不必每次重新找控制項。

**帶走**：常駐 repo chrome、refs、History / Working copy 雙工作區、graph 優先、staged / unstaged 分離、就地 diff、docked commit、固定工具列。
**不帶走**：完整功能清單、舊式視覺、品牌與素材。

## 2. 開源參考：骨架、密度、流程

| 參考 | 角色 | 值得借 | 不照抄 |
|---|---|---|---|
| **SourceGit**（MIT） | 最接近的開源骨架 | 全高工作區；左側 page rail + 可收合 sidebar（filter、Local / Remote / Tags、ahead/behind）；History 的 commit list + 下方 detail；Working Copy 左側 Unstaged / Staged 清單、右側 diff + 底部 commit message；in-progress bar；tooltip 提示快捷鍵。 | 49px 圖示列、功能清單（stash / rebase / worktree 等）、tooltip-only 動作。 |
| **Git Extensions**（GPL-3.0） | 密度與 revision grid | 密而可掃的 revision grid；commit / diff / file tree / GPG 分頁；快速篩選；Ctrl+click 多選；可隱藏左側 panel。 | 工具列過載、Windows Forms 外觀、過細設定項；GPL 程式碼不引入。 |
| **GitAhead / Gittyup**（MIT） | 歷史優先 | 把「看懂歷史」放第一；單分支聚焦；Staged / Unstaged 雙清單；commit 與 diff 詳情；鍵盤可達。 | 多 repo 分頁、line staging、rebase 等超出本插件能力。 |
| **git-cola**（GPL） | 狀態與鍵盤紀律 | Status 工具中的 Staged / Unstaged / Unmerged / Untracked 類目；清楚的提交編輯器；`s` 暫存、Ctrl+Enter 提交；branch tree 的 ahead/behind；DAG 是獨立檢視。 | 可拖放工具窗、Qt 主題、多視窗管理；GPL 程式碼不引入。 |
| **GitHub Desktop**（MIT） | 上手與單一主要動作 | 一次只做一件事；Changes 與 Commit 表單清楚；空狀態與錯誤友善。 | 太稀疏、沒有 graph / 多欄工作台；不適合作為資訊密集的取捨。 |

**結論**：SourceGit 是最近的開放原始碼同類，且與插件功能邊界最接近，所以拿它當工作台骨架；SourceTree 提供桌面慣例與 IA；Git Extensions 提供密度；Sublime Merge / Fork 只作精緻度（命令面板、diff 打磨）參考，不決定方向。

## 3. 選定方向：Git 工作台

| 視圖 | 回答的問題 | 主要內容 | 主要動作 |
|---|---|---|---|
| **History** | 這個 repo 發生什麼？誰改了什麼？ | graph + commit list + commit inspector + refs | 檢視、切換分支、建立分支、Fetch / Pull / Push |
| **Working copy** | 我現在有哪些改動？commit 會包含什麼？ | Changes / Staged + diff + commit composer | Stage、Unstage、Commit、Amend |
| **Signatures & credentials** | 簽章有效嗎？認證設定是什麼？ | 驗證結果、政策、helper、remote host | 唯讀 |

- **頂列（48px，常駐）**：左側 repo 身分：第一行 `Git 工作台` + repo 名稱（13px/600），第二行 workspace + 解析後的 root 路徑（11.5px、muted、hover 顯示完整路徑；線框圖省略第二行）。右側 `main`、`↑2 ↓1`、`Fetch`、`Pull`、`Push`、`Refresh`。沒有 eyebrow、大頁標或 hero。
- **左側欄（228px，常駐）**：`WORKSPACE` 下三個視圖：`History`、`Working copy`（未提交檔數 badge）、`Signatures & credentials`。下方 `REFS` 是常駐 refs 樹：filter、`+ New branch`、Local / Remote / Tags、目前分支 `HEAD`、ahead/behind、切換動作。點 ref 跳到 History；在 Working copy 也直接跳。
- **視圖**：選中視圖獨佔主區；History 的 graph 清單與 inspector、Working copy 的 diff 與 composer 各自在自己的 pane 捲動。Signatures & credentials 是唯讀單欄（最大寬度 960px），沒有 CTA。
- **單一主要動作**：只有 `Commit` 是實心 accent。`Push` 在頂列是中性，只有在確認 dialog 裡才是實心主動作；Fetch / Pull 是中性；History 沒有主要動作。只有 Push 與 dirty 切換用 modal，commit / stage / diff 都在頁面內。
- **頂列與側欄細節**：分支顯示 `main` / `detached` / `unborn`；頂列動作順序固定為 `Fetch` → `Pull` → `Push` → `Refresh`；Refs filter 即時過濾；`New branch` 在側欄內展開表單（不跳 modal）；非目前分支 hover/focus 出現 `Switch`。
- **選取**：目前視圖與選取列用 accent bar + 10% 底色；一個畫面只允許一個 accent 元素。

## 4. 版面藍圖

**斷點以工作台容器寬度為準（container queries），不是視窗寬度**：寬版 `>= 1024px`；中寬 `768–1023px` 側欄收成 56px 圖示列，refs 以 popover 展開；窄版 `< 768px` 無側欄、單欄。尺寸為 1x CSS px；線框圖以英文示意，實際文案走 locale。

### 4.1 寬版：History
```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Git workbench · repo                                  main ↑2 ↓1   [Fetch] [Pull] [Push] [↻] │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ WORKSPACE          │ History · 60 commits                                  [Filter commits…] │
│  ◷ History         │ GRAPH + SUBJECT        DATE     │ COMMIT                                │
│  ▤ Working copy 3  │ ●─● main fix: explain… 12/22    │ abc1234  [copy]  [✓ signed]           │
│  ◈ Signatures      │ │ ● feat: add sync…    12/22    │ Fix subject…                          │
│ ────────────────── │ ●─╯ main v1.0.0 …      12/22    │ author · 12/22 11:20 · 1 file         │
│ REFS      [filter] │ ● …                    12/22    │ [main] [origin/main]                  │
│  ▾ Local (2)       │                                 │ Message body…                         │
│    ● main  HEAD ↑2 │                                 │ [A] src/app.js        +12 −3          │
│    ○ feat/sync     │                                 │ ──────────────────────────────        │
│  ▾ Remote (2)      │                                 │  12  12 │ const x = 1                 │
│    origin/main     │                                 │  13     │ +const y = 2                │
│  ▾ Tags (1)        │                                 │  14     │ −const z = 3                │
│    v1.0.0          │                                 │  …                                    │
├────────────────────┴─────────────────────────────────────────────────────────────────────────┤
│ repo/ · session-scoped · 60 / 2,431 commits · 500 refs · 200 files max                       │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- 左欄（graph + subject + date）與右欄（inspector）約 45/55；中間 1px hairline，無卡片。以 1024px 為例：側欄 228px 後剩 796px，清單約 358px、inspector 約 438px；作者欄在較窄容器隱藏，改由 inspector 顯示。
- 初始選取 HEAD，選取跨 refresh 保留；不存在時退回第一個。圖列 34px，與 SVG graph 高一致；圖寬以約 140px 為上限；超過 6–8 個 lane 時水平捲動或截斷，不把線壓成不可讀。清單列：subject 主色、author/date 次要；ref chip 放在 subject 前，最多 2 個，其餘 `+N`，清單不放完整 hash；讀取詳情時 inspector 保留原高度、顯示小骨架，不讓整頁跳動。

### 4.2 寬版：Working copy
```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Git workbench · repo                                  main ↑2 ↓1   [Fetch] [Pull] [Push] [↻] │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ WORKSPACE          │ Working copy · 3 changes                                                │
│  ◷ History         │ CHANGES (2)    [Stage all]    │ src/app.js  [unstaged]  +12 −3          │
│  ▤ Working copy 3  │ [M] src/app.js      +12 −3    │ ──────────────────────────────          │
│  ◈ Signatures      │ [U] src/new.js      +9        │  12  12 │ const x = 1                   │
│ ────────────────── │                               │  13     │ +const y = 2                  │
│ REFS      [filter] │ STAGED (1)   [Unstage all]    │  14     │ −const z = 3                  │
│  ▾ Local (2)       │ [A] src/README.md   +4 −0     │  …                                      │
│    ● main  HEAD ↑2 │                               │                                         │
│    ○ feat/sync     │                               │ ┌────────────────────────────┐          │
│  ▾ Remote (2)      │                               │ │ Commit                     │          │
│    origin/main     │                               │ │ Summary *                  │          │
│  ▾ Tags (1)        │                               │ │ [Add sync confirmation…]   │          │
│    v1.0.0          │                               │ │ Description                │          │
│                    │                               │ │ [optional…]                │          │
│                    │                               │ │ [ ] Amend HEAD   [Commit]  │          │
│                    │                               │ └────────────────────────────┘          │
├────────────────────┴─────────────────────────────────────────────────────────────────────────┤
│ repo/ · 3 changes · 2 staged · 60 commits loaded · 500 refs · 200 files max                  │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- 清單寬 300px；依 `Changes` → `Staged` 分組；衝突時最上方固定 `Conflicts` 群組。群組標題列有 `Stage all` / `Unstage all`；列高 30px。
- 列：`[A/M/D/R/U]` 狀態字母 + 路徑（目錄淡、檔名亮、保留檔名）+ 右側 stage/unstage 按鈕；列上按 Space 或點按鈕切換，切換後選取留在原檔、焦點不漂移。
- 右側 diff inspector：檔名、stage 標籤、`+add −del`；下方是舊/新行號雙 gutter + monospace diff。同一檔案在兩組時，以 `Staged` / `Unstaged` tabs 切換，預設對應所選列。底部 dock composer 有 `Summary`、`Description`、`Amend HEAD`、`Commit`；`Commit` 唯一實心 accent；diff 捲動，composer 不捲。不要 4 個 count 統計卡；`3 changes / 2 staged` 用文字放在群組標題與狀態列。

### 4.3 窄版（< 768px）
```text
┌────────────────────────────────────────────┐
│ Git workbench · repo                  [↻]  │
│ main ↑2 ↓1  [Fetch] [Pull] [Push]          │
├────────────────────────────────────────────┤
│ History │ Working copy 3 │ Signatures      │
├────────────────────────────────────────────┤
│ ← Working copy               src/app.js    │
│ [Staged] [Unstaged]             +12 −3     │
│ ─────────────────────────────────────      │
│  12  12 │ const x = 1                      │
│  13     │ +const y = 2                     │
│  14     │ −const z = 3                     │
│  …                                         │
├────────────────────────────────────────────┤
│ Commit (1 staged)             [Commit]     │
└────────────────────────────────────────────┘
```

- 頂列變兩行（repo、分支 + 動作），側欄改成上方三個 tab（窄版可把 `Signatures & credentials` 縮成 `Signatures`）。`History` 先顯示全寬清單；點 commit 後全頁 inspector 取代，左上 `← History` 返回並保留捲動位置。`Working copy` 同理：清單 → 點檔進入全頁 diff；底部 `Commit (n staged)` 打開 composer sheet，`←` 返回。
- 不把三欄硬塞，不水平捲動、不縮小字體；列高 30–34px。中寬 768–1023px：側欄 56px 圖示列、refs popover；History 仍左右分但隱藏作者欄；Working copy 清單 260px；頂列第二行不足時隱藏，tooltip 補上。

## 5. 視覺、密度與字體

**主題與表面**：以 DSH 0.3.0-rc.4 的 `Theme` 介面列出的 14 個 token 為準；不新增硬編色，不依賴清單外假設存在的 token。

| 用途 | 使用 |
|---|---|
| 畫布、頂列 | `--dsw-alias-bg-base` |
| 工作區側欄 | `--dsw-specific-sidebar-fill` |
| Inspector、composer、浮起面 | `--dsw-alias-bg-layer-1` |
| Modal、popover | `--dsw-alias-bg-overlay` |
| Hairline、強邊界 | `--dsw-alias-border-l1` / `--dsw-alias-border-l2` |
| 唯一 accent | `--dsw-alias-brand-primary` |
| 主／次文字 | `--dsw-alias-label-primary` / `--dsw-alias-label-secondary` |
| 狀態 | `--dsw-alias-state-success-primary`、`--dsw-alias-state-warn-primary`、`--dsw-alias-state-error-primary`、`--dsw-alias-state-idle-primary` |
| Hover、selected | `color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent)` / `10%` |

- **Graph 色盤**：最多約 6–8 個 lane；由 accent、warn、success、error 與 label-secondary 混出低彩度色；lane 顏色只代表拓撲，不代表狀態；深淺色都驗證相鄰 lane 可辨。
- **不使用**：硬編 hex、清單外自行猜測的 token、漸層、發光或裝飾性陰影；modal 的 scrim 用 host 既有 overlay 或背景 token 混色。Hunk header 用 `--dsw-alias-bg-layer-2`；新增／刪除文字以 success／error 與 label-primary 混色（約 58–68%），不要直接用 state 色當文字。選取以左側 2px accent bar + 10% 底色標示，不只靠顏色。

### 字體與密度

| 角色 | 大小 | 行高 | 字重 | 備註 |
|---|---|---|---|---|
| 內文、清單 | 13px | 1.45 | 400 | 以 host 字體為準 |
| Repo / topbar / 視圖標題 | 13–14px | 1.3–1.4 | 600 | 不放大成 hero；可截斷 |
| Section label / Meta | 11.5px | 1.4 | 500–600 | 小型大寫；中文 0.04em；最小 11.5px，不用 10px |
| Commit subject | 13px | 1.35 | 500 | 單行 ellipsis |
| Hash、ref、diff、行號 | 12px | 1.55 | 400 | monospace；tabular-nums |

- 4px 為基準；4/8/12/16/24/32。主要邊距：pane 12–16px，資訊列 8–12px，群組 12–16px。高度：頂列 48；側欄 nav 列 32、ref 列 28；History 列 34；file 列 30；diff header 36；input 32；button 28；status bar 24；modal 寬 420。
- 圓角：pane / 列 / 群組 `0`；badge / chip / button / input `4–6px`；modal `8px`。不要 10–16px 的圓角卡片。陰影只允許 modal / popover，其餘用 1px hairline 與 surface 分層。長字串：`min-width: 0` 套在每個 flex/grid item；路徑保留檔名、目錄以 `…` 縮短；tooltip 顯示完整 path。
- 圖示：16px 線框、1.75 stroke、原始 SVG；icon-only 有 `aria-label` 與 tooltip。動畫：顏色／背景最多 120ms；`prefers-reduced-motion` 時停用 spinner 以外的動效；不要用動畫表達狀態。可點擊區桌面 28px 最小，`pointer: coarse` 36px；不要把 focus 樣式拿掉。

## 6. 互動、狀態與回饋

### 6.1 元件狀態

| 元件 | 狀態與行為 |
|---|---|
| Primary button | 實心 accent，只有 `Commit`。無摘要／無 staged 時 disabled 並顯示原因文字；忙碌時 spinner + 動詞；不要隱藏。 |
| Secondary / icon button | 透明底、1px 邊框；hover 6% surface、focus ring；`Fetch` / `Pull` / `Push` 忙碌時改為 `Fetching…` 等；icon-only 有 `aria-label` 與 tooltip。 |
| Input / Textarea / Checkbox | 32px 高、1px 邊框；hover 邊框、focus accent；錯誤時紅框 + 文字說明（不單靠紅框）；Textarea 自動成長；checkbox 16px、accent、標籤可點；`Amend` 旁有說明文字。 |
| Row | 透明；hover 6%；selected 10% + 2px accent bar；鍵盤 focus 環；row 本身不是一個包含 action button 的 button。 |
| Badge | 12px 中性；A/M/D/R/U 用字母 + 顏色，不只靠色；衝突用 warn。 |
| Dialog | 420px、overlay；焦點鎖定、Esc 關閉、焦點回到觸發按鈕；寬度不足時滿版；spinner 一定搭配文字。 |

### 6.2 空狀態

- **無 Session／不是 Git 儲存庫**：置中；前者說明要選 Session，後者顯示解析路徑與 `Retry`，不提供選資料夾、clone 或「開啟其他專案」。
- **空 repo／乾淨／無 staged／無選取**：unborn 的 History 顯示 `No commits yet`，CTA `Go to Working copy`；Working copy 乾淨時顯示 `Working tree is clean.`；無 staged 時保留 composer 但停用 `Commit` 並顯示 `Stage files to commit.`；無選取時右側單行提示。
- **無 upstream／remote／Truncated**：Pull / Push / Fetch 停用並說明原因；截斷以 `Showing 60 of 2,431 commits` 等頁尾文字與 diff 上方 banner 顯示；不要用「假的成功」。

### 6.3 錯誤、忙碌與衝突

- **初次載入／忙碌**：狀態文字 + 3–4 列骨架 / 保留原結構；不要全頁 spinner。忙碌時只停用相關動作；保留版面與捲動；按鈕上 spinner + 動詞；`aria-busy`；不要全頁 overlay 或延遲才顯示回饋。
- **動作錯誤**：在觸發的區域內顯示（錯誤碼、白話說明、raw 詳細資訊 `<details>`、Retry）；不丟失輸入、不丟失選取、不清空 commit 草稿。
- **確認 dialog**：Push 列出 branch、upstream、ahead 的 commit 數；`Push` 是主動作；不改 refspec、不提供 force。Dirty 切換列出 branch、未提交改動數與可能覆寫的警告；送出前由 Host 重新檢查。失敗時 dialog 內顯示錯誤與 Retry。
- **衝突**：`Conflicts` 置頂並鎖定；每列有 `Mark resolved`，旁邊一行小字 `Resolve the file in your editor, then mark it resolved.`；`Stage all` / `Unstage all` / `Commit` 全部停用，並顯示原因，不把警告只藏進 tooltip。衝突解除後自動恢復。
- **其他中斷與失敗保留**：merge/rebase/cherry-pick/revert 進行中時，依現有安全規則停用 `Unstage all` 等；不提供本插件沒有實作的 continue/abort。Stage 失敗時選取保留；commit 失敗時摘要與說明保留；stale 狀態不默默把使用者踢回第一頁。

**狀態文字**：成功用 `role="status"`，錯誤用 `role="alert"`；不要自動把鍵盤焦點移到 banner（使用者的焦點要留在清單）；必要時在錯誤區提供 `aria-describedby`。成功訊息可自動消失（例：`Committed abc1234`），錯誤要保留；空狀態與錯誤都要有下一步（Retry、看 Working copy、檢查衝突、設定 upstream）。

## 7. 鍵盤、焦點與無障礙

| 按鍵 | 行為 |
|---|---|
| `↑` / `↓`、`Home` / `End`、`PageUp` / `PageDown` | 在目前清單移動；焦點不跳離清單 |
| `Space` | 在 Working copy 對選取檔案 Stage / Unstage；焦點在列內按鈕時則觸發該按鈕 |
| `Enter` | 在窄版開啟選取的詳情；在寬版把焦點移到 inspector 的標題 |
| `Ctrl/Cmd + Enter` | 在 composer 的摘要、說明或按鈕上送出 commit |
| `Alt + 1 / 2 / 3` | 切換 History / Working copy / Signatures & credentials；輸入框聚焦時不攔截 |
| `Esc` | 關閉 modal / popover；不改變視圖 |
| `Tab` | 正常順序；modal 內鎖定，結束後回到觸發按鈕 |

- **不使用 `Ctrl+1/2/3`**：Web 環境會與瀏覽器切換分頁衝突；`Alt+1/2/3` 也不攔截輸入框內按鍵。**鍵盤主流程**：Tab 到 list → 選檔 → Space → 到 composer → 輸入 → Ctrl/Cmd+Enter → 成功訊息（role=status）；Push 與 dirty 切換的 modal 都能 Tab 關閉、Esc 取消、完成後回焦。
- **Focus、選取與語意**：只有 modal 可把焦點拉走；關閉時回觸發鈕；提交成功後焦點放到 Working copy 標題或下一個可操作列，不留在已 disabled 的按鈕；列表以方向鍵選取時不重設焦點；新 snapshot、背景更新、成功訊息、選擇變更都不能移動焦點。主視圖用 `role="tablist"` / `tab` 或 `aria-current`；清單列用 `aria-selected`，群組用 `aria-expanded`；dialog 有 `aria-modal`、`aria-labelledby`、`aria-describedby`；icon-only 有 `aria-label`；行號 `aria-hidden`；diff 是帶 `aria-label` 的可捲動區。highlight 不可只靠顏色；focus ring 2px；文字背景 >= 4.5:1；`prefers-reduced-motion` 跟隨。

## 8. 不照搬與 DSH 邊界

### 8.1 不照搬

- **不抄 repo manager**：沒有 clone、開啟資料夾、最近使用、多 repo tab、repo picker；這個工作台只綁定目前 Session 的 repo root。
- **不複製別人的程式碼、圖示、截圖、品牌或文字**：SourceTree 與 Fork 是專有軟體；Git Extensions、git-cola 是 GPL；SourceGit、GitAhead / Gittyup、GitHub Desktop 是 MIT。只借鏡互動模式，不引入任何二進位或素材，也不要用 SourceTree 當插件名稱。
- **不加入破壞性動作**：沒有 discard、reset --hard、force push、刪除分支、任意 refspec、rebase / merge / cherry-pick / stash。也不做「commit then push」按鈕；push 永遠先確認。
- **不做 line/hunk staging、管理或 dashboard**：插件只支援整檔 stage/unstage；不要為了看起來像 SourceTree 而放假的按鈕（stash、worktree、terminal、檔案樹等）。會話內嘅 Signatures & credentials 仍然只讀；credential 編輯只限左側設定主頁（HTTPS realm 記錄），冇簽章設定表單或 SSH 金鑰管理。不要統計卡、百分比、圖表、歡迎頁、「最近活動」卡片。

### 8.2 DSH 插件限制

- 純 React 客戶端；不新增 runtime 依賴、不新的 build step、不載入其他 DSH 客戶端模組、不使用 iframe、不替換 host 根節點。動態樣式留在元件內；class 以 `gst-` 為前綴；顏色從 host token 來；所有可見文案走 `ctx.locale`（en / zh-Hans / zh-Hant）。
- 全高列：`height: 100%; min-height: 0; overflow: hidden`；scroll 只放在指定 pane。不要再包一個 `.gst-scroll` 或 max-width 內容容器；內層用 grid/flex 配 `min-width: 0` / `min-height: 0`。不用 `100vh`、`position: fixed` 或假設 viewport 高度：工作台放在 slot 內，與 host 的 `--dsh-frame-top-clearance` / `--dsh-composer-height` 相容，在對話視圖保留底部空間，避免 host composer 遮住 composer；遮罩定位在自己的容器內。
- 以容器寬度做 breakpoint（`@container` / `ResizeObserver`），不要只看 viewport 寬度。安全邊界不變：Host 的 session 範圍、路徑驗證、push 確認、`GIT_TERMINAL_PROMPT=0`、逾時與輸出上限照舊；UI 只反映結果。
- 效能：60 個 commit、500 個 refs、200 個檔案、最大 200k 字元 diff；選取與 hover 不應整頁重繪；保持 DOM 結構穩定，避免 list 在每次鍵盤移動時重建。

## 9. 驗收清單

- [ ] 1024×640、1280×800、768×800 與 480×800 下無橫向捲動、控制項不重疊、各 pane 自己捲動；第一眼看到 repo 身分、branch、ahead/behind、未提交改動；第一屏沒有統計卡、hero、卡片牆或圓角面板。
- [ ] History 能用滑鼠或鍵盤選 commit、看檔案與雙行號 diff；選取不因 refresh 消失；refs 可跳轉與篩選。
- [ ] Working copy 的 Changes → Staged 順序、衝突置頂、bulk 路徑、Mark resolved、dirty/衝突 disabled 與說明都正確；stage 後檔案保持選取且焦點不丟。
- [ ] 只有 `Commit` 是 filled accent；`Push` 只在 confirm dialog 內實心；刪除性操作與 force push 不存在。
- [ ] 所有標籤／按鈕／空狀態／錯誤都有 en / zh-Hans / zh-Hant 文案；淺色與深色主題以 token 驗證、沒有硬編色；focus ring 可見；只有顏色的狀態（A/M/D/R、簽章、diff）有文字／符號替代。
- [ ] 全流程 keyboard-only 可用：選檔、stage、commit、開 modal、Esc、回焦；`aria-live` 有成功與錯誤訊息；空狀態、錯誤、忙碌、衝突、截斷、無 upstream／remote、非 Git repo、無 Session、unborn 都有畫面與下一步。

## 10. 本次實作備註（與目標樣貌的差異）

上述是設計方向，不是現況截圖。這次已在 `lib/client.js` 落地第一輪重整，範圍如下：

- **已落地**：全高 48px 頂列 + 228px 側欄 + 主畫布；側欄三視圖與常駐 refs 樹（含 filter、inline new-branch、Switch）；History 的 34px 圖列 + SVG 多線 graph（merge 空心節點）+ inspector + commit 搜尋；Working copy 的 Unstaged／Staged 分組、衝突置頂與 banner、整檔 Stage／Unstage／Mark resolved、雙行號 diff；commit dock 分三層（標題／已暫存數量 → 等高的 Summary／Description 欄 + 必填／選填標籤 → Amend／狀態提示／Commit 操作列），working tree 乾淨時整個 working copy 換成單一 clean stage（置中圖示、標題、說明與 Amend 入口），避免重複訊息與 disabled 欄位；Auth 唯讀頁；**左側插件入口為獨立 main-panel 設定主頁**（設定 masthead／Back to chat、hero、Realm credentials／Security & scope 兩個分頁、憑證卡片＋表單、security flow／scope cards；自帶 CSS），同會話內 workbench 刻意分開；**設定入口預設收在側欄「更多」，可在設定頁即時切換至側欄並由 Host 持久化**（唔靠 DSH pin 狀態）；`Alt+1/2/3`、commit 箭頭鍵、`Ctrl/Cmd+Enter`；淺深色皆用 host token 混出的 surface／lane 色；版面以 **container queries** 跟隨 host sidebar／rightbar 後的工作台寬度（page 900／700／480；main 900／700／520）而唔係 viewport；History、Changes 切換時以 `hidden` 保留草稿與搜尋。
- **有意差異**：視圖標籤保留既有的 `History / Changes / Signatures & credentials`（未改成 `Working copy`）；commit composer 目前橫跨 Changes 全寬置底（不是只在右欄）；衝突保留在 Unstaged 群組最上方並加 banner（未拆成獨立 Conflicts 群組）；refs 的 Switch 按鈕常駐而不是只在 hover；ahead/behind 顯示在 Pull／Push 控制項的 badge 與 `aria-label`（不另放獨立 chip）；頂列用 `--dsw-alias-bg-layer-1`。這些是為了在 DSH 面板內保持鍵盤可達與清楚的 primary action 而做的取捨。
- **狀態保留**：三個視圖會保持 mounted（非目前視圖以 `hidden` 收埋），所以 commit 草稿、搜尋字串與捲動位置在切換視圖時不會被清空；branch switch／commit／pull 造成 HEAD 改變時才會清 picked commit。
- **注意力層級**：有未提交改動時，Changes 側欄項目顯示琥珀色 count badge，唔喺 Changes 視圖時加 `is-pulsing` 圓點；History／Signatures & credentials 主區加 `Uncommitted changes · N` status bar 同「Review changes」掣；衝突升級成紅色（側欄 `has-conflict`、紅色 bar/pills）。Changes 內 view bar 用 conflict／unstaged／staged 三色 pill，file group count badge 同步用對應色；所有 pulse 喺 `prefers-reduced-motion` 停用。呢啲 cue 只用人手可見嘅計數／文字／層級，唔影響 Git 行為。
- **AI commit 草稿**：吸收用戶 `git-commit` skill 嘅 Conventional Commits 規則（type／scope／imperative／≤72 字／body／breaking），但唔吸納自主 staging／commit。commit dock 加「AI 建議」副掣：Host 新 RPC `suggestCommitMessage` 只讀 `git diff --cached`（name-status + stat + patch；2 MiB buffer；48k patch cap、6k stat cap、4k file-list cap；-U3），用目前 Session 選用模型（fallback DSH default model）`ctx.llm.stream`；prompt 將 changed files／stat／diff 標記為 untrusted data、唔提供 tools，明令即使 partial／binary／rename／sparse 都要盡力出 JSON，禁止回「資料不足」或要求更多 context；回傳 JSON `{summary,description}` 或 Conventional header 先接受，若第一次無法 parse（例如模型回中文解釋）會自動 retry 一次（加強 JSON-only best-effort 提醒、新 timeout）。UI 只填草稿，已有草稿先 ConfirmDialog，生成後 focus Summary；冇 staged／有衝突／忙碌時 disabled。無模型、timeout、provider error、bad output、過大 diff 都有 localised error code；模型永遠唔會觸發 stage／commit。
- **尚未做／後續**：56px 圖示 rail 與 refs popover（窄版目前把側欄收成頂部 nav，refs 樹保留可捲動）；獨立底部 status bar；skeleton loading；Space 直接 stage 選取檔、Enter 跳到 inspector；dialog 內的 Retry；超多 lane 的 graph 水平捲動策略；完整 WCAG 對比量測（需要可登入畫面與視覺驗證）。
- **安全邊界**：沒有 clone／repo manager／stash／merge／rebase／discard／force push／hunk staging；所有可見文案走 locale。新憑證存為 `dsh-git-tools/cred-<random>`（舊 `realm-<hash>` 仍可讀）嘅 DSH `grant` 記錄；RPC 只回傳 id／label／realm／username／hasSecret 同 default／override ids，秘密只喺 Host 對匹配 HTTPS remote 執行 fetch／pull／push 前按 project override → default → 唯一匹配解析，經 child process env 傳畀一個按 host／protocol 核對嘅臨時 Git credential helper，唔會寫入 Git config／remote URL／repo。SSH remote 同冇記錄嘅 realm 沿用 Git 原本嘅 helper／SSH agent。Default／project override 存喺 `~/.dsh/cache/dsh-git-tools/auth-settings.json`（hashed repo key + realm；冇秘密）。

## 11. 左側入口：獨立設定主頁（不同任務、不同 UI）

左側插件列表嘅 **Git workbench settings** 係一個 root-scoped main panel，同對話內嘅 Git 工作台係兩個唔同任務：對話框負責 History／Changes／commit／sync（儲存庫操作），左側入口負責全域 HTTPS realm 認證／設定，唔需要 Session、唔讀寫任何 repository。兩邊刻意用完全唔同嘅 UI 結構，唔共用 workbench appbar／側欄／refs／diff 樣式。

- **獨立設定 shell**：`.gst-page.gst-settingsPage` 自帶 `<style>`（即使 conversation workbench 未 mount 過都完整有樣式），accent 用 `--dsw-alias-brand-primary` 混色，同 workbench 嘅綠色 accent 區分；`.gst-settingsMasthead`（sliders mark + `GIT WORKBENCH` kicker + `Settings` 標題 + **Back to chat**）＋ `.gst-settingsBody` 獨立捲動；冇 branch／Fetch／Pull／Push／refs／repo path。
- **Hero**：`CREDENTIALS & ACCESS` eyebrow、30px `Remote access` 標題、lede，右邊 meta chips（`Stored on this machine`、`{count} stored`）。
- **Tabs**：segmented pill tablist（`Realm credentials`／`Security & scope`），`role=tab`／`tabpanel`，支援左右方向鍵、Home／End 切換；只有 credentials tab 會 render 表單／清單，security tab 係唯讀說明。
- **Realm credentials**：左 card `Saved credentials`：每列 credential 小卡（globe tile、可選 label name、realm mono、username、`Default` badge、綠色 `Stored` pill、Edit／Remove）；上方 `Default credential` 下拉選單（No default／各具名憑證），loading／empty／error 狀態各有專屬版面。右 card sticky `Add a credential`／`Edit {name}`：Name (optional)、**Quick pick** 常用主機選單（GitHub／GitLab／Bitbucket／Gitee／Codeberg／Azure DevOps ＋ `Custom host…`；只喺新增時出現）、Realm host（free-form，新增模式下預設可自由改，選 preset 會填入；選 custom 會清空並 focus 該輸入）、Username、Token or password（38px 高）、show/hide secret、留空保留提示、單一 filled primary「Save credential」。`realmPresetOf` 純函式將 realm 分成 preset host／`custom`／空；`customRealmChosen` 令選「自訂主機…」後輸入空值時選單仍保持 `custom`。Remove 用 ConfirmDialog（顯示 credential label／username／realm）；成功 notice 用 banner。
- **具名多憑證與預設**：一個 realm 可以有多個 credential（新 id `cred-<random 20hex>`，payload `version: 2 {label, realm, username, secret}`；舊 `realm-<hash>` v1 照讀，可原地更新成 v2 但保留 legacy id）。第一個儲存嘅 credential 若未有 default 會自動成為 default；`Default` badge 跟 select 一致；刪除 default 會清空，刪除任何 credential 都會清走 default／project 引用。Empty label 喺 UI 以 username 代替。
- **項目憑證（對話框內）**：`AuthPanel` 加入 stateful `ProjectCredentialsCard`（只有 active Session 先 mount）：`credentialList` + `projectAuthGet` 並行讀取；每個 repo HTTPS remote realm 一 row（`gst-projectAuthRow`），顯示 realm mono、remote 名同 directions（`origin (fetch / push)`）、對應 realm 嘅 credential selector。Options：`Automatic`（default 匹配該 realm → 顯示 default label；否則唯一匹配 credential；多過一個就講明要揀）、`Git helpers only`（存 `none`）、同 realm 嘅所有 credential（default 加 `(default)` 後綴）。冇 credential 時 row 顯示 `No saved credential matches this host`；冇 HTTPS remote 時顯示 empty hint。`Manage credentials` 掣呼叫 module-level `openSettingsPanel()` 開設定主頁。切換經 `projectAuthSet`，成功 `FeedbackBanner` 顯示 `projectAuth.saved`，失敗用 `actionFailureNotice`（舊 Host `Unknown operation` → `ui-settings-outdated`）。
- **Security & scope**：`How it is used` header + request path 4-step flow（DSH credential store → realm host match → scoped Git helper → other hosts blocked）＋ 2×2 feature cards（host-scoped、唔寫入 Git config、UI 只寫、settings 唔係 repo actions）＋ scope note 講明 History／Changes／commit／sync 仍然喺對話內 workbench。
- **Back to chat**：`onBackToChat` 由 main slot registration inject，經 `ctx.layout.selectPanel(null)` 返對話；唔需要 Session 都可以用；如果表單有未儲存草稿，會先用 ConfirmDialog 確認（避免靜靜丟失輸入）。
- **側欄入口位置（More ↔ 側欄）**：預設唔註冊 `sidebar.panellist`，而係註冊一列 `sidebar.panellist.actions`（id `git-workbench-settings:entry`、order -10）→ 側欄自動出現「更多」按鈕。嗰列係 `button[role="menuitem"]`，自帶 `.gst-moreRow` CSS（只用 `--dsw-alias-*` tokens），所以 settings 面板未 mount 都有正確樣式；click 先 `onDismiss()`，再經 `layout.selectPanel('git-workbench-settings')` 開面板（唔用 `props.onOpen(id)`，因為 More 只認 `sidebar.panellist` 清單）。揀「放在側欄」時先 dispose 舊 actions registration，再註冊 `sidebar.panellist`（同 id、order 26、label `nav.settingsLabel`、icon `SettingsGlyph`）；`main` 面板（key `git-workbench-settings`）永遠只註冊一次。切換即時生效，唔使 reload DSH。
- **入口位置設定卡**：credentials tab 底部 `gst-placementCard`，`role="radiogroup"` 內兩個 `role="radio"`（Inside More／In the sidebar）＋說明；支援方向鍵，saving 時 disabled + `aria-busy`。`changeSidebarPlacement` 經 `uiSettingsUpdate` RPC 儲存，成功後 `sidebarPlacementController.set(saved)` 即時切換 slot、publish 通知面板，FeedbackBanner 顯示 `placement.saved`；失敗則顯示 `error.ui-settings-failed` 並保留原位。
- **偏好持久化**：Host `lib/ui-settings.js` 以 `~/.dsh/cache/dsh-git-tools/ui-settings.json` 儲存 `{ "sidebarPlacement": "more" | "sidebar" }`（預設 `more`）；`createUiSettings` 提供 load／snapshot／update，寫入失敗會 throw 並保留舊值。RPC `uiSettingsGet`／`uiSettingsUpdate` 走現有已認證、同源檢查嘅 `/api/dsh-git-tools/rpc`（唔需要 Session）。啟動時 client 先註冊「更多」入口，再 `uiSettingsGet`；讀到 `sidebar` 就 dispose 舊 registration 並切去側欄；讀唔到就安全留喺 More。完全唔使用 DSH 內建、只存記憶體嘅 pin 狀態。Auth 偏好另存 `lib/auth-settings.js` → `~/.dsh/cache/dsh-git-tools/auth-settings.json`：`{ defaultCredentialId: null|id, projects: { <sha256(root).slice(0,24)>: { <realm>: id|"none" } } }`；`createAuthSettings` 提供 load／snapshot／setDefault／setProjectOverride／forgetCredential，`normalizeAuthSettings` 逐 field 驗證。兩個 manager 嘅 `load()` 都喺 cache 完成後回傳最新 snapshot（唔可以回傳第一次 load 嘅 stale snapshot）。
- **Responsive**：以 `@container gst-page`；≤900px 收 padding、≤840px columns 變單欄（form 取消 sticky）、≤700px masthead／hero／tabs 全寬、security grid 單欄、≤480px flow 單欄、row meta 換行；`.gst-settingsBody` 一直保持 `flex: 1 1 auto; min-height: 0; overflow-y: auto`，窄版唔會被 `overflow: hidden` 截斷。
- **Why distinct**：之前版本曾把左側入口改成同一個 workbench，混淆咗「睇 repo」同「管 credentials」兩個任務，亦令左側入口唔再係設定。呢個版本恢復獨立設定頁，但修正咗「冇 style、好簡陋」同「冇路返對話」兩個問題：settings 自己 render CSS；頁首提供 Back to chat；窄版 standalone 頁亦維持可捲動。

### 憑證流動（安全模型）

1. Client `credentialList`／`credentialSave`／`credentialDelete`／`credentialSetDefault` 同 `projectAuthGet`／`projectAuthSet`：前四個係全域（唔需要 Session），後兩個由 Host 用 `sessionId` resolve repository root；全部只回 structured code（`invalid-realm`、`invalid-label`、`invalid-secret`、`credential-not-found`、`realm-mismatch`、`auth-settings-failed` 等）。
2. Host 只接受 hostname／origin（可帶非預設 port），拒收含路徑、userinfo 或控制字元嘅 realm；新 credential id 係 `cred-` + random 20 hex；edit 必須帶 id 並只可以改 name／username／secret（realm 唯讀）；secret 留空保留舊值；label ≤80 字、可空。
3. Network op 每個 realm 用 `resolveCredentialForRealm(service, realm, {override, defaultCredentialId})`：override `'none'` 即停；override id 要 realm 匹配；再試 default（要 realm 匹配）；最後只有一個 matching credential 先用；否則 undefined（唔會亂揀）。`buildCredentialHelperEnv` 將 secret 放入 Git child env（唔放 command args），helper 只對 protocol=https 而且 host 等於 realm 嘅 request 回覆；其他 host（包括 redirect）或者純 HTTP 乜都唔回。
4. Fetch 按每個 remote 嘅 fetch URL 匹配；Pull 用 fetch URL；Push 用 push URL（`git remote get-url --push`）。SSH／local remote 完全唔會注入。
5. Repository hooks 會 inherit 該 child env；因此只應對可信 repo 使用（README Safety 已註明）。

## 參考資料

- **SourceTree**：[官方頁面](https://www.atlassian.com/software/sourcetree)、[Viewing Log/History](https://support.atlassian.com/sourcetree/kb/viewing-log-history-of-a-repository/)、[Viewing File Status](https://support.atlassian.com/sourcetree/kb/viewing-file-status-of-a-repository/)、[Commit, Push, and Pull](https://support.atlassian.com/sourcetree/kb/commit-push-and-pull-a-repository-on-sourcetree/)
- **SourceGit**：[README](https://github.com/sourcegit-org/sourcegit)、[Repository.axaml](https://github.com/sourcegit-org/sourcegit/blob/develop/src/Views/Repository.axaml)、[WorkingCopy.axaml](https://github.com/sourcegit-org/sourcegit/blob/develop/src/Views/WorkingCopy.axaml)、[Histories.axaml](https://github.com/sourcegit-org/sourcegit/blob/develop/src/Views/Histories.axaml)、[LICENSE](https://github.com/sourcegit-org/sourcegit/blob/develop/LICENSE)
- **Git Extensions**：[Browse Repository](https://git-extensions-documentation.readthedocs.io/en/release-6.0/browse_repository.html)、[LICENSE](https://github.com/gitextensions/gitextensions/blob/master/LICENSE.md)
- **GitAhead / Gittyup**：[GitAhead README](https://github.com/gitahead/gitahead)、[Gittyup features](https://murmele.github.io/Gittyup/)、[Gittyup README](https://github.com/Murmele/Gittyup)
- **git-cola**：[README](https://github.com/git-cola/git-cola)、[git-cola 文件](https://git-cola.readthedocs.io/en/latest/git-cola.html)、[git-dag 文件](https://git-cola.readthedocs.io/en/latest/git-dag.html)
- **GitHub Desktop**：[README](https://github.com/desktop/desktop)；**Sublime Merge**：[Getting Started](https://www.sublimemerge.com/docs/getting_started)；**Fork**：[官方網站](https://fork.dev/)
- **DSH 主題 token**：DSH 0.3.0-rc.4 的 `Theme` 介面（`--dsw-alias-*` 等 14 個 token 的執行時清單）。
