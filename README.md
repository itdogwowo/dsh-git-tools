# dsh-git-tools — Git workbench

**Git workbench** is a session-scoped Git tool for DeepSeek Harness, laid out
like a desktop Git client. It works on the Git repository that contains the
current Session's working directory, so you can review history, stage and commit
changes, manage branches, and sync with remotes without leaving the conversation.

It is reachable in two places:

- the **Git workbench** tab beside **Chat / Trajectory** in the conversation view,
  which reads and writes the current Session's repository;
- **Git workbench settings** — a separate, full-page settings screen for named
  HTTPS credentials (their shared default, and where the launcher lives). It does
  not read or change any repository and works without a Session. By default its
  launcher is a row inside the left sidebar's **More** menu; **Settings → Entry
  position** can move it to its own row in the sidebar list instead.

The two surfaces do different jobs and deliberately look different: the
conversation workbench is a dense repository client, while the settings entry
is a settings screen with its own masthead, **Back to chat** action, tabs, and
credential cards. The settings page renders its own copy of the plugin
stylesheet, so it is fully styled even when the conversation's Git workbench tab
has never been opened.

There is only ever one settings launcher: the entry starts inside **More**, and
moving it to the sidebar disposes the More registration before registering the
sidebar row (and vice versa). The chosen placement is persisted by the Host at
`~/.dsh/cache/dsh-git-tools/ui-settings.json` rather than relying on DSH's
memory-only pin state, so it survives plugin reloads. Switching applies
immediately, without reloading DSH.

The workbench header shows the workspace name and the resolved repository root,
so the repository being changed is always identified. Inside a conversation,
the workbench reads and writes only that Session's repository; there is no
folder picker, clone, or "open another project" action.

## Interface

The interface follows a desktop Git-client workbench rather than a scrolling
dashboard: a compact top bar, a persistent workspace sidebar, and independently
scrolling panes.

- **Top bar** — workspace/repository identity, current branch, three
  icon-labelled, individually outlined, equal-sized **Fetch / Pull / Push**
  buttons, and Refresh.
  The sidebar holds the **History**, **Changes**, and
  **Signatures & credentials** views plus a persistent refs tree that can be
  filtered; **New branch** opens inline and non-current local branches offer
  **Switch**.
- **History** — a dense commit table with its own multi-lane SVG graph (hollow
  merge nodes), branch/tag chips, author/time/short hash columns, and an
  in-place inspector. The inspector shows refs, the full message, signature
  state, changed files, and a dual-line-number diff. Commit search filters the
  loaded history; arrow keys move through rows, and refs in the sidebar jump
  to their commit.
- **Changes** — a working-copy split pane: **Unstaged** and **Staged** file
  groups with inline Stage/Unstage (and **Mark resolved** for conflicts) on the
  left, the selected file's line-numbered diff on the right, and a docked
  commit composer along the bottom. Conflicts are pinned to the top of the
  unstaged group. The composer orders **Summary** (required) and **Description**
  (optional) as equally tall fields, with Amend and Commit on one action row;
  a clean working tree replaces the split and composer with one centred clean
  stage that keeps an **Amend the last commit** entry. **Commit** is the single
  filled primary action.
- **AI commit draft (optional)** — **Suggest with AI** in the commit dock sends
  the staged stat/diff to the active Session's model (or DSH's default model)
  and fills **Summary** / **Description** with a Conventional Commit draft. It
  never stages or commits: review/edit the draft, then press **Commit**.
- **Signatures & credentials** — helper names, remote hosts, signing policy,
  recent signature checks, and an interactive **Project credentials** card with
  one credential selector per HTTPS remote realm of the current repository.
  A **Manage credentials** button opens the settings screen.
- **Left sidebar → Git workbench settings** — a dedicated main-panel settings
  screen, separate from the conversation workbench. It stores HTTPS realm
  credentials (realm host, username, token/password) in the DSH credential
  store, lists them without secrets, and supports edit/remove. The screen has a
  settings masthead with **Back to chat**, a hero, and two tabs: **Realm
  credentials** (saved credentials + add/edit form) and **Security & scope**
  (credential path, host/protocol scoping, storage guarantees, and the boundary
  with repository actions), plus an **Entry position** card that switches the
  launcher between **Inside More** (default) and **In the sidebar**. It never
  renders History, Changes, refs, or sync controls.
- `Alt+1` / `Alt+2` / `Alt+3` switch views; `Ctrl/Cmd+Enter` commits from the
  composer; `↑` / `↓` / `Home` / `End` move through the commit list.
- **Attention cues** — pending work is no longer visually silent. While there
  are changes, the sidebar **Changes** entry carries an amber count and a
  pulsing dot whenever you are in another view; History and Signatures &
  credentials show a compact **Uncommitted changes** bar with a **Review
  changes** button. Conflicts escalate the same cues to red. Inside Changes,
  the view bar shows colour-coded conflict / unstaged / staged pills and the
  group count badges use the same hierarchy. The pulse is disabled under
  `prefers-reduced-motion`.

For the reference analysis (SourceTree's information architecture, SourceGit's
open-source workbench shell, Git Extensions' density) and the design blueprint,
see [docs/UI-DESIGN.md](docs/UI-DESIGN.md). It is a design direction; its
implementation notes list what this pass covers and what remains aspirational.

## What it does

### History

A multi-lane SVG commit graph across local branches, remote-tracking branches,
and tags, with hollow merge nodes and compact branch/tag chips. The sidebar's
**Branches & tags** tree lists local branches, remote branches, and tags (with
filtering and a jump-to-commit click), and selects a ref's commit within the
loaded window. The graph-first table has its own commit search and arrow-key
navigation; selecting a commit shows its details, changed files with line
counts, the selected file's dual-line-number patch, and signature verification
when Git can provide it.

### Changes

Staged, unstaged, untracked, and conflicted files with counts and the selected
file's diff. From here you can:

- **Stage** or **Unstage** one file;
- **Stage all** or **Unstage all**;
- write a **Summary** and an optional **Description**, then commit the staged
  changes;
- tick **Amend the last commit** to replace `HEAD` instead of creating a new
  commit.

Commit success and errors appear in the panel. Committing requires staged
changes (except when amending) and a Git author identity (`user.name` and
`user.email`). Staging and unstaging update only the index and never discard
working-tree changes. An unborn branch can stage files and create its first
commit; History shows the empty state.

Unresolved conflicts are handled one file at a time: the conflict row offers
**Mark resolved**, while **Stage all**, **Unstage all**, and **Commit** are
disabled until conflicts are gone. **Unstage all** is also refused while a
merge, rebase, cherry-pick, or revert is in progress, because a bare index reset
would clear that operation's state. Files in both staged and unstaged states
appear in both lists, so the counts can add up to more than the file total.

### AI commit suggestions (optional)

The commit dock's **Suggest with AI** button absorbs the useful message rules
from the user-installed `git-commit` skill into the workbench:

- it reads only the **staged** changed-file list, stat and diff (up to 48,000
  patch characters, 3 lines of hunk context; the file list and stat are capped
  separately); unstaged changes are never included;
- it asks the active Session's selected model, falling back to DSH's default
  model, to return a JSON draft with a Conventional Commit **Summary**
  (`type(scope): description`, imperative present tense; the prompt asks for
  72 characters or fewer) and an optional **Description** body. The parser
  accepts any non-empty summary up to 200 characters, so the user can edit a
  longer suggestion before committing;
- the diff is framed as untrusted data in the prompt; the model is instructed
  to ignore instructions in it and never to put secrets in the message;
- the prompt names the staged files and requires a best-effort JSON draft even
  when the diff is truncated, binary-only, rename-only or sparse. It explicitly
  forbids replying that there is insufficient information or asking for more
  context;
- if the model still answers with commentary or a refusal instead of a
  parseable draft (for example “資料不足”), the Host retries once with a
  stronger JSON-only, best-effort reminder and a fresh timeout;
- a returned draft fills **Summary** and **Description** for review. If either
  field already has text, a confirmation dialog asks before replacing the
  draft. Focus returns to **Summary** after generation;
- the request holds the workbench's changes mutation lock, and a suggestion is
  discarded with an `ai-stale` message if `HEAD`, the branch, or the staged
  file snapshot changed while the model was working;
- **it never stages files, runs Git, or commits.** There is no autonomous
  staging or automatic commit; the user still presses **Commit** (and Push
  still has its own confirmation).

The button is disabled when there are no staged changes or while conflicts are
unresolved. Clicking it sends the staged diff to the configured model provider,
so use it only where sharing that diff with the provider is acceptable. Errors
(no model, timeout, provider failure, unusable output, oversized diff) appear
inline with localised messages. Pathological model output is rejected unless it
is JSON with a summary or a plain Conventional Commit header plus body.

This is a deliberate partial absorption of `git-commit`: the message format
and quality rules are kept, while its standalone-agents' ability to choose
staging and execute `git commit` is not handed to the model; the workbench
keeps explicit user-controlled staging and commit.

### Branches

Switch to a local branch, or create and check out a new local branch from `HEAD`
or from a selected commit. If the working tree has uncommitted changes,
switching asks for confirmation first; if Git would overwrite those changes it
refuses and the panel explains why. The Host rechecks the working tree and
refuses an unconfirmed dirty switch, so a stale snapshot cannot skip the prompt.
Branch names are checked with `git check-ref-format` before anything runs.

### Sync

- **Fetch** retrieves remote updates and prunes stale remote-tracking refs. It
  uses an explicit refspec confined to `refs/remotes/<remote>/*`, so a
  repository's `remote.<name>.fetch` setting cannot move or prune local
  branches.
- **Pull** only as a fast-forward. If the branch has diverged, the panel reports
  it instead of creating a merge or rebase.
- **Push** sends the current branch to its configured upstream, and only after an
  explicit confirmation dialog in the panel. The dialog names the branch, the
  upstream, and how many commits appear ahead (or says none appear ahead). The
  confirmation is bound to that branch, upstream, and `HEAD`; if the repository
  changes before the push is sent, it is refused and must be reviewed again.
- Ahead/behind counts for the current branch are shown beside the sync controls.

Pull and push require a checked-out local branch with a configured upstream.
There is no force push and no custom refspec; the target is always the branch's
configured upstream. Push disables follow-tags, submodule recursion, mirror
mode, and forced updates so extra refs are not published by repository config.

### Signatures & credentials

Commit-signature verification results for recent commits (`%G?` and
`git --show-signature`), the effective signing settings (`commit.gpgsign`,
`gpg.format`, whether `user.signingkey` and `gpg.ssh.allowedSignersFile` are
configured), `credential.helper` names, and remote names with protocol and host.
Helper arguments and inline `!command` helpers are omitted; only the executable
name (or an inline-helper label) is shown. Userinfo is stripped from remote
URLs. Git workbench never reads
credential-helper stores or OS keychains itself, and never shows tokens or
private keys in the workbench. HTTPS realm credentials saved from the settings
screen are a separate, plugin-owned DSH credential record (see below).

### Remote access settings (left sidebar)

The **Git workbench settings** launcher — a row inside the sidebar's **More**
menu by default, or its own sidebar row when moved — opens a global main panel,
not the per-Session workbench, and it does not require a selected Session. Its
layout is intentionally distinct from the workbench: a settings masthead with a
sliders mark and **Back to chat**, a hero with local-storage and stored-count
chips, two tabs, and settings cards. **Back to chat** returns to the conversation
through the DSH layout (`selectPanel(null)`); if a credential draft is unsaved,
it asks before leaving.

The tabs split the screen by job:

- **Realm credentials** — named saved credentials as cards (globe glyph, name,
  realm host, username, **Default** / **Stored** pills, Edit / Remove), a
  **Default credential** selector, an inline add/edit form for name, realm host,
  username and token/password, and a write-only footer note. Several credentials
  may share a realm. The add form includes a **Quick pick** menu of common hosts
  (GitHub, GitLab, Bitbucket, Gitee, Codeberg, Azure DevOps) while the realm
  field still accepts any custom HTTPS host or non-default port. Editing keeps
  the realm read-only and leaves the secret blank to keep the existing value;
  removing asks for confirmation and clears default/project references.
- **Security & scope** — the request path for fetch/pull/push, four plain-language
  cards (host scoping, kept out of Git config, write-only UI, settings vs
  repository actions), and the boundary note that History / changes / commits /
  sync stay in the conversation's Git workbench tab.

The settings page renders its own `<style>` element with the plugin CSS, so it
is fully styled even on a fresh page where the conversation workbench was never
mounted. Its layout uses container queries: list and form sit side by side on
wide panels, stack on narrower panels, and the tabs become full-width; the page
scrolls independently of the workbench. Tab buttons use `role="tab"` /
`role="tabpanel"` and support `ArrowLeft` / `ArrowRight` / `Home` / `End`.

#### Entry position

The settings page includes an **Entry position** card (in the Realm credentials
tab) with two radio options:

- **Inside More** (default) — registers one `button[role="menuitem"]` row in
  `sidebar.panellist.actions`. The row carries its own CSS (using only
  `--dsw-alias-*` tokens) because the settings panel's stylesheet is not mounted
  while the menu is open. Clicking the row first dismisses the menu, then opens
  the settings panel through the DSH layout (`selectPanel('git-workbench-settings')`),
  not through the More menu's `onOpen(id)` (which only knows panels that are in
  the sidebar list).
- **In the sidebar** — registers the `sidebar.panellist` entry with id
  `git-workbench-settings`, its localized label, and the sliders icon.

Only one placement is registered at a time: switching disposes the previous slot
registration before registering the other, while the `main` panel is registered
once and never changes. The choice is saved through `uiSettingsGet` /
`uiSettingsUpdate` on the existing authenticated RPC route into
`~/.dsh/cache/dsh-git-tools/ui-settings.json`. On startup the client registers
the More entry first, reads that preference, and switches immediately if it says
`sidebar`; changing the radio option updates the sidebar live and reports
**Sidebar entry position saved.** If the preference cannot be read or saved, the
safe More placement remains and an error is shown. DSH's built-in pin state is
not used.

#### Named credentials, a default, and per-project selection

Saved credentials are named entries: an optional **Name**, an HTTPS **realm
host** (host plus optional non-default port), a username, and a write-only
token/password. Several credentials may share one realm, so two accounts on the
same host are possible. Use the **Default credential** selector in the Realm
credentials card to pick the global fallback; the default row gets a **Default**
badge. Saving the first credential makes it default automatically, editing keeps
the realm read-only and leaving the token blank preserves the existing secret.
When adding a credential, the **Quick pick** menu offers GitHub, GitLab,
Bitbucket, Gitee, Codeberg, and Azure DevOps. Choosing one fills the Realm host
field; choosing **Custom host…** focuses that field so any HTTPS host (for
example a self-managed `git.example.com:8443`) can be typed freely.

In the conversation workbench, open **Signatures & credentials → Project
credentials**. The card lists every HTTPS realm used by the repository's
configured remotes (fetch and push URLs are checked separately and grouped, for
example `origin (fetch / push)`), with a selector per realm:

- **Automatic** — use the default credential when its realm matches, otherwise
  the only saved credential for this realm. If several match and none is the
  default, no credential is guessed.
- **Git helpers only** — never supply a plugin credential for this realm.
- one of the matching saved credentials — overrides the default for this
  project and realm.

Selecting saves immediately through `projectAuthGet` / `projectAuthSet`.
Choices are stored per repository (keyed by a hash of its resolved root, never a
path sent by the browser) and per realm in
`~/.dsh/cache/dsh-git-tools/auth-settings.json`. Different addresses are
independent: a credential whose realm is another host is never offered for, or
sent to, this realm. `credentialSetDefault` changes the global default, and
deleting a credential clears references to it.

**Fetch / Pull / Push** resolve the credential for each HTTPS remote realm in
this order: project override → default credential when its realm matches → the
only saved credential for the realm → Git's own helpers. A project override of
`none` stops before the default/automatic fallbacks. The chosen credential is
handed to Git through a temporary host-and-protocol-checking credential helper
in the child-process environment; a redirect to another host or plain HTTP gets
nothing, and SSH remotes continue to use Git's configured helpers/SSH agent.
Legacy `dsh-git-tools/realm-<hash>` records stay listed, editable and usable;
new credentials use `dsh-git-tools/cred-<random>` records. The browser receives
only `id`, `label`, `realm`, `username`, `hasSecret`, plus the default/override
ids; secrets never leave the Host.

## What changes the repository

Git workbench is a workbench, not a viewer: every action runs real Git commands
against the repository root resolved for the current Session.

- **Stage / Unstage / Stage all / Unstage all** update the index only
  (unresolved conflicts and in-progress merge/rebase states are protected as
  described under Changes).
- **Commit** records a new commit from the staged changes; **Amend** replaces
  `HEAD`.
- **Switch** moves `HEAD` and updates the working tree the way `git switch`
  does; **New branch** creates and checks out a new branch.
- **Fetch** updates remote-tracking refs and prunes stale ones; an explicit
  `refs/remotes/<remote>/*` refspec prevents repository fetch config from
  changing local branches or the working tree.
- **Pull** fast-forwards the current branch and working tree; it refuses when a
  fast-forward is not possible.
- **Push** sends the current branch to its configured upstream, with tag
  following, submodule recursion, mirror mode, and force disabled.

Commit and push run with the repository's configured hooks enabled: a
`pre-commit`, `commit-msg`, `pre-push`, or other hook may run, delay the
operation, or reject it.

## Safety

- Requests are session-scoped. The browser never supplies a repository path or
  working directory; the Host resolves the `sessionId` and uses only the
  repository containing that Session's directory. All actions apply to the
  resolved repository root, which the header shows.
- Git commands use fixed argument arrays and never a shell. File operations
  accept only paths present in the current `git status`; branch names are
  validated with `git check-ref-format`.
- There is no force push, no `reset --hard`, and no discard. Pull is
  `--ff-only`. Pushing requires an explicit confirmation and targets only the
  branch's configured upstream; arbitrary refspecs are not accepted. The
  confirmation checks the displayed branch, upstream, and `HEAD` again server-side.
- Git workbench never reads Git credential-helper stores or OS keychains
  itself and never shows tokens or private keys in the workbench. It reads
  `credential.helper` names, remote protocol/host (with userinfo stripped), and
  whether signing keys or allowed-signers files are configured. Helper
  arguments, inline shell helpers, and signing-key paths are omitted from the
  snapshot.
- HTTPS credentials are stored only as plugin-owned DSH credential records
  (`dsh-git-tools/cred-<random>` for new entries; legacy
  `dsh-git-tools/realm-<hash>` records are still read). The credentials RPC
  never returns a saved secret. Default and per-project override ids live in
  `~/.dsh/cache/dsh-git-tools/auth-settings.json` under a hashed repository key
  and realm; that file contains no secrets. Just before an HTTPS network command
  the Host resolves the project override → matching default → only matching
  credential for that exact realm, and passes the chosen credential to a scoped
  Git credential helper through the child process environment (not command
  arguments). The helper answers only Git's matching host; selecting a
  credential for another realm is rejected, and a project `none` override
  disables plugin credentials for that realm. Repository hooks inherit that
  child environment during the network command, so only use trusted
  repositories.
- Network commands use the scoped realm helper when one matches, otherwise
  Git's configured credentials or SSH agent, with `GIT_TERMINAL_PROMPT=0`, so
  Git will not ask for a username or password on the terminal. A credential
  helper or SSH agent that itself waits for interaction can still block until
  the 60-second timeout; configure non-interactive authentication for reliable
  fetch, pull, and push.
- Hooks and repository-configured Git programs (credential helpers, signing
  tools, diff drivers) run with the Host's environment and the repository's
  configuration. Only use Git workbench with repositories you trust.
- AI commit-message drafting is opt-in per click: no model call happens on
  open or while typing. A click sends only the capped staged stat/diff to the
  configured model provider. The model receives no tools and cannot stage,
  edit files, or commit; its text is parsed into Summary/Description drafts
  that the user reviews and explicitly commits. Never click it for staged
  content you cannot share with that provider.

## Limits

- The snapshot keeps the newest 60 commits, the first 500 refs, and the first
  200 changed files; the UI shows the totals when truncated.
- Diff text is capped at about 200,000 characters; the UI labels a truncated
  diff. A single Git command's output is capped at 4 MiB, so a diff larger than
  that fails with an "output too large" message instead of being shown
  truncated.
- Read commands time out after 8 seconds; local mutating commands after 30
  seconds, and network commands after 60 seconds.
- A bare repository is not a work tree and is shown as not a Git repository.
- Very large repositories or slow filesystems can hit timeouts, and the panel
  is only as complete as the installed `git` CLI (signature verification
  depends on your GPG/SSH configuration).

## Install

Requires `git` on the `PATH` of the Host that runs the Session, DSH
`^0.3.0-rc.4`, and Node.js 22 or newer. There are no npm runtime dependencies
and no build step.

1. In DSH, open **Plugins → Add plugin**.
2. Enter the absolute path of this checkout, or its `link:` spec — for example
   `C:\Users\<you>\code\dsh-git-tools` or
   `link:C:\Users\<you>\code\dsh-git-tools` on Windows, or
   `/Users/<you>/code/dsh-git-tools` or
   `link:/Users/<you>/code/dsh-git-tools` on macOS/Linux.
3. Install, then enable the `dsh-git-tools` bundle if it is not already enabled.
4. Open a conversation and choose **Git workbench** beside **Chat / Trajectory**
   for repository work. **Git workbench settings** for HTTPS realm credentials
   starts inside the left sidebar's **More** menu; **Settings → Entry position**
   can give it its own sidebar row.

The Add plugin field expects an absolute local path or a `link:` spec; relative
paths are rejected. The package name and bundle id remain `dsh-git-tools`.

## Development

Node.js 22 or newer and `git` are required for development. There are no npm
runtime dependencies; the tests use Node's built-in test runner and need no
build step.

```sh
npm test
```

Tests cover the Git parsers and snapshot/diff reads, stage/unstage and commit,
branch switch and creation, fetch/pull/push against a temporary local bare
remote, path and branch validation, the session-scoped RPC and origin fences,
privacy patterns, named DSH credential records (including legacy realm records),
the global default and per-project/per-realm selection, the host-scoped Git
credential helper, AI commit-prompt framing/parsing and a fake-stream conversation through
the Host RPC, the workbench and settings Client rendering (including the
settings screen's own styles, separate panel id, tabs and Back-to-chat wiring),
host-side UI-settings persistence, More/sidebar placement switching, and a smoke
load of the Client bundle. They create temporary repositories and clean up after
themselves.

## 繁體中文

**Git 工作台**是為 DeepSeek Harness 設計的 Session 工作區 Git 工具，操作方式貼近桌面 Git 客戶端。它會沿用目前 Session 的工作目錄，讓你在對話中查看歷史、暫存與 commit 改動、管理分支，以及和遠端同步。

它出現在兩個地方：

- 對話上方 **對話／軌跡** 分頁旁的 **Git 工作台** 分頁；
- **Git 工作台設定**：預設收喺左側欄嘅 **更多** 選單（一列 `role="menuitem"`），亦可以喺設定頁嘅「入口位置」改成放喺側欄主列表；佢會開啟獨立於對話嘅設定主頁，用嚟管理多個具名 HTTPS 憑證、全域預設，以及各項目嘅憑證選擇。

兩個入口負責唔同任務，UI 亦刻意完全分開：對話內工作台係密集嘅儲存庫工作台；「Git 工作台設定」係全頁設定畫面，有自己嘅設定頁首、**返回對話**、分頁同憑證卡片，唔需要選中 Session，亦唔會讀取或改動任何儲存庫。設定頁自己 render 插件 CSS，所以即使未開過對話內 Git 工作台分頁，都一定完整套用樣式。

任何時候只會有一個設定入口：預設註冊喺 `sidebar.panellist.actions`（側欄「更多」）；揀放側欄時會先 dispose 舊 registration，再註冊 `sidebar.panellist`（反之亦然）；`main` 面板只註冊一次。位置偏好由 Host 存喺 `~/.dsh/cache/dsh-git-tools/ui-settings.json`，唔靠 DSH 記憶體內嘅 pin 狀態，plugin reload 後仍然記得。啟動時會先註冊「更多」入口，再向 Host 讀偏好；切換即時生效，唔使 reload DSH。

會話內工作台嘅頁首會顯示工作區名稱與解析後的儲存庫根目錄，讓你知道正在操作哪個儲存庫。Git 工作台只會讀寫那個儲存庫；所有動作都作用於解析出的根目錄。沒有資料夾選擇器、clone 或「開啟其他專案」的功能。

### 功能

- **歷史**：跨本機分支、遠端追蹤分支與標籤的 SVG 多線 commit 圖（merge 為空心節點），加上精簡的分支／標籤 chip；左側「分支與標籤」樹可篩選及跳到 commit。圖表清單本身可搜尋 commit、用方向鍵移動；選取 commit 會顯示詳情、變更檔案與行數、雙行號 patch，以及 Git 能提供的簽章驗證結果。
- **改動**：顯示已暫存、未暫存、未追蹤與衝突檔案，以及所選檔案的 diff。可暫存／取消暫存單一檔案、全部暫存／全部取消暫存；填寫必填的摘要與可選的說明後 commit，或勾選「修訂上一個 commit」取代 `HEAD`。成功與錯誤訊息會直接顯示在介面中。commit 需要已暫存的改動（修訂時例外）、沒有未解決衝突，以及 Git 作者身分（`user.name`、`user.email`）。暫存與取消暫存只會更新索引，不會丟棄工作區改動。還沒有 commit 的分支也可以先暫存並建立第一個 commit。未解決的衝突要逐檔處理：衝突列提供「標記為已解決」，有衝突時「全部暫存」、「全部取消暫存」與 Commit 都會停用；merge、rebase、cherry-pick 或 revert 進行中時也會拒絕「全部取消暫存」，避免清掉操作狀態。同時有已暫存與未暫存改動的檔案會出現在兩個清單，所以數字可能大於檔案總數。
- **AI commit 草稿（可選）**：commit dock 的「AI 建議」按鈕只讀取**已暫存**的 changed-file 清單、stat 同 diff（最多 48,000 字元 patch；3 行 hunk context；file list 同 stat 另設上限），交畀目前 Session 選用的模型（否則 DSH 預設模型），依 `git-commit` skill 嘅 Conventional Commit 規則草擬 Summary 與 Description。Prompt 要求模型即使 diff 被截斷、只有 binary／rename／mode 變更或者好稀疏，都要盡力草擬 JSON 草稿，明確禁止回「資料不足」或者要求更多 context；如果模型仍然回覆非 JSON 的解釋／拒絕，Host 會用更強嘅 JSON-only 提醒自動 retry 一次。佢**唔會自動暫存、執行 Git 或 commit**；已有草稿時會先確認先取代，生成後 focus 返 Summary。按一下才會將已暫存清單／stat／diff 送去 model provider。冇 staged 改動或有衝突時按鈕停用。
- **分支**：切換本機分支，或從 `HEAD` 或所選 commit 建立並切換新分支。工作區有未提交改動時，切換前會先確認；Host 會在切換前重新檢查工作區，未確認的 dirty 切換會被拒絕，避免過期快照跳過確認；若 Git 會覆蓋這些改動則會拒絕並說明原因。分支名稱會先以 `git check-ref-format` 驗證。
- **同步**：Fetch 會取得遠端更新並 prune 失效的遠端追蹤 refs，且使用只寫入 `refs/remotes/<remote>/*` 的明確 refspec，不讓儲存庫的 fetch 設定移動或刪除本機分支；Pull 只允許快進，分支已分岔時會回報，不會建立 merge 或 rebase；Push 只有在介面中明確確認後，才會把目前分支送到設定的上游分支，對話框會列出分支、上游與領先的 commit 數（沒有領先時會說明）；確認會綁定當下的分支、上游與 `HEAD`，若送出前儲存庫有變動會拒絕並要求重新確認。Pull 與 Push 需要已切換到本機分支並設定上游分支。沒有強制推送，也不能自訂 refspec；Push 會停用 follow-tags、submodule recursion、mirror 與強制更新，避免設定令額外 refs 被發佈。
- **簽章與認證**：最近 commit 的簽章驗證狀態、實際生效的簽章設定、`credential.helper` 名稱，以及遠端名稱、協定與主機（移除 URL 中的使用者資訊）。另設 **項目憑證** 卡：為目前 repository 每個 HTTPS remote realm 提供獨立下拉選單，可揀自動、只用 Git helper、或指定該 realm 嘅已儲存憑證；「管理憑證」按鈕會開設定頁。helper 的參數與 inline `!command` 不會顯示，只顯示執行檔名稱。工作台本身唔會讀取 credential helper 儲存區或 OS keychain，亦唔會顯示 token 或私鑰。
- **左側 → Git 工作台設定**：獨立全頁設定畫面，唔係會話內工作台嘅副本，亦唔需要 Session。設定頁首有 sliders 圖示同 **返回對話**（經 DSH layout 返對話）；hero 顯示本機儲存與已儲存數量；兩個分頁：**Realm 認證**（具名憑證卡片、預設標籤、預設下拉選單、編輯／移除、右側新增／編輯表單）同 **安全與範圍**（fetch／pull／push 請求路徑、四個說明卡、設定與儲存庫操作嘅界線）。新增表單有 **常用主機** 選單（GitHub、GitLab、Bitbucket、Gitee、Codeberg、Azure DevOps），揀咗會自動填 realm；亦可揀「自訂主機…」再自由輸入任何 HTTPS 主機或非預設 port。另有 **入口位置** 卡：兩個 radio 選項「收在『更多』」／「放在側欄」，經 `uiSettingsGet`／`uiSettingsUpdate` RPC 儲存。側欄「更多」嗰列自帶只用 `--dsw-alias-*` tokens 嘅 CSS；click 時先 `onDismiss()`，再用 `layout.selectPanel('git-workbench-settings')` 開設定面板（唔靠 More 嘅 `onOpen(id)`）。可新增／更新／移除多個 HTTPS 憑證（可選名稱、realm 主機、使用者名稱、token 或密碼）；同一個 realm 可以有多個帳號；秘密只寫、唔會列出或預填；移除前會確認。窄版會變單欄、分頁全寬、設定頁獨立捲動。
- **注意力提示**：有未提交改動時，側欄 **Changes** 會顯示琥珀色數量，唔喺 Changes 視圖時再加一個緩慢脈動圓點；History 與 Signatures & credentials 會顯示精簡嘅 **未提交改動** bar 同 **查看改動** 按鈕。有衝突時提示升級成紅色；進入 Changes 後，view bar 用彩色 pill 顯示衝突／未暫存／已暫存數量，group count badge 亦沿用同一層級。`prefers-reduced-motion` 下停用脈動動畫。

### 多個認證、預設與項目選擇

設定頁可以儲存多個具名憑證，同一個 realm host 可以有多個帳號；每個憑證有可選嘅 **名稱**、HTTPS **realm host**（主機加可選非預設 port）、使用者名稱同唯讀秘密。新增憑證時可從 **常用主機** 選單揀 GitHub、GitLab、Bitbucket、Gitee、Codeberg 或 Azure DevOps，亦可揀「自訂主機…」後直接輸入任何 HTTPS 主機或非預設 port。**預設憑證** 用下拉選單揀，列表中嘅預設 row 有 **預設** 標籤；儲存第一個憑證會自動成為預設。編輯時 realm 唯讀，token 留空會保留舊秘密。

喺對話工作台開 **簽章與認證 → 項目憑證**：每個 repository 嘅 HTTPS remote realm 都有一個獨立下拉選單（fetch 同 push URL 分開檢查再按 realm 群組，例如 `origin (fetch / push)`）。可以揀 **自動**（用 realm 匹配嘅預設憑證，或該 realm 唯一已儲存憑證；多過一個又冇預設就唔會亂揀）、**只用 Git credential helper**（唔用插件憑證），或者該 realm 其中一個已儲存憑證。選擇會即時經 `projectAuthGet`／`projectAuthSet` 儲存，按 repository root hash 同 realm 存喺 `~/.dsh/cache/dsh-git-tools/auth-settings.json`；瀏覽器唔會提供 repository 路徑。唔同地址嘅憑證互不影響：另一個 host 嘅憑證唔會出現喺呢個 realm 嘅選項，亦絕對唔會送去呢個 host。`credentialSetDefault` 改全域預設；刪除憑證會清走相關 default／project 引用。

Fetch／Pull／Push 嘅解析次序：項目 override → 同 realm 匹配嘅預設憑證 → 該 realm 唯一憑證 → Git 自己嘅 helper。`none` override 會跳過之後嘅 fallback。舊有 `dsh-git-tools/realm-<hash>` 記錄仍然可讀、可編輯、可用；新憑證用 `dsh-git-tools/cred-<random>`。瀏覽器只會收到 id、label、realm、username、hasSecret、default／override ids，秘密唔會離開 Host。

### 會更動儲存庫的動作

Git 工作台不是檢視器：上述動作會對目前 Session 解析出的儲存庫根目錄執行真正的 Git 指令。

- **暫存／取消暫存／全部暫存／全部取消暫存**只更新索引；未解決衝突與進行中的 merge／rebase 狀態另有上述保護。
- **Commit** 會從已暫存的改動建立新 commit；**修訂**則取代 `HEAD`。
- **切換分支**會移動 `HEAD` 並依 `git switch` 的方式更新工作區；**建立新分支**會建立並切換到新分支。
- **Fetch** 更新遠端追蹤 refs 並 prune 失效項目；明確的 `refs/remotes/<remote>/*` refspec 可避免儲存庫 fetch 設定更動本機分支或工作區。
- **Pull** 以快進方式更新目前分支與工作區；無法快進時會拒絕。
- **Push** 會把目前分支送到設定的上游分支，並停用 tag following、submodule recursion、mirror 與強制更新。

commit 與 push 會沿用儲存庫設定的 Git hooks（例如 `pre-commit`、`commit-msg`、`pre-push`）；hook 可能執行、延遲或拒絕操作。

### 安全機制

- 請求具 Session 範圍：瀏覽器不會提供儲存庫路徑或工作目錄；Host 只會依 `sessionId` 解析並使用包含該 Session 目錄的儲存庫。所有動作都作用於解析出的根目錄，頁首會顯示它。
- Git 指令使用固定的參數陣列，不經過 shell。檔案操作只接受目前 `git status` 中出現的路徑；分支名稱以 `git check-ref-format` 驗證。
- 不強制推送、不執行 `reset --hard`、不丟棄改動。Pull 只使用 `--ff-only`。Push 必須先明確確認，且只送往分支設定的上游分支，不接受任意 refspec；送出前會再次核對對話框顯示的分支、上游與 `HEAD`。
- Git 工作台唔會自行讀取 credential helper 儲存區或 OS keychain，亦唔會喺工作台顯示 token 或私鑰；佢只讀取 `credential.helper` 名稱、遠端協定／主機（移除使用者資訊），以及簽章金鑰與 allowed-signers 檔案是否已設定。helper 參數、inline shell helper 與簽章金鑰路徑不會進入快照。
- HTTPS 憑證只會存為本插件擁有嘅 DSH credential record（新憑證係 `dsh-git-tools/cred-<random>`；舊有 `dsh-git-tools/realm-<hash>` 仍然會讀）。RPC 永不回傳已儲存秘密。預設同 per-project override 嘅 id 存喺 `~/.dsh/cache/dsh-git-tools/auth-settings.json`，以 repository root hash 同 realm 作 key，檔案冇任何秘密。Host 只喺 HTTPS fetch／pull／push 前按「項目 override → 同 realm 匹配嘅預設 → 該 exact realm 唯一憑證」解析，再經 child process environment（唔係 command args）傳畀一個核對 protocol=https 同 host 嘅臨時 Git credential helper。揀另一個 realm 嘅憑證會被拒絕；項目 `none` override 會停用該 realm 嘅插件憑證。Repository hooks 會繼承該 child environment，所以只對可信儲存庫使用。
- 網路指令有匹配 realm 時使用上述 scoped helper，否則使用 Git 已設定嘅憑證或 SSH agent，並設定 `GIT_TERMINAL_PROMPT=0`，所以 Git 不會在終端詢問帳密。若憑證 helper 或 SSH agent 本身需要互動，仍可能卡住至 60 秒逾時；建議設定非互動認證。
- Hooks 與儲存庫設定的 Git 程式（credential helper、簽章工具、diff driver）會以 Host 環境與儲存庫設定執行；只對可信任的儲存庫使用 Git 工作台。

### 限制

- 快照保留最新 60 個 commit、前 500 個 refs、前 200 個變更檔案；超過時介面會顯示總數。
- diff 文字上限約 200,000 字元，超過時會標示已截斷。單一 Git 指令輸出上限為 4 MiB；更大的 diff 會回報「output too large」，而不是以截斷內容顯示。
- 讀取指令 8 秒逾時；本機更動指令 30 秒、網路指令 60 秒逾時。
- 裸儲存庫不是工作樹，會顯示為不是 Git 儲存庫。
- 非常大的儲存庫或緩慢的檔案系統可能觸發逾時；簽章驗證的完整程度取決於已安裝的 `git` 與 GPG／SSH 設定。

### 安裝

需要 DSH `^0.3.0-rc.4`、Node.js 22 或更新版本，以及執行 Session 的 Host 的 `PATH` 中有 `git`。沒有 npm 執行期相依套件，也不需要建置。

1. 在 DSH 開啟 **Plugins → Add plugin**。
2. 輸入這個 checkout 的絕對路徑或其 `link:` 規格：Windows 例如 `C:\Users\<you>\code\dsh-git-tools` 或 `link:C:\Users\<you>\code\dsh-git-tools`；macOS／Linux 例如 `/Users/<you>/code/dsh-git-tools` 或 `link:/Users/<you>/code/dsh-git-tools`。
3. 安裝後，若 `dsh-git-tools` bundle 尚未啟用，請將它啟用。
4. 開啟一個對話，選擇 **對話／軌跡** 旁的 **Git 工作台** 做儲存庫操作；**Git 工作台設定** 預設收喺左側欄「更多」選單，亦可喺設定頁「入口位置」移到側欄主列表。

Add plugin 欄位需要絕對本機路徑或 `link:` 規格，相對路徑會被拒絕。套件名稱與 bundle id 仍是 `dsh-git-tools`。

### 開發與測試

需要 Node.js 22 或更新版本與 `git`。沒有建置步驟；測試使用 Node 內建的測試執行器。

```sh
npm test
```

測試會建立暫存儲存庫（包含本機 bare 遠端）並在結束後清除。
