# dsh-git-tools — Source tree for DSH

A read-only Git view for DeepSeek Harness that is attached to the Session's
workspace. It is reachable in two places:

- the **Source tree** tab beside **Chat / Trajectory** in the conversation view;
- the **Source tree** entry in the left sidebar, which follows the Session
  retained by the main view.

The header shows the workspace name and its path, so the repository is always
identified. It reads only that Session's working directory; there is no folder
picker, clone, or "open project" action.

## What it shows

- **History** — a multi-lane commit graph across local branches, remote-tracking
  branches, and tags (git's own graph art plus branch/tag chips), a complete
  **Branches & tags** panel where each ref jumps to its commit, commit details,
  changed files with line counts, and the selected file's patch.
- **Changes** — staged, unstaged, and untracked files with counts and the
  selected file's diff.
- **Signatures & credentials** — signature verification results for recent
  commits (`%G?` / `git --show-signature`), the effective signing settings
  (`commit.gpgsign`, `gpg.format`, whether `user.signingkey` and
  `gpg.ssh.allowedSignersFile` are configured), `credential.helper` names, and
  remote names with protocol and host.
- Clear states for a Session with no cwd, a directory that is not a Git work
  tree, an unborn branch, and Git command failures.

## Install

Use DSH's **Plugins → Add plugin** with this directory, or install the bundle
through the plugin manager. Enable the `dsh-git-tools` bundle. The **Source
tree** tab then appears beside the conversation's view tabs, and the same
**Source tree** entry appears in the left sidebar.

Requires `git` on `PATH` on the Host that runs the Session.

## Read-only by design

- Only local, argument-array Git commands are run (no shell, no network
  commands, no hooks). `--no-optional-locks` and `GIT_OPTIONAL_LOCKS=0` are set.
- There is no stage, commit, push, fetch, checkout, config write, or credential
  write.
- The panel never reads credential stores (keychain, credential file, SSH
  agent) and never shows passwords, tokens, or private keys. It reads only Git
  configuration: helper names, remote protocol/host (userinfo is stripped),
  and whether signing keys / allowed-signers files are configured.
- No repository path is accepted from the browser. The Host resolves the
  `sessionId` through DSH's Session services and reads only that directory.

## Limits

- The snapshot keeps the newest 60 graph commits, the first 500 refs, and the
  first 200 changed files; all three totals are shown when truncated.
- Diff text is capped at about 200,000 characters; the UI labels a truncated
  diff.
- A bare repository is not a work tree and is shown as "not a Git repository".
- Very large repositories or slow filesystems can hit the 8 second per-command
  timeout; the panel offers a retry.
- The panel is only as complete as the installed `git` CLI (for example,
  signature verification depends on the user's GPG/SSH configuration).

## Development

Node.js 22 or newer. There are no runtime dependencies beyond `git`.

```sh
npm test
```

Tests cover the porcelain/numstat/signature/graph/ref parsers, a real temporary
Git fixture for the snapshot and diff operations, the RPC origin fence, and a
smoke load of the Client bundle.

## 繁體中文

在每個對話上方的 **對話／軌跡** 分頁旁加入 **Source tree**，左側欄也保留
**Source tree** 入口。頁首會顯示工作區名稱與路徑，讓你知道正在看哪個專案。

- **歷史**：跨本機分支、遠端分支與標籤的多線 commit 圖，並有完整
  「分支與標籤」清單可跳到指定 commit。
- **改動**：已修改／已暫存／未追蹤檔案與逐檔 diff。
- **簽章與認證**：commit 簽章狀態、簽章設定、credential helper 名稱與遠端。

全程只讀：不 clone、不開啟其他專案、不 stage／commit／push／fetch，也不會
讀取 keychain 或顯示 token、私鑰。圖表預設保留最新 60 個 commit、500 個
refs、200 個變更檔案；超過時介面會標明。

安裝：**Plugins → Add plugin** 選擇這個目錄，啟用 `dsh-git-tools`。需要
Host 的 `PATH` 中有 `git`。
