/*
 * Client half of dsh-git-tools.
 *
 * A root-scoped `main` panel paired with a `sidebar.panellist` entry. The page
 * follows the Session retained by the main view (the DSH convention for "the
 * current Session") and asks the Host for Git data and actions about that
 * Session's directory. No repository path is chosen in the browser.
 */
window.__ModuleLoader__.load({
  id: 'dsh-git-tools',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React

    const PANEL_ID = 'git-workbench'
    const NS = 'dsh-git-tools'
    const RPC_PATH = '/api/dsh-git-tools/rpc'

    /* ------------------------------ copy ------------------------------ */

    const en = {
      'nav.label': 'Git workbench',
      'eyebrow': 'GIT WORKBENCH',
      'title': 'Git workbench',
      'subtitle': "Uses this Session's working directory. No project needs to be opened.",
      'project.workspace': 'Workspace',
      'refs.title': 'Branches & tags',
      'refs.branches': 'Branches',
      'refs.remotes': 'Remote branches',
      'refs.tags': 'Tags',
      'refs.emptyBranches': 'No local branches',
      'refs.emptyRemotes': 'No remote branches',
      'refs.emptyTags': 'No tags',
      'refs.truncated': 'Showing the first {shown} of {total} refs.',
      'refs.hint': 'Select a ref to jump to its commit. Use Switch to check out a local branch.',
      'history.graphLabel': 'Commit graph',
      'refresh': 'Refresh Git data',
      'loading': 'Reading the repository…',
      'retry': 'Try again',
      'action.cancel': 'Cancel',
      'action.dismiss': 'Dismiss',
      'action.working': 'Working…',

      'noSession.title': 'No Session selected',
      'noSession.body': 'Git workbench reads the working directory of the current Session.',
      'noSession.hint': 'Choose a conversation in the sidebar, then open Git workbench again.',

      'notGit.title': 'This Session is not in a Git repository',
      'notGit.body': 'The working directory has no .git. Git workbench works only with this directory; it does not open, clone, or switch projects.',
      'notGit.showPath': 'Show working directory',
      'notGit.hidePath': 'Hide working directory',
      'path.label': 'Working directory',

      'error.title': 'Could not read Git data',
      'error.body': 'The Git query for this Session failed.',
      'error.details': 'Details',
      'error.unknown': 'Unknown error',
      'error.network': 'Could not reach the DSH Host.',
      'error.session-not-found': 'The current Session could not be resolved.',
      'error.git-not-found': 'Git is not installed, or is not on PATH for the DSH Host.',
      'error.timeout': 'Git took too long to answer.',
      'error.output-too-large': 'Git produced more output than this panel accepts.',
      'error.git-failed': 'Git returned an error.',
      'error.cwd-unavailable': 'The working directory of this Session is unavailable.',
      'error.bad-input': 'The request is incomplete.',
      'error.bad-path': 'The file path is not valid.',
      'error.not-git': 'This Session is not inside a Git work tree.',
      'error.commit-not-found': 'That commit could not be found.',
      'error.file-not-changed': 'That file is no longer in the working tree changes.',
      'error.internal': 'Internal error.',
      'error.forbidden-origin': 'The cross-site request was rejected.',
      'error.unsupported-media-type': 'The request format is not supported.',
      'error.bad-json': 'The request body is not valid JSON.',
      'error.method-not-allowed': 'That request method is not supported.',
      'error.request-too-large': 'The request is too large.',
      'error.nothing-to-commit': 'There are no staged changes to commit.',
      'error.identity-missing': 'Git has no author identity. Set user.name and user.email in Git, then try again.',
      'error.branch-exists': 'A branch with that name already exists.',
      'error.branch-not-found': 'That local branch no longer exists.',
      'error.invalid-branch': 'That is not a valid branch name.',
      'error.dirty-worktree': 'Git refused because uncommitted changes would be overwritten. Commit or stash them outside Git workbench first.',
      'error.no-upstream': 'The current branch has no upstream branch. Set one with git branch --set-upstream-to.',
      'error.no-remote': 'No Git remote is configured for this repository.',
      'error.detached-head': 'HEAD is detached. Check out a local branch first.',
      'error.not-fast-forward': 'This branch cannot be fast-forwarded. Rebase or merge it outside Git workbench, then pull again.',
      'error.push-rejected': 'The remote rejected the push. Fetch and review the upstream branch, or check branch permissions and hooks.',
      'error.confirmation-required': 'Confirm the push before sending commits.',
      'error.file-not-staged': 'That file is no longer staged.',
      'error.network-failed': 'Could not reach the remote.',
      'error.bad-upstream': 'The configured upstream for this branch is not valid. Check branch.<name>.remote and branch.<name>.merge.',
      'error.not-staged': 'That file has no staged changes to unstage.',
      'error.nothing-to-stage': 'There are no unstaged changes in those files.',
      'error.unmerged-files': 'Resolve the conflicted files first; mark each resolved file individually.',
      'error.operation-in-progress': 'Finish or abort the in-progress merge, rebase, or cherry-pick before unstaging everything.',
      'error.plan-changed': 'The repository changed after you opened the confirmation. Review it and try again.',
      'error.action-busy': 'Another Git action is still running. Wait for it to finish, then try again.',
      'error.checkout-needs-confirm': 'The working tree has uncommitted changes. Review the switch and confirm it again.',

      'tab.label': 'Repository views',
      'tab.history': 'History',
      'tab.changes': 'Changes',
      'tab.auth': 'Signatures & credentials',

      'branch.label': 'Current branch',
      'branch.detached': 'Detached HEAD',
      'branch.unborn': 'No commits yet',
      'branch.upstream': 'Upstream',

      'refs.newBranch': 'New branch',
      'refs.newBranchTitle': 'New branch',
      'refs.newBranchAt': 'New branch from {short}',
      'refs.newBranchPlaceholder': 'Branch name',
      'refs.create': 'Create and switch',
      'refs.creating': 'Creating…',
      'refs.branchCreated': 'Created and switched to {branch}.',
      'refs.branchSwitched': 'Switched to {branch}.',
      'refs.branchFromCommit': 'New branch from this commit',
      'refs.switch': 'Switch',
      'refs.switchTo': 'Switch to {branch}',
      'refs.switchConfirmTitle': 'Switch branch?',
      'refs.switchConfirmBody': 'Switch from {from} to {to}? The working tree has uncommitted changes ({count} changed files). Git keeps them when they do not conflict.',
      'refs.switchConfirm': 'Switch branch',
      'refs.newBranchCarryDirty': 'Uncommitted changes follow you to the new branch when they do not conflict.',
      'refs.actionFailed': 'Could not update branches.',

      'sync.label': 'Sync',
      'sync.fetch': 'Fetch',
      'sync.pull': 'Pull',
      'sync.push': 'Push',
      'sync.fetching': 'Fetching…',
      'sync.pulling': 'Pulling…',
      'sync.pushing': 'Pushing…',
      'sync.fetchTitle': 'Fetch remote updates',
      'sync.pullTitle': 'Pull with fast-forward only',
      'sync.pushTitle': 'Push to upstream (asks first)',
      'sync.noRemote': 'No remote is configured.',
      'sync.noUpstream': 'The current branch has no upstream.',
      'sync.detached': 'Check out a local branch before syncing.',
      'sync.fetchDone': 'Fetched remote updates.',
      'sync.pullDone': 'Pull from {upstream} completed.',
      'sync.pushDone': 'Push to {upstream} completed.',
      'sync.confirmPushTitle': 'Push to remote?',
      'sync.confirmPushOne': 'This sends 1 commit from {branch} to {upstream}. Other people can then see it. Git workbench never force-pushes.',
      'sync.confirmPushBody': 'This sends {count} commits from {branch} to {upstream}. Other people can then see them. Git workbench never force-pushes.',
      'sync.confirmPushUpToDate': 'No commits appear to be ahead. This checks that {upstream} matches {branch}. Git workbench never force-pushes.',
      'sync.confirmPush': 'Push to remote',
      'sync.ahead': '{count} ahead',
      'sync.behind': '{count} behind',

      'history.list': 'COMMITS',
      'history.noSubject': '(no subject)',
      'history.empty': 'No commits yet',
      'history.emptyHint': 'This branch has no commits. Stage files in Changes and create the first commit.',
      'history.detail': 'Commit details',
      'history.loading': 'Loading commit…',
      'history.detailError': 'Could not load this commit.',
      'history.filesChanged': '{count} files changed',
      'history.oneFileChanged': '1 file changed',
      'history.files': 'Files',
      'history.noFiles': 'No files are recorded for this commit.',
      'history.parents': 'Parents',
      'history.signatureVerification': 'Signature verification',
      'history.signer': 'Signer',
      'history.fingerprint': 'Key fingerprint',
      'history.verificationOutput': 'Verification output',
      'history.unsignedNote': 'This commit has no signature. Git workbench shows signature status and does not add a signature itself.',
      'history.signatureUnknownNote': 'Could not verify this commit’s signature.',
      'history.patchLoading': 'Loading patch…',
      'history.patchError': 'Could not load the patch.',
      'history.patchHint': 'Select a file above to see its patch.',
      'history.patchEmpty': 'No patch is available for this file in this commit.',
      'history.truncated': 'The patch is truncated.',
      'history.showingNewest': 'Showing the newest {shown} of {total} commits.',

      'sig.G': 'Verified',
      'sig.U': 'Signed · unknown validity',
      'sig.X': 'Signed · signature expired',
      'sig.Y': 'Signed · key expired',
      'sig.R': 'Signed · key revoked',
      'sig.E': 'Signed · key missing',
      'sig.B': 'Bad signature',
      'sig.N': 'Unsigned',
      'sig.?': 'Unknown signature state',

      'changes.counts.modified': 'Unstaged',
      'changes.counts.staged': 'Staged',
      'changes.counts.untracked': 'Untracked',
      'changes.counts.conflicts': 'Conflicts',
      'changes.list': 'Working tree',
      'changes.empty': 'The working tree is clean',
      'changes.emptyHint': 'There are no staged, unstaged, or untracked changes in this Session’s directory.',
      'changes.detail': 'File diff',
      'changes.loading': 'Loading the diff…',
      'changes.error': 'Could not load the diff.',
      'changes.noDiff': 'No text diff is available for this file.',
      'changes.stage.staged': 'Staged',
      'changes.stage.unstaged': 'Unstaged',
      'changes.stage.untracked': 'Untracked',
      'changes.stage.conflict': 'Conflict',
      'changes.binary': 'Binary file — no text diff is shown.',
      'changes.truncated': 'The diff is truncated.',
      'changes.truncatedList': 'Showing the first {shown} of {total} changed files.',
      'changes.selectHint': 'Select a file to see its diff.',
      'changes.stagedGroup': 'Staged',
      'changes.workingGroup': 'Changes',
      'changes.stage': 'Stage',
      'changes.unstage': 'Unstage',
      'changes.stageAll': 'Stage all',
      'changes.unstageAll': 'Unstage all',
      'changes.stageFile': 'Stage {path}',
      'changes.unstageFile': 'Unstage {path}',
      'changes.resolve': 'Mark resolved',
      'changes.resolveFile': 'Mark {path} as resolved',
      'changes.actionFailed': 'Could not update the staging area.',
      'changes.conflictBulkHint': 'Conflicts must be resolved one file at a time; bulk staging and unstaging are paused.',

      'commit.region': 'Create a commit',
      'commit.title': 'Commit staged changes',
      'commit.summary': 'Summary',
      'commit.summaryPlaceholder': 'Required: what changed?',
      'commit.description': 'Description',
      'commit.descriptionPlaceholder': 'Optional: why, and anything worth remembering',
      'commit.amend': 'Amend the last commit',
      'commit.amendHint': 'Replaces the previous commit instead of creating a new one.',
      'commit.amendButton': 'Amend commit',
      'commit.button': 'Commit {count} files',
      'commit.buttonOne': 'Commit 1 file',
      'commit.buttonZero': 'Commit',
      'commit.noStaged': 'Stage part of the working tree to enable Commit.',
      'commit.cleanHint': 'The working tree is clean; there is nothing to commit.',
      'commit.conflictsHint': 'Resolve the conflicts below before committing.',
      'commit.needSummary': 'Add a summary to enable Commit.',
      'commit.keyboardHint': 'Ctrl+Enter (⌘+Enter on Mac) commits.',
      'commit.success': 'Committed {shortHash}.',
      'commit.amendSuccess': 'Amended commit {shortHash}.',
      'commit.failed': 'Could not create the commit.',
      'commit.working': 'Committing…',

      'file.state.added': 'Added',
      'file.state.modified': 'Modified',
      'file.state.deleted': 'Deleted',
      'file.state.renamed': 'Renamed',
      'file.state.copied': 'Copied',
      'file.state.typechanged': 'Type changed',
      'file.state.untracked': 'Untracked',
      'file.state.conflict': 'Conflict',

      'auth.lede': 'This page covers two separate things: the credentials Git uses to log in, and commit signature verification. It shows their status without reading secret values.',
      'auth.credentials': 'Login credentials',
      'auth.secretsBadge': 'Secrets hidden',
      'auth.credentialTitle': 'How Git gets credentials',
      'auth.credentialBody': 'HTTPS credentials are managed by Git’s credential helpers or the OS keychain; they are not stored in the repository.',
      'auth.helpers': 'credential.helper',
      'auth.helpersEmpty': 'No credential helper is configured.',
      'auth.helpersUnknown': 'Could not read the credential helper configuration.',
      'auth.remoteLabel': 'Remote hosts',
      'auth.remotesEmpty': 'No remotes are configured.',
      'auth.remotesUnknown': 'Could not read the remote configuration.',
      'auth.secretNote': 'Git workbench never reads credential stores and never shows tokens or private keys.',
      'auth.signing': 'Commit signatures',
      'auth.signingTitle': 'Signature status of recent commits',
      'auth.signingBody': 'Signatures are verified with gpg, ssh, or x509. Trust comes from the keyring or an allowed-signers file.',
      'auth.signedCount': '{signed} / {total} signed',
      'auth.noCommits': 'No commits yet.',
      'auth.recent': 'Recent commits',
      'auth.policy': 'Signing settings',
      'auth.commitGpgSign': 'commit.gpgsign',
      'auth.gpgFormat': 'gpg.format',
      'auth.signingKey': 'user.signingkey',
      'auth.allowedSigners': 'gpg.ssh.allowedSignersFile',
      'auth.on': 'on',
      'auth.off': 'off',
      'auth.unset': 'not set',
      'auth.set': 'set',
      'auth.notSet': 'not set',
      'auth.safetyCallout': 'Local actions and sync use Git commands for this repository; sync also talks only to its configured remotes. Credential values, tokens, and private keys are never read or shown. Pushes always ask for confirmation and are never forced.',
      'auth.unknownValue': 'unknown',

      'footer.safety': 'Git workbench only operates on this Session’s repository; sync talks only to its configured remotes. No force push, no hard reset, no discard. Push asks first.',

      'time.justNow': 'just now',
      'time.minutesAgo': '{n} min ago',
      'time.hoursAgo': '{n} h ago',
      'time.daysAgo': '{n} d ago',
      'time.monthsAgo': '{n} mo ago',
      'time.yearsAgo': '{n} y ago',

      'diff.label': 'File diff',
      'scope.system': 'system config',
      'scope.global': 'global config',
      'scope.local': 'repository config',
      'scope.worktree': 'worktree config',
      'scope.command': 'command-line config',
      'scope.unknown': 'config',
    }

    const zhHans = {
      'nav.label': 'Git 工作台',
      'eyebrow': 'GIT 工作台',
      'title': 'Git 工作台',
      'subtitle': '沿用这个 Session 的工作目录，不需要另外打开项目。',
      'project.workspace': '工作区',
      'refs.title': '分支与标签',
      'refs.branches': '分支',
      'refs.remotes': '远程分支',
      'refs.tags': '标签',
      'refs.emptyBranches': '没有本地分支',
      'refs.emptyRemotes': '没有远程分支',
      'refs.emptyTags': '没有标签',
      'refs.truncated': '只显示前 {shown} 个，共 {total} 个分支／标签。',
      'refs.hint': '选择一项可跳到它指向的 commit；按「切换」可切换到该本地分支。',
      'history.graphLabel': '提交图',
      'refresh': '刷新 Git 数据',
      'loading': '正在读取仓库…',
      'retry': '重试',
      'action.cancel': '取消',
      'action.dismiss': '关闭',
      'action.working': '处理中…',

      'noSession.title': '尚未选择 Session',
      'noSession.body': 'Git 工作台会读取当前 Session 的工作目录。',
      'noSession.hint': '在左侧栏选择一个对话，然后再次打开 Git 工作台。',

      'notGit.title': '这个 Session 不在 Git 仓库里',
      'notGit.body': '工作目录中没有 .git。Git 工作台只处理这个目录，不会帮你打开、clone 或切换项目。',
      'notGit.showPath': '查看工作目录',
      'notGit.hidePath': '隐藏工作目录',
      'path.label': '工作目录',

      'error.title': '无法读取 Git 数据',
      'error.body': '这个 Session 的 Git 查询失败了。',
      'error.details': '详细信息',
      'error.unknown': '未知错误',
      'error.network': '无法连接 DSH Host。',
      'error.session-not-found': '无法解析当前的 Session。',
      'error.git-not-found': '找不到 git，或 DSH Host 的 PATH 中没有 git。',
      'error.timeout': 'Git 响应超时。',
      'error.output-too-large': 'Git 的输出太大，此面板无法处理。',
      'error.git-failed': 'Git 返回了错误。',
      'error.cwd-unavailable': '这个 Session 的工作目录不可用。',
      'error.bad-input': '请求内容不完整。',
      'error.bad-path': '文件路径无效。',
      'error.not-git': '这个 Session 不在 Git 工作树中。',
      'error.commit-not-found': '找不到这个 commit。',
      'error.file-not-changed': '这个文件已不在工作区改动中。',
      'error.internal': '内部错误。',
      'error.forbidden-origin': '已拒绝跨站请求。',
      'error.unsupported-media-type': '请求格式不正确。',
      'error.bad-json': '请求内容不是有效的 JSON。',
      'error.method-not-allowed': '不支持这个请求方法。',
      'error.request-too-large': '请求太大。',
      'error.nothing-to-commit': '没有已暂存的改动可以 commit。',
      'error.identity-missing': 'Git 还没有作者身份。请先设置 user.name 和 user.email，再试一次。',
      'error.branch-exists': '已经有同名分支。',
      'error.branch-not-found': '这个本地分支已不存在。',
      'error.invalid-branch': '这不是有效的分支名称。',
      'error.dirty-worktree': '未提交的改动会被覆盖，所以 Git 拒绝了操作。请先在 Git 工作台以外 commit 或 stash。',
      'error.no-upstream': '当前分支没有上游分支。请先用 git branch --set-upstream-to 设置。',
      'error.no-remote': '这个仓库没有设置 Git remote。',
      'error.detached-head': 'HEAD 处于分离状态。请先切回本地分支。',
      'error.not-fast-forward': '这个分支无法快进。请先在 Git 工作台以外 rebase 或 merge，然后再 pull。',
      'error.push-rejected': '远端拒绝了这次 push。请先 fetch 并检查上游分支，或检查分支权限与 hooks。',
      'error.confirmation-required': '推送前需要先确认。',
      'error.file-not-staged': '这个文件已不在暂存区。',
      'error.network-failed': '无法连接远端。',
      'error.bad-upstream': '这个分支的上游设置无效。请检查 branch.<name>.remote 和 branch.<name>.merge。',
      'error.not-staged': '这个文件没有可取消暂存的改动。',
      'error.nothing-to-stage': '这些文件没有可暂存的改动。',
      'error.unmerged-files': '请先解决冲突文件，再逐个标记为已解决。',
      'error.operation-in-progress': '全部取消暂存前，请先完成或中止进行中的 merge、rebase 或 cherry-pick。',
      'error.plan-changed': '打开确认对话框后，仓库发生了变化。请重新检查后再试。',
      'error.action-busy': '另一个 Git 操作还在进行中。请等它完成后再试。',
      'error.checkout-needs-confirm': '工作区有未提交的改动。请重新检查并确认切换。',

      'tab.label': '仓库视图',
      'tab.history': '历史',
      'tab.changes': '改动',
      'tab.auth': '签名与认证',

      'branch.label': '当前分支',
      'branch.detached': '分离 HEAD',
      'branch.unborn': '还没有 commit',
      'branch.upstream': '上游分支',

      'refs.newBranch': '新分支',
      'refs.newBranchTitle': '建立新分支',
      'refs.newBranchAt': '从 {short} 建立新分支',
      'refs.newBranchPlaceholder': '分支名称',
      'refs.create': '建立并切换',
      'refs.creating': '建立中…',
      'refs.branchCreated': '已建立并切换到 {branch}。',
      'refs.branchSwitched': '已切换到 {branch}。',
      'refs.branchFromCommit': '从这个 commit 建立新分支',
      'refs.switch': '切换',
      'refs.switchTo': '切换到 {branch}',
      'refs.switchConfirmTitle': '切换分支？',
      'refs.switchConfirmBody': '从 {from} 切换到 {to}？工作区有未提交的改动（{count} 个变更文件）。不冲突时 Git 会保留它们。',
      'refs.switchConfirm': '切换分支',
      'refs.newBranchCarryDirty': '不冲突时，未提交的改动会一起带到新分支。',
      'refs.actionFailed': '无法更新分支。',

      'sync.label': '同步',
      'sync.fetch': 'Fetch',
      'sync.pull': 'Pull',
      'sync.push': 'Push',
      'sync.fetching': 'Fetch 中…',
      'sync.pulling': 'Pull 中…',
      'sync.pushing': 'Push 中…',
      'sync.fetchTitle': '取得远端更新',
      'sync.pullTitle': '只允许快进的 Pull',
      'sync.pushTitle': 'Push 到上游（会先确认）',
      'sync.noRemote': '没有设置 remote。',
      'sync.noUpstream': '当前分支没有上游分支。',
      'sync.detached': '请先切换到本地分支再同步。',
      'sync.fetchDone': '已取得远端更新。',
      'sync.pullDone': '已从 {upstream} Pull 完成。',
      'sync.pushDone': '已向 {upstream} Push 完成。',
      'sync.confirmPushTitle': 'Push 到远端？',
      'sync.confirmPushOne': '这会把 1 个 commit 从 {branch} 送到 {upstream}，其他人将能看到它。Git 工作台永不强制推送。',
      'sync.confirmPushBody': '这会把 {count} 个 commit 从 {branch} 送到 {upstream}，其他人将能看到它们。Git 工作台永不强制推送。',
      'sync.confirmPushUpToDate': '目前看起来没有领先的 commit。这会确认 {upstream} 与 {branch} 一致。Git 工作台永不强制推送。',
      'sync.confirmPush': 'Push 到远端',
      'sync.ahead': '{count} 个待推',
      'sync.behind': '{count} 个待拉',

      'history.list': 'COMMITS',
      'history.noSubject': '（无标题）',
      'history.empty': '还没有 commit',
      'history.emptyHint': '这个分支还没有 commit。到「改动」暂存文件并建立第一个 commit。',
      'history.detail': 'commit 详情',
      'history.loading': '正在加载 commit…',
      'history.detailError': '加载这个 commit 失败。',
      'history.filesChanged': '更改了 {count} 个文件',
      'history.oneFileChanged': '更改了 1 个文件',
      'history.files': '文件',
      'history.noFiles': '这个 commit 没有记录文件更改。',
      'history.parents': '父 commit',
      'history.signatureVerification': '签名验证',
      'history.signer': '签署者',
      'history.fingerprint': '密钥指纹',
      'history.verificationOutput': '验证输出',
      'history.unsignedNote': '这个 commit 没有签名。Git 工作台只显示签名状态，不会自行加上签名。',
      'history.signatureUnknownNote': '无法验证这个 commit 的签名。',
      'history.patchLoading': '正在加载 patch…',
      'history.patchError': '加载 patch 失败。',
      'history.patchHint': '点击上面的文件查看 patch。',
      'history.patchEmpty': '这个 commit 中没有该文件的 patch。',
      'history.truncated': 'patch 已被截断。',
      'history.showingNewest': '只显示最新的 {shown} 个，共 {total} 个 commit。',

      'sig.G': '已验签',
      'sig.U': '已签名 · 密钥未知',
      'sig.X': '已签名 · 已过期',
      'sig.Y': '已签名 · 密钥已过期',
      'sig.R': '已签名 · 密钥已撤销',
      'sig.E': '已签名 · 找不到密钥',
      'sig.B': '签名无效',
      'sig.N': '未签名',
      'sig.?': '签名状态未知',

      'changes.counts.modified': '未暂存',
      'changes.counts.staged': '已暂存',
      'changes.counts.untracked': '未追踪',
      'changes.counts.conflicts': '冲突',
      'changes.list': '工作区文件',
      'changes.empty': '工作区是干净的',
      'changes.emptyHint': '这个 Session 的目录没有已暂存、未暂存或未追踪的改动。',
      'changes.detail': '文件 diff',
      'changes.loading': '正在加载 diff…',
      'changes.error': '加载 diff 失败。',
      'changes.noDiff': '这个文件没有可显示的文字 diff。',
      'changes.stage.staged': '已暂存',
      'changes.stage.unstaged': '未暂存',
      'changes.stage.untracked': '未追踪',
      'changes.stage.conflict': '冲突',
      'changes.binary': '二进制文件，不显示文字 diff。',
      'changes.truncated': 'diff 已被截断。',
      'changes.truncatedList': '只显示前 {shown} 个，共 {total} 个更改文件。',
      'changes.selectHint': '选择一个文件查看 diff。',
      'changes.stagedGroup': '已暂存',
      'changes.workingGroup': '改动',
      'changes.stage': '暂存',
      'changes.unstage': '取消暂存',
      'changes.stageAll': '全部暂存',
      'changes.unstageAll': '全部取消暂存',
      'changes.stageFile': '暂存 {path}',
      'changes.unstageFile': '取消暂存 {path}',
      'changes.resolve': '标记为已解决',
      'changes.resolveFile': '将 {path} 标记为已解决',
      'changes.actionFailed': '无法更新暂存区。',
      'changes.conflictBulkHint': '冲突文件需要逐个解决；批量暂存与取消暂存已暂停。',

      'commit.region': '建立 commit',
      'commit.title': 'Commit 已暂存的改动',
      'commit.summary': '摘要',
      'commit.summaryPlaceholder': '必填：改了什么？',
      'commit.description': '说明',
      'commit.descriptionPlaceholder': '可选：为什么改，以及需要记住的事',
      'commit.amend': '修订上一个 commit',
      'commit.amendHint': '覆盖上一个 commit，而不是建立新的。',
      'commit.amendButton': '修订 commit',
      'commit.button': 'Commit {count} 个文件',
      'commit.buttonOne': 'Commit 1 个文件',
      'commit.buttonZero': 'Commit',
      'commit.noStaged': '暂存部分改动后才能 Commit。',
      'commit.cleanHint': '工作区是干净的，没有可 commit 的内容。',
      'commit.conflictsHint': '请先解决下方的冲突，再 commit。',
      'commit.needSummary': '填写摘要后才能 Commit。',
      'commit.keyboardHint': 'Ctrl+Enter（Mac 为 ⌘+Enter）即可 commit。',
      'commit.success': '已建立 commit {shortHash}。',
      'commit.amendSuccess': '已修订 commit {shortHash}。',
      'commit.failed': '无法建立 commit。',
      'commit.working': '正在 commit…',

      'file.state.added': '已添加',
      'file.state.modified': '已修改',
      'file.state.deleted': '已删除',
      'file.state.renamed': '已重命名',
      'file.state.copied': '已复制',
      'file.state.typechanged': '类型已更改',
      'file.state.untracked': '未追踪',
      'file.state.conflict': '冲突',

      'auth.lede': '这个页面涵盖两件事：Git 的登录凭据，以及 commit 的签名验证。它只显示状态，不会读取密钥内容。',
      'auth.credentials': '登录凭据',
      'auth.secretsBadge': '不显示密钥',
      'auth.credentialTitle': 'Git 向谁拿凭据？',
      'auth.credentialBody': 'HTTPS 帐密由 Git 的 credential helper 或 OS keychain 管理，不会存在 repo 里。',
      'auth.helpers': 'credential.helper',
      'auth.helpersEmpty': '没有设置 credential helper。',
      'auth.helpersUnknown': '无法读取 credential helper 设置。',
      'auth.remoteLabel': '远程主机',
      'auth.remotesEmpty': '没有设置 remote。',
      'auth.remotesUnknown': '无法读取 remote 设置。',
      'auth.secretNote': 'Git 工作台不会读取凭据存储区，也不会显示 token 或私钥。',
      'auth.signing': 'COMMIT 签名',
      'auth.signingTitle': '最近 commit 的签名状态',
      'auth.signingBody': '签名用 gpg／ssh／x509 验证；信任来自密钥环或 allowed signers。',
      'auth.signedCount': '{signed} / {total} 已签名',
      'auth.noCommits': '还没有 commit。',
      'auth.recent': '最近 commit',
      'auth.policy': '签名设置',
      'auth.commitGpgSign': 'commit.gpgsign',
      'auth.gpgFormat': 'gpg.format',
      'auth.signingKey': 'user.signingkey',
      'auth.allowedSigners': 'gpg.ssh.allowedSignersFile',
      'auth.on': '开启',
      'auth.off': '关闭',
      'auth.unset': '未设置',
      'auth.set': '已设置',
      'auth.notSet': '未设置',
      'auth.safetyCallout': '本机操作与同步只会对这个仓库使用 Git 命令；同步也只会连接这个仓库设置的远端。不会读取或显示凭据内容、token 或私钥；push 一定会先确认，而且永不强制推送。',
      'auth.unknownValue': '未知',

      'footer.safety': 'Git 工作台只操作这个 Session 的仓库；同步只连接这个仓库设置的远端。不强制推送、不重置工作区、不丢弃改动；push 一定会先确认。',

      'time.justNow': '刚刚',
      'time.minutesAgo': '{n} 分钟前',
      'time.hoursAgo': '{n} 小时前',
      'time.daysAgo': '{n} 天前',
      'time.monthsAgo': '{n} 个月前',
      'time.yearsAgo': '{n} 年前',

      'diff.label': '文件 diff',
      'scope.system': '系统设置',
      'scope.global': '全局设置',
      'scope.local': '仓库设置',
      'scope.worktree': '工作树设置',
      'scope.command': '命令行设置',
      'scope.unknown': '设置',
    }

    const zhHant = {
      'nav.label': 'Git 工作台',
      'eyebrow': 'GIT 工作台',
      'title': 'Git 工作台',
      'subtitle': '沿用這個 Session 的工作目錄，不需要另外開啟專案。',
      'project.workspace': '工作區',
      'refs.title': '分支與標籤',
      'refs.branches': '分支',
      'refs.remotes': '遠端分支',
      'refs.tags': '標籤',
      'refs.emptyBranches': '沒有本機分支',
      'refs.emptyRemotes': '沒有遠端分支',
      'refs.emptyTags': '沒有標籤',
      'refs.truncated': '只顯示前 {shown} 個，共 {total} 個分支／標籤。',
      'refs.hint': '選擇一項可跳到它指向的 commit；按「切換」可切換到該本機分支。',
      'history.graphLabel': '提交圖',
      'refresh': '重新整理 Git 資料',
      'loading': '正在讀取儲存庫…',
      'retry': '重試',
      'action.cancel': '取消',
      'action.dismiss': '關閉',
      'action.working': '處理中…',

      'noSession.title': '尚未選擇 Session',
      'noSession.body': 'Git 工作台會讀取目前 Session 的工作目錄。',
      'noSession.hint': '在左側欄選擇一個對話，再開啟 Git 工作台。',

      'notGit.title': '這個 Session 不在 Git 儲存庫裡',
      'notGit.body': '工作目錄中找不到 .git。Git 工作台只處理這個目錄，不會幫你開啟、clone 或切換專案。',
      'notGit.showPath': '查看工作目錄',
      'notGit.hidePath': '隱藏工作目錄',
      'path.label': '工作目錄',

      'error.title': '讀不到 Git 資料',
      'error.body': '這個 Session 的 Git 查詢失敗了。',
      'error.details': '詳細資料',
      'error.unknown': '未知錯誤',
      'error.network': '連不到 DSH Host。',
      'error.session-not-found': '無法解析目前的 Session。',
      'error.git-not-found': '找不到 git，或 DSH Host 的 PATH 中沒有 git。',
      'error.timeout': 'Git 回應逾時。',
      'error.output-too-large': 'Git 的輸出太大，這個面板無法處理。',
      'error.git-failed': 'Git 回傳了錯誤。',
      'error.cwd-unavailable': '這個 Session 的工作目錄無法使用。',
      'error.bad-input': '請求內容不完整。',
      'error.bad-path': '檔案路徑無效。',
      'error.not-git': '這個 Session 不在 Git 工作樹中。',
      'error.commit-not-found': '找不到這個 commit。',
      'error.file-not-changed': '這個檔案已不在工作區改動中。',
      'error.internal': '內部錯誤。',
      'error.forbidden-origin': '已拒絕跨站請求。',
      'error.unsupported-media-type': '請求格式不正確。',
      'error.bad-json': '請求內容不是有效的 JSON。',
      'error.method-not-allowed': '不支援這個請求方法。',
      'error.request-too-large': '請求太大。',
      'error.nothing-to-commit': '沒有已暫存的改動可以 commit。',
      'error.identity-missing': 'Git 還沒有作者身分。請先設定 user.name 和 user.email，再試一次。',
      'error.branch-exists': '已經有同名分支。',
      'error.branch-not-found': '這個本機分支已不存在。',
      'error.invalid-branch': '這不是有效的分支名稱。',
      'error.dirty-worktree': '未提交的改動會被覆蓋，所以 Git 拒絕了操作。請先在 Git 工作台以外 commit 或 stash。',
      'error.no-upstream': '目前分支沒有上游分支。請先用 git branch --set-upstream-to 設定。',
      'error.no-remote': '這個儲存庫沒有設定 Git remote。',
      'error.detached-head': 'HEAD 處於分離狀態。請先切回本機分支。',
      'error.not-fast-forward': '這個分支無法快進。請先在 Git 工作台以外 rebase 或 merge，然後再 pull。',
      'error.push-rejected': '遠端拒絕了這次 push。請先 fetch 並檢查上游分支，或檢查分支權限與 hooks。',
      'error.confirmation-required': '推送前需要先確認。',
      'error.file-not-staged': '這個檔案已不在暫存區。',
      'error.network-failed': '連不到遠端。',
      'error.bad-upstream': '這個分支的上游設定無效。請檢查 branch.<name>.remote 和 branch.<name>.merge。',
      'error.not-staged': '這個檔案沒有可取消暫存的改動。',
      'error.nothing-to-stage': '這些檔案沒有可暫存的改動。',
      'error.unmerged-files': '請先解決衝突檔案，再逐個標記為已解決。',
      'error.operation-in-progress': '全部取消暫存前，請先完成或中止進行中的 merge、rebase 或 cherry-pick。',
      'error.plan-changed': '開啟確認對話框後，儲存庫發生了變化。請重新檢查後再試。',
      'error.action-busy': '另一個 Git 操作還在進行中。請等它完成後再試。',
      'error.checkout-needs-confirm': '工作區有未提交的改動。請重新檢查並確認切換。',

      'tab.label': '儲存庫檢視',
      'tab.history': '歷史',
      'tab.changes': '改動',
      'tab.auth': '簽章與認證',

      'branch.label': '目前分支',
      'branch.detached': '分離 HEAD',
      'branch.unborn': '還沒有 commit',
      'branch.upstream': '上游分支',

      'refs.newBranch': '新分支',
      'refs.newBranchTitle': '建立新分支',
      'refs.newBranchAt': '從 {short} 建立新分支',
      'refs.newBranchPlaceholder': '分支名稱',
      'refs.create': '建立並切換',
      'refs.creating': '建立中…',
      'refs.branchCreated': '已建立並切換到 {branch}。',
      'refs.branchSwitched': '已切換到 {branch}。',
      'refs.branchFromCommit': '從這個 commit 建立新分支',
      'refs.switch': '切換',
      'refs.switchTo': '切換到 {branch}',
      'refs.switchConfirmTitle': '切換分支？',
      'refs.switchConfirmBody': '從 {from} 切換到 {to}？工作區有未提交的改動（{count} 個變更檔案）。不衝突時 Git 會保留它們。',
      'refs.switchConfirm': '切換分支',
      'refs.newBranchCarryDirty': '不衝突時，未提交的改動會一起帶到新分支。',
      'refs.actionFailed': '無法更新分支。',

      'sync.label': '同步',
      'sync.fetch': 'Fetch',
      'sync.pull': 'Pull',
      'sync.push': 'Push',
      'sync.fetching': 'Fetch 中…',
      'sync.pulling': 'Pull 中…',
      'sync.pushing': 'Push 中…',
      'sync.fetchTitle': '取得遠端更新',
      'sync.pullTitle': '只允許快進的 Pull',
      'sync.pushTitle': 'Push 到上游（會先確認）',
      'sync.noRemote': '沒有設定 remote。',
      'sync.noUpstream': '目前分支沒有上游分支。',
      'sync.detached': '請先切換到本機分支再同步。',
      'sync.fetchDone': '已取得遠端更新。',
      'sync.pullDone': '已從 {upstream} Pull 完成。',
      'sync.pushDone': '已向 {upstream} Push 完成。',
      'sync.confirmPushTitle': 'Push 到遠端？',
      'sync.confirmPushOne': '這會把 1 個 commit 從 {branch} 送到 {upstream}，其他人將能看到它。Git 工作台永不強制推送。',
      'sync.confirmPushBody': '這會把 {count} 個 commit 從 {branch} 送到 {upstream}，其他人將能看到它們。Git 工作台永不強制推送。',
      'sync.confirmPushUpToDate': '目前看起來沒有領先的 commit。這會確認 {upstream} 與 {branch} 一致。Git 工作台永不強制推送。',
      'sync.confirmPush': 'Push 到遠端',
      'sync.ahead': '{count} 個待推',
      'sync.behind': '{count} 個待拉',

      'history.list': 'COMMITS',
      'history.noSubject': '（沒有標題）',
      'history.empty': '還沒有 commit',
      'history.emptyHint': '這個分支還沒有 commit。到「改動」暫存檔案並建立第一個 commit。',
      'history.detail': 'commit 詳情',
      'history.loading': '正在載入 commit…',
      'history.detailError': '載入這個 commit 失敗。',
      'history.filesChanged': '變更了 {count} 個檔案',
      'history.oneFileChanged': '變更了 1 個檔案',
      'history.files': '檔案',
      'history.noFiles': '這個 commit 沒有記錄檔案變更。',
      'history.parents': '父 commit',
      'history.signatureVerification': '簽章驗證',
      'history.signer': '簽署者',
      'history.fingerprint': '金鑰指紋',
      'history.verificationOutput': '驗證輸出',
      'history.unsignedNote': '這個 commit 沒有簽章。Git 工作台只顯示簽章狀態，不會自行加上簽章。',
      'history.signatureUnknownNote': '無法驗證這個 commit 的簽章。',
      'history.patchLoading': '正在載入 patch…',
      'history.patchError': '載入 patch 失敗。',
      'history.patchHint': '點選上面的檔案查看 patch。',
      'history.patchEmpty': '這個 commit 中沒有這個檔案的 patch。',
      'history.truncated': 'patch 已被截斷。',
      'history.showingNewest': '只顯示最新的 {shown} 個，共 {total} 個 commit。',

      'sig.G': '已驗簽',
      'sig.U': '已簽章 · 金鑰未知',
      'sig.X': '已簽章 · 已過期',
      'sig.Y': '已簽章 · 金鑰過期',
      'sig.R': '已簽章 · 金鑰已撤銷',
      'sig.E': '已簽章 · 找不到金鑰',
      'sig.B': '簽章無效',
      'sig.N': '未簽章',
      'sig.?': '簽章狀態未知',

      'changes.counts.modified': '未暫存',
      'changes.counts.staged': '已暫存',
      'changes.counts.untracked': '未追蹤',
      'changes.counts.conflicts': '衝突',
      'changes.list': '工作區檔案',
      'changes.empty': '工作區是乾淨的',
      'changes.emptyHint': '這個 Session 的目錄沒有已暫存、未暫存或未追蹤的改動。',
      'changes.detail': '檔案 diff',
      'changes.loading': '正在載入 diff…',
      'changes.error': '載入 diff 失敗。',
      'changes.noDiff': '這個檔案沒有可顯示的文字 diff。',
      'changes.stage.staged': '已暫存',
      'changes.stage.unstaged': '未暫存',
      'changes.stage.untracked': '未追蹤',
      'changes.stage.conflict': '衝突',
      'changes.binary': '二進位檔案，不顯示文字 diff。',
      'changes.truncated': 'diff 已被截斷。',
      'changes.truncatedList': '只顯示前 {shown} 個，共 {total} 個變更檔案。',
      'changes.selectHint': '選一個檔案查看 diff。',
      'changes.stagedGroup': '已暫存',
      'changes.workingGroup': '改動',
      'changes.stage': '暫存',
      'changes.unstage': '取消暫存',
      'changes.stageAll': '全部暫存',
      'changes.unstageAll': '全部取消暫存',
      'changes.stageFile': '暫存 {path}',
      'changes.unstageFile': '取消暫存 {path}',
      'changes.resolve': '標記為已解決',
      'changes.resolveFile': '將 {path} 標記為已解決',
      'changes.actionFailed': '無法更新暫存區。',
      'changes.conflictBulkHint': '衝突檔案需要逐個解決；批次暫存與取消暫存已暫停。',

      'commit.region': '建立 commit',
      'commit.title': 'Commit 已暫存的改動',
      'commit.summary': '摘要',
      'commit.summaryPlaceholder': '必填：改了什麼？',
      'commit.description': '說明',
      'commit.descriptionPlaceholder': '可選：為什麼改，以及需要記住的事',
      'commit.amend': '修訂上一個 commit',
      'commit.amendHint': '覆蓋上一個 commit，而不是建立新的。',
      'commit.amendButton': '修訂 commit',
      'commit.button': 'Commit {count} 個檔案',
      'commit.buttonOne': 'Commit 1 個檔案',
      'commit.buttonZero': 'Commit',
      'commit.noStaged': '暫存部分改動後才能 Commit。',
      'commit.cleanHint': '工作區是乾淨的，沒有可 commit 的內容。',
      'commit.conflictsHint': '請先解決下方的衝突，再 commit。',
      'commit.needSummary': '填寫摘要後才能 Commit。',
      'commit.keyboardHint': 'Ctrl+Enter（Mac 為 ⌘+Enter）即可 commit。',
      'commit.success': '已建立 commit {shortHash}。',
      'commit.amendSuccess': '已修訂 commit {shortHash}。',
      'commit.failed': '無法建立 commit。',
      'commit.working': '正在 commit…',

      'file.state.added': '已新增',
      'file.state.modified': '已修改',
      'file.state.deleted': '已刪除',
      'file.state.renamed': '已重新命名',
      'file.state.copied': '已複製',
      'file.state.typechanged': '類型已變更',
      'file.state.untracked': '未追蹤',
      'file.state.conflict': '衝突',

      'auth.lede': '這個頁面涵蓋兩件事：Git 的登入憑證，以及 commit 的簽章驗證。它只顯示狀態，不會讀取金鑰內容。',
      'auth.credentials': '登入憑證',
      'auth.secretsBadge': '不顯示金鑰',
      'auth.credentialTitle': 'Git 向誰拿憑證？',
      'auth.credentialBody': 'HTTPS 帳密由 Git 的 credential helper 或 OS keychain 管理，不會存在 repo 裡。',
      'auth.helpers': 'credential.helper',
      'auth.helpersEmpty': '沒有設定 credential helper。',
      'auth.helpersUnknown': '無法讀取 credential helper 設定。',
      'auth.remoteLabel': '遠端主機',
      'auth.remotesEmpty': '沒有設定 remote。',
      'auth.remotesUnknown': '無法讀取 remote 設定。',
      'auth.secretNote': 'Git 工作台不會讀取憑證儲存區，也不會顯示 token 或私鑰。',
      'auth.signing': 'COMMIT 簽章',
      'auth.signingTitle': '最近 commit 的簽章狀態',
      'auth.signingBody': '簽章用 gpg／ssh／x509 驗證；信任來自金鑰圈或 allowed signers。',
      'auth.signedCount': '{signed} / {total} 已簽章',
      'auth.noCommits': '還沒有 commit。',
      'auth.recent': '最近 commit',
      'auth.policy': '簽章設定',
      'auth.commitGpgSign': 'commit.gpgsign',
      'auth.gpgFormat': 'gpg.format',
      'auth.signingKey': 'user.signingkey',
      'auth.allowedSigners': 'gpg.ssh.allowedSignersFile',
      'auth.on': '開啟',
      'auth.off': '關閉',
      'auth.unset': '未設定',
      'auth.set': '已設定',
      'auth.notSet': '未設定',
      'auth.safetyCallout': '本機操作與同步只會對這個儲存庫使用 Git 指令；同步也只會連線到這個儲存庫設定的遠端。不會讀取或顯示憑證內容、token 或私鑰；push 一定會先確認，而且永不強制推送。',
      'auth.unknownValue': '未知',

      'footer.safety': 'Git 工作台只操作這個 Session 的儲存庫；同步只連線到這個儲存庫設定的遠端。不強制推送、不重置工作區、不丟棄改動；push 一定會先確認。',

      'time.justNow': '剛剛',
      'time.minutesAgo': '{n} 分鐘前',
      'time.hoursAgo': '{n} 小時前',
      'time.daysAgo': '{n} 天前',
      'time.monthsAgo': '{n} 個月前',
      'time.yearsAgo': '{n} 年前',

      'diff.label': '檔案 diff',
      'scope.system': '系統設定',
      'scope.global': '全域設定',
      'scope.local': '儲存庫設定',
      'scope.worktree': '工作樹設定',
      'scope.command': '命令列設定',
      'scope.unknown': '設定',
    }

    const DICTS = {
      en,
      zh: zhHans,
      'zh-CN': zhHans,
      'zh-Hans': zhHans,
      'zh-TW': zhHant,
      'zh-HK': zhHant,
      'zh-Hant': zhHant,
    }

    /* ------------------------------ helpers ------------------------------ */

    const ERROR_CODES = new Set([
      'network', 'session-not-found', 'git-not-found', 'timeout', 'output-too-large',
      'git-failed', 'cwd-unavailable', 'bad-input', 'bad-path', 'not-git',
      'commit-not-found', 'file-not-changed', 'internal', 'forbidden-origin',
      'unsupported-media-type', 'bad-json', 'method-not-allowed', 'request-too-large',
      'nothing-to-commit', 'identity-missing', 'branch-exists', 'branch-not-found',
      'invalid-branch', 'dirty-worktree', 'no-upstream', 'no-remote', 'detached-head',
      'not-fast-forward', 'push-rejected', 'confirmation-required', 'file-not-staged',
      'network-failed', 'bad-upstream', 'not-staged', 'nothing-to-stage', 'unmerged-files',
      'operation-in-progress', 'plan-changed',
      'action-busy',
      'checkout-needs-confirm',
    ])

    function cx() {
      return Array.prototype.filter.call(arguments, Boolean).join(' ')
    }

    function mainSessionIdOf(state) {
      if (state === null || state === undefined || state.byId === null || typeof state.byId !== 'object') return undefined
      const ids = Array.isArray(state.ids) ? state.ids : Object.keys(state.byId)
      for (const id of ids) {
        const row = state.byId[id]
        if (row !== undefined && row !== null && row.retainedBy !== undefined
          && (row.retainedBy.mainView ?? 0) > 0) return row.id ?? id
      }
      return undefined
    }

    function workspaceOfSession(state, sessionId) {
      if (sessionId === undefined || sessionId === null) return undefined
      if (state === null || state === undefined || !Array.isArray(state.items)) return undefined
      return state.items.find((workspace) => Array.isArray(workspace.sessionIds)
        && workspace.sessionIds.includes(sessionId))
    }

    function prettyPath(path) {
      if (typeof path !== 'string' || path === '') return ''
      return path
        .replace(/^\/(?:Users|home)\/[^/]+/, '~')
        .replace(/^[A-Za-z]:\\Users\\[^\\]+/i, '%USERPROFILE%')
    }

    function codeOfError(error) {
      return error !== null && typeof error === 'object' && typeof error.code === 'string'
        ? error.code
        : 'internal'
    }

    function errorText(t, code) {
      return ERROR_CODES.has(code) ? t('error.' + code) : t('error.unknown')
    }

    function actionErrorOf(error) {
      return { code: codeOfError(error), message: String(error?.message ?? error ?? '') }
    }

    function groupChanges(files) {
      const staged = []
      const working = []
      for (const file of Array.isArray(files) ? files : []) {
        if (file.staged) staged.push(file)
        if (file.untracked || file.conflict || file.unstaged) working.push(file)
      }
      return { staged, working }
    }

    function isStageableFile(file) {
      return Boolean(file && (file.untracked || file.conflict || file.unstaged))
    }

    function buildCommitMessage(summary, description) {
      const first = String(summary ?? '').trim()
      const rest = String(description ?? '').trim()
      if (first === '') return ''
      return rest === '' ? first : first + '\n\n' + rest
    }

    function commitButtonKey(stagedCount, amend, headExists) {
      if (amend && headExists) return 'commit.amendButton'
      if (stagedCount === 1) return 'commit.buttonOne'
      if (stagedCount === 0) return 'commit.buttonZero'
      return 'commit.button'
    }

    function branchNameOf(t, head) {
      if (head === null || head === undefined) return t('branch.unborn')
      if (head.detached) return t('branch.detached')
      return head.branch ?? t('branch.unborn')
    }

    function signatureTone(status) {
      if (status === 'G') return 'ok'
      if (status === 'B' || status === 'R') return 'bad'
      if (status === 'N' || status === '?' || !status) return 'muted'
      return 'warn'
    }

    function timeAgo(seconds, nowSeconds, t) {
      if (!seconds) return ''
      const delta = Math.max(0, Math.floor(nowSeconds) - seconds)
      if (delta < 60) return t('time.justNow')
      if (delta < 3600) return t('time.minutesAgo', { n: Math.floor(delta / 60) })
      if (delta < 86400) return t('time.hoursAgo', { n: Math.floor(delta / 3600) })
      if (delta < 2592000) return t('time.daysAgo', { n: Math.floor(delta / 86400) })
      if (delta < 31536000) return t('time.monthsAgo', { n: Math.floor(delta / 2592000) })
      return t('time.yearsAgo', { n: Math.floor(delta / 31536000) })
    }

    function formatDate(seconds) {
      if (!seconds) return ''
      try {
        return new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
      } catch {
        return new Date(seconds * 1000).toLocaleString()
      }
    }

    function classifyDiffLine(line) {
      if (line.startsWith('diff --git') || line.startsWith('index ')
        || line.startsWith('new file mode') || line.startsWith('deleted file mode')
        || line.startsWith('old mode') || line.startsWith('new mode')
        || line.startsWith('similarity index') || line.startsWith('dissimilarity index')
        || line.startsWith('rename from') || line.startsWith('rename to')
        || line.startsWith('copy from') || line.startsWith('copy to')
        || line.startsWith('\\')) return 'meta'
      if (line.startsWith('--- ') || line.startsWith('+++ ')) return 'file'
      if (line.startsWith('@@')) return 'hunk'
      if (line.startsWith('+')) return 'add'
      if (line.startsWith('-')) return 'del'
      return 'ctx'
    }

    function parseDiffLines(text) {
      const lines = String(text ?? '').split('\n')
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      return lines.map((line) => ({ kind: classifyDiffLine(line), text: line }))
    }

    function fileStateOf(file) {
      if (file.untracked) return { letter: 'U', tone: 'info', key: 'untracked' }
      if (file.conflict) return { letter: '!', tone: 'bad', key: 'conflict' }
      const code = file.staged ? file.x : file.y
      switch (code) {
        case 'A': return { letter: 'A', tone: 'ok', key: 'added' }
        case 'D': return { letter: 'D', tone: 'bad', key: 'deleted' }
        case 'R': return { letter: 'R', tone: 'info', key: 'renamed' }
        case 'C': return { letter: 'C', tone: 'info', key: 'copied' }
        case 'T': return { letter: 'T', tone: 'warn', key: 'typechanged' }
        case 'M': return { letter: 'M', tone: 'warn', key: 'modified' }
        default: return { letter: code || '?', tone: 'muted', key: 'modified' }
      }
    }

    function commitStateOf(file) {
      switch (file.status) {
        case 'A': return { letter: 'A', tone: 'ok', key: 'added' }
        case 'D': return { letter: 'D', tone: 'bad', key: 'deleted' }
        case 'R': return { letter: 'R', tone: 'info', key: 'renamed' }
        case 'C': return { letter: 'C', tone: 'info', key: 'copied' }
        case 'T': return { letter: 'T', tone: 'warn', key: 'typechanged' }
        case 'M': return { letter: 'M', tone: 'warn', key: 'modified' }
        default: return { letter: file.status || '?', tone: 'muted', key: 'modified' }
      }
    }

    function withCode(error, code) {
      try {
        error.code = code
      } catch {
        // A frozen error still surfaces through its message.
      }
      return error
    }

    async function rpcRequest(payload, signal) {
      let response
      try {
        response = await fetch(RPC_PATH, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal,
        })
      } catch (error) {
        if (error !== null && error !== undefined && error.name === 'AbortError') throw error
        throw withCode(new Error(String(error?.message ?? error)), 'network')
      }

      let body = null
      try {
        body = await response.json()
      } catch {
        throw withCode(new Error('HTTP ' + String(response.status)), 'bad-json')
      }

      if (!response.ok) {
        const code = body !== null && typeof body === 'object' && body.error !== undefined
          ? body.error.code
          : 'internal'
        const message = body !== null && typeof body === 'object' && body.error !== undefined
          ? body.error.message
          : 'HTTP ' + String(response.status)
        throw withCode(new Error(String(message)), code)
      }
      if (body === null || typeof body !== 'object' || body.ok !== true) {
        const code = body !== null && typeof body === 'object' && body.error !== undefined ? body.error.code : 'internal'
        const message = body !== null && typeof body === 'object' && body.error !== undefined ? body.error.message : 'Request failed'
        throw withCode(new Error(String(message)), code)
      }
      return body.value
    }

    /* ------------------------------ icons ------------------------------ */

    function BranchGlyph({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 6, cy: 5, r: 2.1 }),
      h('circle', { cx: 6, cy: 19, r: 2.1 }),
      h('circle', { cx: 18, cy: 9, r: 2.1 }),
      h('path', { d: 'M6 7.1v9.8' }),
      h('path', { d: 'M18 11.1c0 4.3-3.6 5.8-7.5 6.3' }))
    }

    function RefreshGlyph({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M20 12a8 8 0 1 1-2.6-5.86' }),
      h('path', { d: 'M20 4v4.4h-4.4' }))
    }

    function NoRepoGlyph({ size = 26 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4z' }),
      h('path', { d: 'M5 17a2 2 0 0 1 2-2h11' }),
      h('path', { d: 'M3 3l18 18' }))
    }

    function ErrorGlyph({ size = 26 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 12, cy: 12, r: 9 }),
      h('path', { d: 'M12 7.5v5.4' }),
      h('path', { d: 'M12 16.3v.2' }))
    }

    function SessionGlyph({ size = 26 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H11l-4.5 3.5V16A2.5 2.5 0 0 1 5 13.5v-7z' }),
      h('path', { d: 'M9 8.5h6' }),
      h('path', { d: 'M9 11.5h4' }))
    }

    function GitWorkbenchIcon({ size = 18 }) {
      const edge = Number.isFinite(size) && size > 0 ? size : 18
      return h('svg', {
        width: edge, height: edge, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('line', { x1: 6, y1: 3, x2: 6, y2: 15 }),
      h('circle', { cx: 18, cy: 6, r: 3 }),
      h('circle', { cx: 6, cy: 18, r: 3 }),
      h('path', { d: 'M18 9a9 9 0 0 1-9 9' }))
    }

    /* ------------------------------ small views ------------------------------ */

    function SignatureBadge({ t, status }) {
      return h('span', { className: 'gst-badge gst-tone-' + signatureTone(status) }, t('sig.' + status))
    }

    function FileBadge({ t, state }) {
      return h('span', {
        className: 'gst-fileBadge gst-tone-' + state.tone,
        title: t('file.state.' + state.key),
        role: 'img',
        'aria-label': t('file.state.' + state.key),
      }, state.letter)
    }

    function DiffLines({ t, text }) {
      const lines = useMemo(() => parseDiffLines(text), [text])
      return h('div', {
        className: 'gst-diff', role: 'group', 'aria-label': t('diff.label'), tabIndex: 0,
      }, lines.map((line, index) => h('div', {
        key: index,
        className: 'gst-diffLine gst-diff-' + line.kind,
      }, line.text === '' ? ' ' : line.text)))
    }

    function DiffBlock({ t, text, truncated, binary }) {
      if (binary) {
        return h('p', { className: 'gst-muted gst-diffNotice' }, t('changes.binary'))
      }
      return h(React.Fragment, null,
        h(DiffLines, { t, text }),
        truncated ? h('p', { className: 'gst-hint gst-diffNotice' }, t('changes.truncated')) : null)
    }

    function LoadingLine({ t, label }) {
      return h('div', { className: 'gst-loading', role: 'status' },
        h('span', { className: 'gst-spinner', 'aria-hidden': 'true' }),
        h('span', null, label ?? t('loading')))
    }

    function ActionError({ t, message, error, onDismiss }) {
      if (error === null || error === undefined) return null
      return h('div', { className: 'gst-actionError', role: 'alert' },
        h('div', { className: 'gst-actionErrorBody' },
          h('p', { className: 'gst-errorTitle' }, message ?? t('error.title')),
          h('p', { className: 'gst-actionErrorText' }, errorText(t, error.code)),
          error.message !== undefined && error.message !== ''
            ? h('details', { className: 'gst-errorDetails' },
              h('summary', null, t('error.details')),
              h('code', { className: 'gst-errorRaw' }, error.message))
            : null),
        onDismiss !== undefined
          ? h('button', {
            type: 'button',
            className: 'gst-iconBtn gst-iconBtnSmall',
            onClick: onDismiss,
            'aria-label': t('action.dismiss'),
            title: t('action.dismiss'),
          }, '×')
          : null)
    }

    function FeedbackBanner({ t, feedback, onDismiss }) {
      if (feedback === null || feedback === undefined) return null
      const isError = feedback.tone === 'error'
      const message = isError ? errorText(t, feedback.code) : t(feedback.key, feedback.params)
      return h('div', {
        className: cx('gst-feedback', isError ? 'gst-feedbackError' : 'gst-feedbackOk'),
        role: isError ? 'alert' : 'status',
      },
      h('div', { className: 'gst-feedbackBody' },
        h('span', { className: 'gst-feedbackText' }, message),
        isError && feedback.raw !== undefined && feedback.raw !== ''
          ? h('details', { className: 'gst-errorDetails' },
            h('summary', null, t('error.details')),
            h('code', { className: 'gst-errorRaw' }, feedback.raw))
          : null),
      h('button', {
        type: 'button',
        className: 'gst-iconBtn gst-iconBtnSmall',
        onClick: onDismiss,
        'aria-label': t('action.dismiss'),
        title: t('action.dismiss'),
      }, '×'))
    }

    let confirmDialogSeq = 0

    function ConfirmDialog({ t, title, body, confirmLabel, busyLabel, busy, onConfirm, onCancel }) {
      const dialogRef = useRef(null)
      const idRef = useRef(null)
      const restoreRef = useRef(null)
      if (idRef.current === null) {
        confirmDialogSeq += 1
        idRef.current = 'gst-confirm-' + String(confirmDialogSeq)
      }
      const titleId = idRef.current + '-title'
      const bodyId = idRef.current + '-body'

      useEffect(() => {
        if (typeof document !== 'undefined') restoreRef.current = document.activeElement
        const node = dialogRef.current
        if (node !== null && typeof node.focus === 'function') node.focus()
        return () => {
          const previous = restoreRef.current
          if (previous !== null && previous !== undefined && previous.isConnected !== false
            && typeof previous.focus === 'function') {
            try {
              previous.focus()
            } catch {
              // The trigger is gone (for example after a branch switch).
            }
          }
        }
      }, [])

      useEffect(() => {
        if (typeof document === 'undefined') return undefined
        function onKeyDown(event) {
          if (event.key === 'Escape') {
            if (!busy) {
              event.preventDefault()
              onCancel()
            }
            return
          }
          if (event.key !== 'Tab') return
          const root = dialogRef.current
          if (root === null) return
          const focusable = Array.prototype.slice.call(root.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ))
          if (focusable.length === 0) {
            event.preventDefault()
            root.focus()
            return
          }
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [busy, onCancel])

      return h('div', {
        className: 'gst-modalBackdrop',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget && !busy) onCancel()
        },
      },
      h('div', {
        className: 'gst-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        'aria-describedby': bodyId,
        tabIndex: -1,
        ref: dialogRef,
      },
      h('h2', { id: titleId, className: 'gst-modalTitle' }, title),
      h('p', { id: bodyId, className: 'gst-modalBody' }, body),
      h('div', { className: 'gst-modalActions' },
        h('button', {
          type: 'button',
          className: 'gst-btn',
          onClick: onCancel,
          disabled: busy,
        }, t('action.cancel')),
        h('button', {
          type: 'button',
          className: 'gst-btn gst-btnPrimary',
          onClick: onConfirm,
          disabled: busy,
          'aria-busy': busy === true,
        }, busy ? (busyLabel ?? t('action.working')) : confirmLabel))))
    }

    function SyncActions({ t, sessionId, data, onChanged, onFeedback, claimMutation, releaseMutation }) {
      const [busy, setBusy] = useState(null)
      const [confirmPush, setConfirmPush] = useState(false)
      const head = data.head
      const upstream = data.upstream
      const remotes = data.auth !== null && data.auth !== undefined && Array.isArray(data.auth.remotes)
        ? data.auth.remotes
        : null
      const noRemote = remotes !== null && remotes.length === 0
      const detached = head !== null && head !== undefined && head.detached === true
      const hasUpstream = upstream !== null && upstream !== undefined
      const canFetch = !noRemote
      const canPull = !detached && hasUpstream && !noRemote
      const canPush = canPull

      function disabledTitle(action) {
        if (action === 'fetch' && !canFetch) return t('sync.noRemote')
        if (detached) return t('sync.detached')
        if (noRemote) return t('sync.noRemote')
        if (!hasUpstream) return t('sync.noUpstream')
        return t('sync.' + action + 'Title')
      }

      async function run(action) {
        if (busy !== null) return
        if (typeof claimMutation === 'function' && !claimMutation('sync')) {
          if (typeof onFeedback === 'function') onFeedback({ tone: 'error', code: 'action-busy', raw: '' })
          return
        }
        setBusy(action)
        try {
          const payload = action === 'push'
            ? {
                op: 'push',
                sessionId,
                confirm: true,
                branch: head?.branch ?? null,
                upstream: upstream?.name ?? null,
                head: head?.oid ?? null,
              }
            : { op: action, sessionId }
          const value = await rpcRequest(payload)
          setConfirmPush(false)
          if (typeof onFeedback === 'function') {
            const key = action === 'fetch' ? 'sync.fetchDone' : action === 'pull' ? 'sync.pullDone' : 'sync.pushDone'
            onFeedback({
              tone: 'ok',
              key,
              params: { upstream: value?.upstream ?? upstream?.name ?? '' },
            })
          }
          if (typeof onChanged === 'function') onChanged()
        } catch (error) {
          setConfirmPush(false)
          const code = codeOfError(error)
          if (typeof onFeedback === 'function') {
            onFeedback({ tone: 'error', code, raw: String(error?.message ?? error) })
          }
          if (code === 'plan-changed' && typeof onChanged === 'function') {
            onChanged()
          }
        } finally {
          if (typeof releaseMutation === 'function') releaseMutation('sync')
          setBusy(null)
        }
      }

      function button(action, label, title, enabled, countText, ariaCount) {
        const readable = ariaCount === '' ? label : label + ', ' + ariaCount
        return h('button', {
          type: 'button',
          className: cx('gst-btn gst-syncBtn', busy === action && 'is-busy'),
          title: enabled ? title : disabledTitle(action),
          'aria-label': readable,
          'aria-busy': busy === action,
          disabled: busy !== null || !enabled,
          onClick: () => {
            if (action === 'push') setConfirmPush(true)
            else void run(action)
          },
        },
        busy === action ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' }) : null,
        h('span', null, busy === action ? t('sync.' + action + 'ing') : label),
        countText !== ''
          ? h('span', { className: 'gst-syncCount', 'aria-hidden': 'true' }, countText)
          : null)
      }

      const behind = hasUpstream ? Number(upstream.behind) || 0 : 0
      const ahead = hasUpstream ? Number(upstream.ahead) || 0 : 0
      const count = ahead
      const branchLabel = branchNameOf(t, head)
      const upstreamLabel = hasUpstream ? upstream.name : ''
      let pushBody = t('sync.confirmPushUpToDate', { branch: branchLabel, upstream: upstreamLabel })
      if (count === 1) pushBody = t('sync.confirmPushOne', { branch: branchLabel, upstream: upstreamLabel })
      else if (count > 1) pushBody = t('sync.confirmPushBody', { count, branch: branchLabel, upstream: upstreamLabel })
      let syncHint = ''
      if (detached) syncHint = t('sync.detached')
      else if (noRemote) syncHint = t('sync.noRemote')
      else if (!hasUpstream) syncHint = t('sync.noUpstream')

      return h(React.Fragment, null,
        h('div', { className: 'gst-syncWrap' },
          h('div', { className: 'gst-syncGroup', role: 'group', 'aria-label': t('sync.label') },
            button('fetch', t('sync.fetch'), t('sync.fetchTitle'), canFetch, '', ''),
            button('pull', t('sync.pull'), t('sync.pullTitle'), canPull,
              behind > 0 ? '↓' + String(behind) : '', behind > 0 ? t('sync.behind', { count: behind }) : ''),
            button('push', t('sync.push'), t('sync.pushTitle'), canPush,
              ahead > 0 ? '↑' + String(ahead) : '', ahead > 0 ? t('sync.ahead', { count: ahead }) : '')),
          syncHint !== '' ? h('span', { className: 'gst-syncHint' }, syncHint) : null),
        confirmPush
          ? h(ConfirmDialog, {
            t,
            title: t('sync.confirmPushTitle'),
            body: pushBody,
            confirmLabel: t('sync.confirmPush'),
            busyLabel: t('sync.pushing'),
            busy: busy === 'push',
            onConfirm: () => { void run('push') },
            onCancel: () => { if (busy === null) setConfirmPush(false) },
          })
          : null)
    }

    /* ------------------------------ page header + tabs ------------------------------ */

    function PageHeader({
      t, sessionId, data, busy, canRefresh, onRefresh, onChanged, onFeedback, workspace,
      claimMutation, releaseMutation,
    }) {
      const ok = data !== null && data !== undefined && data.state === 'ok'
      const head = ok ? data.head : null
      const branchText = head === null ? null : branchNameOf(t, head)
      const projectTitle = (workspace && workspace.title) || (ok ? data.repo.name : null) || t('title')
      const projectPath = (ok && data.repo?.root) || (data && data.cwd) || (workspace && workspace.path) || ''
      return h('header', { className: 'gst-header' },
        h('div', { className: 'gst-heading' },
          h('div', { className: 'gst-eyebrow' }, t('eyebrow')),
          h('h1', { className: 'gst-title', title: projectTitle }, projectTitle),
          projectPath !== ''
            ? h('p', { className: 'gst-sub gst-projectLine' },
              h('span', { className: 'gst-projectBadge' }, t('project.workspace')),
              h('code', { className: 'gst-projectPath', title: projectPath }, prettyPath(projectPath)))
            : h('p', { className: 'gst-sub' }, t('subtitle'))),
        h('div', { className: 'gst-headTools' },
          ok ? h('span', { className: 'gst-chip', title: branchText ?? t('branch.label') },
            h(BranchGlyph, { size: 15 }), h('span', { className: 'gst-chipText' }, branchText)) : null,
          ok ? h(SyncActions, { t, sessionId, data, onChanged, onFeedback, claimMutation, releaseMutation }) : null,
          h('button', {
            type: 'button',
            className: cx('gst-iconBtn', busy && 'is-busy'),
            onClick: onRefresh,
            disabled: busy || !canRefresh,
            'aria-busy': busy === true,
            'aria-label': t('refresh'),
            title: t('refresh'),
          }, h(RefreshGlyph, { size: 15 }))))
    }

    const TAB_IDS = ['history', 'changes', 'auth']

    function TabBar({ t, data, tab, setTab }) {
      const refs = useRef({})
      const counts = { history: data.commitTotal ?? data.commits.length, changes: data.changes.total }
      function move(event, index) {
        let next = null
        if (event.key === 'ArrowRight') next = TAB_IDS[(index + 1) % TAB_IDS.length]
        else if (event.key === 'ArrowLeft') next = TAB_IDS[(index - 1 + TAB_IDS.length) % TAB_IDS.length]
        else if (event.key === 'Home') next = TAB_IDS[0]
        else if (event.key === 'End') next = TAB_IDS[TAB_IDS.length - 1]
        if (next === null) return
        event.preventDefault()
        setTab(next)
        requestAnimationFrame(() => {
          const node = refs.current[next]
          if (node !== undefined && typeof node.focus === 'function') node.focus()
        })
      }
      return h('div', { className: 'gst-tabs', role: 'tablist', 'aria-label': t('tab.label') },
        TAB_IDS.map((id, index) => h('button', {
          key: id,
          id: 'gst-tab-' + id,
          ref: (node) => { refs.current[id] = node },
          type: 'button',
          role: 'tab',
          'aria-selected': tab === id,
          'aria-controls': 'gst-panel-' + id,
          tabIndex: tab === id ? 0 : -1,
          className: 'gst-tab',
          onClick: () => setTab(id),
          onKeyDown: (event) => move(event, index),
        }, t('tab.' + id), counts[id] !== undefined
          ? h('span', { className: 'gst-count' }, String(counts[id]))
          : null)))
    }

    /* ------------------------------ history ------------------------------ */

    function GraphPrefix({ text, tone }) {
      return h(React.Fragment, null,
        Array.from(String(text ?? '')).map((char, index) => h('span', {
          key: index,
          className: char === '*'
            ? cx('gst-graphStar', tone && ('gst-tone-' + tone))
            : 'gst-graphMark',
        }, char)))
    }

    function RefsPanel({
      t, refs, selectedHash, onPick,
      onNewBranch, onSwitchBranch, branchBusy, branchForm, branchError, dirty,
      onBranchNameChange, onSubmitBranch, onCancelBranch, onDismissBranchError,
    }) {
      if (refs === null || refs === undefined) return null
      const byName = (left, right) => left.name.localeCompare(right.name)
      const branches = [...(refs.branches ?? [])].sort((left, right) =>
        Number(Boolean(right.current)) - Number(Boolean(left.current)) || byName(left, right))
      const remotes = [...(refs.remotes ?? [])].sort(byName)
      const tags = [...(refs.tags ?? [])].sort(byName)
      const groups = [
        { key: 'branches', title: t('refs.branches'), items: branches, empty: t('refs.emptyBranches') },
        { key: 'remotes', title: t('refs.remotes'), items: remotes, empty: t('refs.emptyRemotes') },
        { key: 'tags', title: t('refs.tags'), items: tags, empty: t('refs.emptyTags') },
      ]
      const shown = branches.length + remotes.length + tags.length
      const total = refs.total ?? shown
      const formOpen = branchForm !== null && branchForm !== undefined
      const busy = branchBusy !== null && branchBusy !== undefined
      const startPoint = formOpen ? branchForm.startPoint : null
      const shortStart = startPoint === null || startPoint === undefined ? '' : String(startPoint).slice(0, 7)
      const nameEmpty = formOpen && String(branchForm.name ?? '').trim() === ''
      return h('aside', { className: 'gst-card gst-refsCard', 'aria-label': t('refs.title') },
        h('div', { className: 'gst-listHead' },
          h('span', null, t('refs.title')),
          h('span', { className: 'gst-count' }, String(total))),
        h('div', { className: 'gst-refsBody' },
          formOpen
            ? h('form', {
              className: 'gst-branchForm',
              'aria-label': shortStart === '' ? t('refs.newBranchTitle') : t('refs.newBranchAt', { short: shortStart }),
              onSubmit: onSubmitBranch,
            },
            h('div', { className: 'gst-branchFormTitle' },
              shortStart === '' ? t('refs.newBranchTitle') : t('refs.newBranchAt', { short: shortStart })),
            h('label', { className: 'gst-field' },
              h('span', { className: 'gst-visuallyHidden' }, t('refs.newBranchPlaceholder')),
              h('input', {
                className: 'gst-input gst-inputSmall',
                type: 'text',
                value: branchForm.name ?? '',
                placeholder: t('refs.newBranchPlaceholder'),
                disabled: busy,
                autoFocus: true,
                autoComplete: 'off',
                spellCheck: false,
                onChange: (event) => {
                  if (typeof onBranchNameChange === 'function') onBranchNameChange(event.target.value)
                },
              })),
            h(ActionError, {
              t,
              message: t('refs.actionFailed'),
              error: branchError,
              onDismiss: onDismissBranchError,
            }),
            h('div', { className: 'gst-inlineActions' },
              h('button', {
                type: 'submit',
                className: 'gst-btn gst-btnPrimary gst-btnSmall',
                disabled: busy || nameEmpty,
              }, branchBusy === 'create' ? t('refs.creating') : t('refs.create')),
              h('button', {
                type: 'button',
                className: 'gst-btn gst-btnSmall',
                onClick: onCancelBranch,
                disabled: busy,
              }, t('action.cancel'))),
            dirty === true
              ? h('p', { className: 'gst-hint' }, t('refs.newBranchCarryDirty'))
              : null)
            : null,
          !formOpen && typeof onNewBranch === 'function'
            ? h('div', { className: 'gst-refActions' },
              h('button', {
                type: 'button',
                className: 'gst-btn gst-btnSmall gst-btnFull',
                onClick: () => onNewBranch(null),
                disabled: busy,
              }, '+ ' + t('refs.newBranch')))
            : null,
          groups.map((group) => h('section', { key: group.key, className: 'gst-refGroup' },
            h('h3', { className: 'gst-refGroupTitle' },
              h('span', null, group.title),
              h('span', { className: 'gst-refGroupCount' }, String(group.items.length))),
            group.items.length === 0
              ? h('p', { className: 'gst-muted gst-refEmpty' }, group.empty)
              : h('div', { className: 'gst-refList' },
                group.items.map((ref) => {
                  const switchable = group.key === 'branches' && ref.current !== true
                    && typeof onSwitchBranch === 'function'
                  const switching = branchBusy === 'switch:' + ref.name
                  const switchButton = switchable
                    ? h('button', {
                      type: 'button',
                      className: 'gst-refSwitch',
                      onClick: () => onSwitchBranch(ref.name),
                      disabled: busy,
                      title: t('refs.switchTo', { branch: ref.name }),
                      'aria-label': t('refs.switchTo', { branch: ref.name }),
                      'aria-busy': switching,
                    }, switching
                      ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' })
                      : t('refs.switch'))
                    : null
                  return h('div', { key: group.key + ':' + ref.name, className: 'gst-refRow' },
                    h('button', {
                      type: 'button',
                      className: cx('gst-refItem', selectedHash === ref.hash && 'is-active'),
                      'aria-pressed': selectedHash === ref.hash,
                      title: ref.name + ' @ ' + String(ref.hash).slice(0, 7),
                      onClick: () => onPick(ref.hash),
                    },
                    h('span', { className: 'gst-refName' }, ref.name),
                    ref.current === true ? h('span', { className: 'gst-refHead' }, 'HEAD') : null),
                    switchButton)
                })
              )
          )),
          h('p', { className: 'gst-refHint' }, t('refs.hint')),
          refs.truncated
            ? h('p', { className: 'gst-refHint' }, t('refs.truncated', { shown, total }))
            : null))
    }

    function HistoryPanel({ t, sessionId, snapshot, onChanged, notify, claimMutation, releaseMutation }) {
      const commits = snapshot.commits
      const graphRows = Array.isArray(snapshot.graphRows) && snapshot.graphRows.length > 0
        ? snapshot.graphRows
        : commits.map((commit) => ({ ...commit, type: 'commit', prefix: '' }))
      const [pickedHash, setPickedHash] = useState(null)
      const [detail, setDetail] = useState(null)
      const [detailLoading, setDetailLoading] = useState(false)
      const [detailError, setDetailError] = useState(null)
      const [detailNonce, setDetailNonce] = useState(0)
      const [patchPath, setPatchPath] = useState(null)
      const [patchLoading, setPatchLoading] = useState(false)
      const [patchError, setPatchError] = useState(null)
      const [patch, setPatch] = useState(null)
      const [patchNonce, setPatchNonce] = useState(0)
      const [branchBusy, setBranchBusy] = useState(null)
      const [branchError, setBranchError] = useState(null)
      const [branchForm, setBranchForm] = useState(null)
      const [pendingSwitch, setPendingSwitch] = useState(null)
      const now = Math.floor(Date.now() / 1000)
      const dirtyCount = snapshot.changes?.total ?? 0

      const selectedHash = pickedHash ?? (commits.length > 0 ? commits[0].hash : null)

      useEffect(() => {
        setPatchPath(null)
        setPatch(null)
        setPatchError(null)
      }, [selectedHash])

      useEffect(() => {
        if (selectedHash === null) {
          setDetail(null)
          setDetailError(null)
          setDetailLoading(false)
          return undefined
        }
        let alive = true
        const controller = new AbortController()
        setDetail(null)
        setDetailError(null)
        setDetailLoading(true)
        rpcRequest({ op: 'commitDetail', sessionId, hash: selectedHash }, controller.signal).then((value) => {
          if (!alive) return
          setDetail(value)
          setDetailLoading(false)
        }).catch((error) => {
          if (!alive || (error !== null && error.name === 'AbortError')) return
          setDetailError({ code: codeOfError(error), message: String(error?.message ?? error) })
          setDetailLoading(false)
        })
        return () => {
          alive = false
          controller.abort()
        }
      }, [sessionId, selectedHash, snapshot.fetchedAt, detailNonce])

      useEffect(() => {
        if (patchPath === null || selectedHash === null) {
          setPatch(null)
          setPatchError(null)
          setPatchLoading(false)
          return undefined
        }
        let alive = true
        const controller = new AbortController()
        setPatch(null)
        setPatchError(null)
        setPatchLoading(true)
        rpcRequest({ op: 'commitDiff', sessionId, hash: selectedHash, path: patchPath }, controller.signal).then((value) => {
          if (!alive) return
          setPatch(value)
          setPatchLoading(false)
        }).catch((error) => {
          if (!alive || (error !== null && error.name === 'AbortError')) return
          setPatchError({ code: codeOfError(error), message: String(error?.message ?? error) })
          setPatchLoading(false)
        })
        return () => {
          alive = false
          controller.abort()
        }
      }, [sessionId, selectedHash, patchPath, snapshot.fetchedAt, patchNonce])

      if (commits.length === 0) {
        return h('section', { className: 'gst-empty gst-emptyInline', role: 'tabpanel', id: 'gst-panel-history', 'aria-labelledby': 'gst-tab-history' },
          h('div', { className: 'gst-emptyIcon' }, h(BranchGlyph, { size: 26 })),
          h('h2', { className: 'gst-emptyTitle' }, t('history.empty')),
          h('p', { className: 'gst-emptyBody' }, t('history.emptyHint')))
      }

      const activeDetail = detail !== null && detail.hash === selectedHash ? detail : null

      function pickCommit(hash) {
        setPickedHash(hash)
      }

      function pickFile(path) {
        setPatchPath((current) => (current === path ? null : path))
      }

      function openBranchForm(startPoint) {
        if (branchBusy !== null) return
        setBranchError(null)
        setBranchForm({ name: '', startPoint: startPoint ?? null })
      }

      function closeBranchForm() {
        if (branchBusy !== null) return
        setBranchForm(null)
        setBranchError(null)
      }

      function changeBranchName(value) {
        setBranchForm((form) => (form === null ? form : { ...form, name: value }))
        if (branchError !== null) setBranchError(null)
      }

      async function submitBranch(event) {
        if (event !== null && event !== undefined && typeof event.preventDefault === 'function') {
          event.preventDefault()
        }
        if (branchBusy !== null || branchForm === null) return
        const name = String(branchForm.name ?? '').trim()
        if (name === '') return
        if (typeof claimMutation === 'function' && !claimMutation('branch')) {
          setBranchError({ code: 'action-busy', message: '' })
          return
        }
        setBranchBusy('create')
        setBranchError(null)
        try {
          const value = await rpcRequest({
            op: 'createBranch',
            sessionId,
            branch: name,
            startPoint: branchForm.startPoint ?? null,
          })
          setBranchForm(null)
          if (typeof notify === 'function') notify('refs.branchCreated', { branch: value?.branch ?? name })
          if (typeof onChanged === 'function') onChanged()
        } catch (error) {
          setBranchError(actionErrorOf(error))
        } finally {
          if (typeof releaseMutation === 'function') releaseMutation('branch')
          setBranchBusy(null)
        }
      }

      async function switchTo(branch, confirmedDirty = false) {
        if (branchBusy !== null) return
        if (typeof claimMutation === 'function' && !claimMutation('branch')) {
          setBranchError({ code: 'action-busy', message: '' })
          setPendingSwitch(null)
          return
        }
        setBranchBusy('switch:' + branch)
        setBranchError(null)
        try {
          await rpcRequest({ op: 'checkout', sessionId, branch, confirmDirty: confirmedDirty === true })
          if (typeof notify === 'function') notify('refs.branchSwitched', { branch })
          if (typeof onChanged === 'function') onChanged()
        } catch (error) {
          const failure = actionErrorOf(error)
          setBranchError(failure)
          if (failure.code === 'checkout-needs-confirm' && typeof onChanged === 'function') onChanged()
        } finally {
          if (typeof releaseMutation === 'function') releaseMutation('branch')
          setPendingSwitch(null)
          setBranchBusy(null)
        }
      }

      function requestSwitch(branch) {
        if (branchBusy !== null) return
        setBranchError(null)
        if (dirtyCount > 0) {
          setPendingSwitch(branch)
          return
        }
        void switchTo(branch, false)
      }

      function confirmSwitch() {
        if (pendingSwitch !== null) void switchTo(pendingSwitch, true)
      }

      const list = h('section', { className: 'gst-card gst-listCard gst-graphCard', 'aria-label': t('history.graphLabel') },
        h('div', { className: 'gst-listHead' },
          h('span', null, t('history.list')),
          h('span', { className: 'gst-count' }, String(snapshot.commitTotal ?? commits.length))),
        h('div', { className: 'gst-listScroll gst-graphScroll' },
          graphRows.map((row, index) => {
            if (row.type === 'line') {
              return h('div', { key: 'gl-' + index, className: 'gst-graphLinkRow', 'aria-hidden': 'true' },
                h('span', { className: 'gst-graphPrefix' }, h(GraphPrefix, { text: row.prefix })))
            }
            return h('button', {
              key: 'gc-' + row.hash,
              type: 'button',
              className: cx('gst-commit', row.hash === selectedHash && 'is-active'),
              'aria-pressed': row.hash === selectedHash,
              title: row.hash,
              onClick: () => pickCommit(row.hash),
            },
            h('span', { className: 'gst-graphPrefix', 'aria-hidden': 'true' },
              h(GraphPrefix, { text: row.prefix ?? '', tone: signatureTone(row.signature) })),
            h('span', { className: 'gst-commitBody' },
              h('span', { className: 'gst-commitSubject' }, row.subject || t('history.noSubject')),
              h('span', { className: 'gst-commitMeta' },
                row.shortHash + ' · ' + row.authorName + ' · ' + timeAgo(row.authoredAt, now, t)),
              h('span', { className: 'gst-visuallyHidden' }, t('sig.' + row.signature))))
          })))

      let detailNode
      if (detailLoading) {
        detailNode = h('section', { className: 'gst-card gst-detail' }, h(LoadingLine, { t, label: t('history.loading') }))
      } else if (detailError !== null) {
        detailNode = h('section', { className: 'gst-card gst-detail gst-detailError', role: 'alert' },
          h('p', { className: 'gst-errorTitle' }, t('history.detailError')),
          h('p', { className: 'gst-muted gst-errorMessage' }, errorText(t, detailError.code)),
          h('button', { type: 'button', className: 'gst-btn', onClick: () => setDetailNonce((n) => n + 1) }, t('retry')))
      } else if (activeDetail === null) {
        detailNode = h('section', { className: 'gst-card gst-detail' }, h('p', { className: 'gst-muted' }, t('history.detail')))
      } else {
        const signature = activeDetail.signature
        const signatureLines = signature.detail
        detailNode = h('section', { className: 'gst-card gst-detail', 'aria-label': t('history.detail') },
          h('div', { className: 'gst-detailTop' },
            h('code', { className: 'gst-sha gst-mono' }, activeDetail.shortHash),
            h(SignatureBadge, { t, status: signature.status })),
          h('h2', { className: 'gst-detailTitle' }, activeDetail.subject || t('history.noSubject')),
          h('p', { className: 'gst-detailMeta' },
            activeDetail.authorName + ' · ' + timeAgo(activeDetail.authoredAt, now, t)
            + ' · ' + formatDate(activeDetail.authoredAt)),
          activeDetail.refs.length > 0 ? h('div', { className: 'gst-refs' },
            activeDetail.refs.map((ref) => h('span', {
              key: ref,
              className: cx('gst-ref', (ref === 'HEAD' || ref.startsWith('HEAD ->')) && 'gst-refHead'),
            }, ref))) : null,
          h('div', { className: 'gst-detailActions' },
            h('button', {
              type: 'button',
              className: 'gst-btn gst-btnSmall',
              onClick: () => openBranchForm(selectedHash),
              disabled: branchBusy !== null,
            }, t('refs.branchFromCommit'))),
          activeDetail.body.trim() !== '' && activeDetail.body.trim() !== activeDetail.subject
            ? h('pre', { className: 'gst-commitMessage' }, activeDetail.body.trim()) : null,
          h('p', { className: 'gst-stats' },
            activeDetail.stats.files === 1
              ? t('history.oneFileChanged')
              : t('history.filesChanged', { count: activeDetail.stats.files }),
            ' ',
            h('span', { className: 'gst-add' }, '+' + String(activeDetail.stats.additions)),
            ' ',
            h('span', { className: 'gst-del' }, '−' + String(activeDetail.stats.deletions))),
          signature.status === 'N'
            ? h('p', { className: 'gst-note' }, t('history.unsignedNote'))
            : signature.status === '?'
              ? h('p', { className: 'gst-note' }, t('history.signatureUnknownNote'))
              : h('details', { className: 'gst-policy' },
                h('summary', null, t('history.signatureVerification')),
                h('dl', { className: 'gst-policyGrid' },
                  signature.signer !== '' ? h(React.Fragment, null,
                    h('dt', null, t('history.signer')), h('dd', null, signature.signer)) : null,
                  signature.fingerprint !== '' ? h(React.Fragment, null,
                    h('dt', null, t('history.fingerprint')), h('dd', null, signature.fingerprint)) : null),
                signatureLines.length > 0 ? h('div', { className: 'gst-verification' },
                  h('div', { className: 'gst-authLabel' }, t('history.verificationOutput')),
                  h('pre', { className: 'gst-verificationText' }, signatureLines.join('\n'))) : null),
          h('div', { className: 'gst-sectionLabel' }, t('history.files')),
          activeDetail.files.length === 0
            ? h('p', { className: 'gst-muted' }, t('history.noFiles'))
            : h('ul', { className: 'gst-fileList' }, activeDetail.files.map((file) => {
              const state = commitStateOf(file)
              return h('li', { key: file.path + ':' + String(file.origPath ?? '') },
                h('button', {
                  type: 'button',
                  className: cx('gst-fileRow', patchPath === file.path && 'is-active'),
                  'aria-pressed': patchPath === file.path,
                  onClick: () => pickFile(file.path),
                },
                h(FileBadge, { t, state }),
                h('span', { className: 'gst-filePath' },
                  file.origPath !== null && file.origPath !== undefined
                    ? file.origPath + ' → ' + file.path
                    : file.path),
                file.additions !== null && file.additions !== undefined && !file.binary
                  ? h('span', { className: 'gst-fileStat' },
                    h('span', { className: 'gst-add' }, '+' + String(file.additions)),
                    ' ',
                    h('span', { className: 'gst-del' }, '−' + String(file.deletions)))
                  : h('span', { className: 'gst-fileStat gst-muted' }, file.binary ? 'bin' : '')))
            })),
          patchPath === null
            ? h('p', { className: 'gst-hint' }, t('history.patchHint'))
            : patchLoading
              ? h(LoadingLine, { t, label: t('history.patchLoading') })
              : patchError !== null
                ? h('div', { className: 'gst-patchError', role: 'alert' },
                  h('p', { className: 'gst-errorTitle' }, t('history.patchError')),
                  h('p', { className: 'gst-muted' }, errorText(t, patchError.code)),
                  h('button', { type: 'button', className: 'gst-btn', onClick: () => setPatchNonce((n) => n + 1) }, t('retry')))
                : patch === null
                  ? null
                  : patch.text.trim() === ''
                    ? h('p', { className: 'gst-hint' }, t('history.patchEmpty'))
                    : h('div', { className: 'gst-patch' },
                      h('div', { className: 'gst-patchHead' }, h('span', { className: 'gst-mono' }, patchPath)),
                      h(DiffBlock, { t, text: patch.text, truncated: patch.truncated, binary: patch.binary }))
        )
      }

      const branchErrorOutsideForm = branchError !== null && branchForm === null
        ? h(ActionError, {
          t,
          message: t('refs.actionFailed'),
          error: branchError,
          onDismiss: () => setBranchError(null),
        })
        : null

      return h(React.Fragment, null,
        h('div', { role: 'tabpanel', id: 'gst-panel-history', 'aria-labelledby': 'gst-tab-history' },
          branchErrorOutsideForm,
          h('div', {
            className: cx('gst-historyLayout', (snapshot.refs === null || snapshot.refs === undefined) && 'gst-historyLayoutNoRefs'),
          },
          h(RefsPanel, {
            t,
            refs: snapshot.refs,
            selectedHash,
            onPick: pickCommit,
            onNewBranch: openBranchForm,
            onSwitchBranch: requestSwitch,
            branchBusy,
            branchForm,
            branchError,
            dirty: dirtyCount > 0,
            onBranchNameChange: changeBranchName,
            onSubmitBranch: submitBranch,
            onCancelBranch: closeBranchForm,
            onDismissBranchError: () => setBranchError(null),
          }),
          h('div', { className: 'gst-historyMain' },
            h('div', { className: 'gst-grid gst-historyGrid' }, list, detailNode))),
          (snapshot.commitTotal ?? commits.length) > commits.length
            ? h('p', { className: 'gst-hint' },
              t('history.showingNewest', { shown: commits.length, total: snapshot.commitTotal }))
            : null),
        pendingSwitch !== null
          ? h(ConfirmDialog, {
            t,
            title: t('refs.switchConfirmTitle'),
            body: t('refs.switchConfirmBody', {
              from: branchNameOf(t, snapshot.head),
              to: pendingSwitch,
              count: dirtyCount,
            }),
            confirmLabel: t('refs.switchConfirm'),
            busyLabel: t('action.working'),
            busy: branchBusy === 'switch:' + pendingSwitch,
            onConfirm: confirmSwitch,
            onCancel: () => { if (branchBusy === null) setPendingSwitch(null) },
          })
          : null)
    }

    /* ------------------------------ changes ------------------------------ */

    function ChangesPanel({ t, sessionId, snapshot, onChanged, notify, claimMutation, releaseMutation }) {
      const files = snapshot.changes.files
      const [pickedPath, setPickedPath] = useState(null)
      const [diff, setDiff] = useState(null)
      const [diffLoading, setDiffLoading] = useState(false)
      const [diffError, setDiffError] = useState(null)
      const [diffNonce, setDiffNonce] = useState(0)
      const [stageBusy, setStageBusy] = useState(null)
      const [stageError, setStageError] = useState(null)
      const [summary, setSummary] = useState('')
      const [description, setDescription] = useState('')
      const [amend, setAmend] = useState(false)
      const [commitBusy, setCommitBusy] = useState(false)
      const [commitError, setCommitError] = useState(null)

      const groups = useMemo(() => groupChanges(files), [files])
      const headExists = snapshot.head !== null && snapshot.head !== undefined
        && snapshot.head.oid !== null && snapshot.head.oid !== undefined
      const stagedCount = groups.staged.length
      const workingCount = groups.working.length
      const conflictCount = Number(snapshot.changes.counts.conflicts) || 0
      const hasConflicts = conflictCount > 0 || groups.working.some((file) => file.conflict)
      const amendActive = amend === true && headExists
      const commitMessage = buildCommitMessage(summary, description)
      const formBusy = commitBusy || stageBusy !== null
      const commitDisabled = commitBusy || stageBusy !== null || hasConflicts
        || commitMessage === '' || (stagedCount === 0 && !amendActive)

      const selectedFile = (pickedPath !== null ? files.find((file) => file.path === pickedPath) : undefined)
        ?? files[0] ?? null
      const selectedPath = selectedFile === null ? null : selectedFile.path

      useEffect(() => {
        if (selectedPath === null) {
          setDiff(null)
          setDiffError(null)
          setDiffLoading(false)
          return undefined
        }
        let alive = true
        const controller = new AbortController()
        setDiff(null)
        setDiffError(null)
        setDiffLoading(true)
        rpcRequest({ op: 'worktreeDiff', sessionId, path: selectedPath }, controller.signal).then((value) => {
          if (!alive) return
          setDiff(value)
          setDiffLoading(false)
        }).catch((error) => {
          if (!alive || (error !== null && error.name === 'AbortError')) return
          setDiffError({ code: codeOfError(error), message: String(error?.message ?? error) })
          setDiffLoading(false)
        })
        return () => {
          alive = false
          controller.abort()
        }
      }, [sessionId, selectedPath, snapshot.fetchedAt, diffNonce])

      useEffect(() => {
        setStageError(null)
      }, [snapshot.fetchedAt])

      useEffect(() => {
        setPickedPath(null)
        setCommitError(null)
      }, [snapshot.head?.oid, snapshot.head?.branch])

      async function runStage(op, payload, busyKey) {
        if (stageBusy !== null || commitBusy) return
        if (typeof claimMutation === 'function' && !claimMutation('changes')) {
          setStageError({ code: 'action-busy', message: '' })
          return
        }
        setStageError(null)
        setStageBusy(busyKey)
        try {
          await rpcRequest({ op, sessionId, ...payload })
          if (typeof onChanged === 'function') onChanged()
        } catch (error) {
          setStageError(actionErrorOf(error))
        } finally {
          if (typeof releaseMutation === 'function') releaseMutation('changes')
          setStageBusy(null)
        }
      }

      async function runCommit() {
        if (commitDisabled || commitBusy || stageBusy !== null || hasConflicts) return
        const message = buildCommitMessage(summary, description)
        if (message === '') return
        if (typeof claimMutation === 'function' && !claimMutation('changes')) {
          setCommitError({ code: 'action-busy', message: '' })
          return
        }
        const wasAmend = amendActive
        setCommitBusy(true)
        setCommitError(null)
        try {
          const value = await rpcRequest({ op: 'commit', sessionId, message, amend: wasAmend })
          setSummary('')
          setDescription('')
          setAmend(false)
          if (typeof notify === 'function') {
            notify(wasAmend ? 'commit.amendSuccess' : 'commit.success', {
              shortHash: value?.shortHash ?? '',
            })
          }
          if (typeof onChanged === 'function') onChanged()
        } catch (error) {
          setCommitError(actionErrorOf(error))
        } finally {
          if (typeof releaseMutation === 'function') releaseMutation('changes')
          setCommitBusy(false)
        }
      }

      function onComposerKeyDown(event) {
        if (event.isComposing !== true && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          void runCommit()
        }
      }

      function editSummary(value) {
        setSummary(value)
        if (commitError !== null) setCommitError(null)
      }

      function editDescription(value) {
        setDescription(value)
        if (commitError !== null) setCommitError(null)
      }

      const counts = snapshot.changes.counts
      const countCards = [
        ['modified', counts.modified],
        ['staged', counts.staged],
        ['untracked', counts.untracked],
      ]
      if (counts.conflicts > 0) countCards.push(['conflicts', counts.conflicts])

      const countGrid = h('div', { className: 'gst-counts' },
        countCards.map(([kind, value]) => h('div', { key: kind, className: 'gst-countCard' },
          h('div', { className: 'gst-countValue' }, String(value)),
          h('div', { className: 'gst-countLabel' }, t('changes.counts.' + kind)))))

      const groupDefs = [
        { key: 'staged', title: t('changes.stagedGroup'), items: groups.staged, action: 'unstage' },
        { key: 'working', title: t('changes.workingGroup'), items: groups.working, action: 'stage' },
      ].filter((group) => group.items.length > 0)

      const composerHint = hasConflicts
        ? t('commit.conflictsHint')
        : amendActive
          ? (commitMessage === '' ? t('commit.needSummary') : t('commit.keyboardHint'))
          : files.length === 0
            ? t('commit.cleanHint')
            : stagedCount === 0
              ? t('commit.noStaged')
              : commitMessage === ''
                ? t('commit.needSummary')
                : t('commit.keyboardHint')

      const composer = h('form', {
        className: 'gst-card gst-composer',
        'aria-label': t('commit.region'),
        onSubmit: (event) => {
          event.preventDefault()
          void runCommit()
        },
      },
      h('div', { className: 'gst-composerHead' },
        h('div', { className: 'gst-composerHeading' },
          h('h2', { className: 'gst-cardTitle gst-composerTitle' }, t('commit.title')),
          h('p', { className: 'gst-composerHint' }, composerHint)),
        h('span', { className: 'gst-count', title: t('changes.counts.staged') }, String(stagedCount))),
      h('div', { className: 'gst-composerFields' },
        h('label', { className: 'gst-field' },
          h('span', { className: 'gst-fieldLabel' }, t('commit.summary')),
          h('input', {
            className: 'gst-input',
            type: 'text',
            name: 'commit-summary',
            value: summary,
            placeholder: t('commit.summaryPlaceholder'),
            disabled: formBusy,
            maxLength: 200,
            autoComplete: 'off',
            onChange: (event) => editSummary(event.target.value),
            onKeyDown: onComposerKeyDown,
          })),
        h('label', { className: 'gst-field' },
          h('span', { className: 'gst-fieldLabel' }, t('commit.description')),
          h('textarea', {
            className: 'gst-input gst-textarea',
            name: 'commit-description',
            rows: 2,
            value: description,
            placeholder: t('commit.descriptionPlaceholder'),
            disabled: formBusy,
            maxLength: 9000,
            onChange: (event) => editDescription(event.target.value),
            onKeyDown: onComposerKeyDown,
          }))),
      h(ActionError, {
        t,
        message: t('commit.failed'),
        error: commitError,
        onDismiss: () => setCommitError(null),
      }),
      h('div', { className: 'gst-composerFooter' },
        h('div', { className: 'gst-composerOptions' },
          headExists
            ? h('label', { className: 'gst-checkboxRow' },
              h('input', {
                type: 'checkbox',
                className: 'gst-checkbox',
                checked: amendActive,
                disabled: formBusy,
                onChange: (event) => {
                  setAmend(event.target.checked)
                  if (commitError !== null) setCommitError(null)
                },
              }),
              h('span', null, t('commit.amend')))
            : null,
          amendActive ? h('span', { className: 'gst-hint gst-inlineHint' }, t('commit.amendHint')) : null),
        h('button', {
          type: 'submit',
          className: 'gst-btn gst-btnPrimary gst-composerSubmit',
          disabled: commitDisabled,
          'aria-busy': commitBusy,
        },
        commitBusy ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' }) : null,
        h('span', null, commitBusy
          ? t('commit.working')
          : t(commitButtonKey(stagedCount, amendActive, headExists), { count: stagedCount })))))

      const fileList = h('section', { className: 'gst-card gst-listCard', 'aria-label': t('changes.list') },
        h('div', { className: 'gst-listHead' },
          h('span', null, t('changes.list')),
          h('span', { className: 'gst-count' }, String(snapshot.changes.total))),
        h('div', { className: 'gst-bulkBar' },
          h('button', {
            type: 'button',
            className: 'gst-btn gst-btnSmall',
            onClick: () => { void runStage('stageAll', {}, 'stageAll') },
            disabled: stageBusy !== null || commitBusy || hasConflicts || workingCount === 0,
            title: hasConflicts ? t('changes.conflictBulkHint') : undefined,
            'aria-busy': stageBusy === 'stageAll',
          },
          stageBusy === 'stageAll' ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' }) : null,
          t('changes.stageAll')),
          h('button', {
            type: 'button',
            className: 'gst-btn gst-btnSmall',
            onClick: () => { void runStage('unstageAll', {}, 'unstageAll') },
            disabled: stageBusy !== null || commitBusy || hasConflicts || stagedCount === 0,
            title: hasConflicts ? t('changes.conflictBulkHint') : undefined,
            'aria-busy': stageBusy === 'unstageAll',
          },
          stageBusy === 'unstageAll' ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' }) : null,
          t('changes.unstageAll')),
          hasConflicts ? h('p', { className: 'gst-bulkHint' }, t('changes.conflictBulkHint')) : null),
        h('div', { className: 'gst-listScroll' },
          groupDefs.map((group) => h('section', { key: group.key, className: 'gst-changeGroup', 'aria-label': group.title },
            h('div', { className: 'gst-changeGroupTitle' },
              h('span', null, group.title),
              h('span', { className: 'gst-count' }, String(group.items.length))),
            group.items.map((file) => {
              const state = fileStateOf(file)
              const busyKey = group.action + ':' + file.path
              const busy = stageBusy === busyKey
              const resolving = file.conflict === true && group.action === 'stage'
              const actionLabel = resolving
                ? t('changes.resolveFile', { path: file.path })
                : group.action === 'stage'
                  ? t('changes.stageFile', { path: file.path })
                  : t('changes.unstageFile', { path: file.path })
              return h('div', {
                key: group.key + ':' + file.path,
                className: cx('gst-changeItem', file.path === selectedPath && 'is-active'),
              },
              h('button', {
                type: 'button',
                className: 'gst-fileRow gst-changeSelect',
                'aria-pressed': file.path === selectedPath,
                onClick: () => setPickedPath(file.path),
              },
              h(FileBadge, { t, state }),
              h('span', { className: 'gst-filePath' },
                file.origPath !== null && file.origPath !== undefined
                  ? file.origPath + ' → ' + file.path
                  : file.path),
              file.additions !== null && file.additions !== undefined && !file.binary
                ? h('span', { className: 'gst-fileStat' },
                  h('span', { className: 'gst-add' }, '+' + String(file.additions)),
                  ' ',
                  h('span', { className: 'gst-del' }, '−' + String(file.deletions)))
                : null),
              h('button', {
                type: 'button',
                className: cx('gst-rowAction', resolving && 'gst-rowActionResolve'),
                onClick: () => {
                  void runStage(group.action === 'stage' ? 'stage' : 'unstage', { paths: [file.path] }, busyKey)
                },
                disabled: stageBusy !== null || commitBusy,
                'aria-label': actionLabel,
                'aria-busy': busy,
                title: actionLabel,
              }, busy
                ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' })
                : (resolving ? t('changes.resolve') : (group.action === 'stage' ? t('changes.stage') : t('changes.unstage')))))
            })))))

      let diffNode
      if (diffLoading) {
        diffNode = h(LoadingLine, { t, label: t('changes.loading') })
      } else if (diffError !== null) {
        diffNode = h('div', { className: 'gst-detailError', role: 'alert' },
          h('p', { className: 'gst-errorTitle' }, t('changes.error')),
          h('p', { className: 'gst-muted gst-errorMessage' }, errorText(t, diffError.code)),
          h('button', { type: 'button', className: 'gst-btn', onClick: () => setDiffNonce((n) => n + 1) }, t('retry')))
      } else if (diff === null) {
        diffNode = h('p', { className: 'gst-muted' }, t('changes.selectHint'))
      } else if (diff.stages.length === 0) {
        diffNode = h('p', { className: 'gst-muted' }, t('changes.noDiff'))
      } else {
        diffNode = diff.stages.map((stage, index) => h('div', { key: index, className: 'gst-patch' },
          h('div', { className: 'gst-patchHead' },
            h('span', { className: 'gst-patchTag' }, t('changes.stage.' + stage.stage)),
            h('span', { className: 'gst-mono gst-muted' }, selectedPath)),
          h(DiffBlock, { t, text: stage.text, truncated: stage.truncated, binary: stage.binary })))
      }

      const detailPane = h('section', { className: 'gst-card gst-detail', 'aria-label': t('changes.detail') },
        h('div', { className: 'gst-detailTop' },
          h('code', { className: 'gst-sha gst-mono' }, selectedPath),
          selectedFile !== null ? h(FileBadge, { t, state: fileStateOf(selectedFile) }) : null),
        h('div', { className: 'gst-diffBody' }, diffNode))

      return h('div', { role: 'tabpanel', id: 'gst-panel-changes', 'aria-labelledby': 'gst-tab-changes' },
        composer,
        countGrid,
        stageError !== null
          ? h(ActionError, {
            t,
            message: t('changes.actionFailed'),
            error: stageError,
            onDismiss: () => setStageError(null),
          })
          : null,
        files.length === 0
          ? h('section', { className: 'gst-empty gst-emptyInline' },
            h('div', { className: 'gst-emptyIcon' }, h(BranchGlyph, { size: 26 })),
            h('h2', { className: 'gst-emptyTitle' }, t('changes.empty')),
            h('p', { className: 'gst-emptyBody' }, t('changes.emptyHint')))
          : h('div', { className: 'gst-grid' }, fileList, detailPane),
        snapshot.changes.truncated
          ? h('p', { className: 'gst-hint' }, t('changes.truncatedList', { shown: files.length, total: snapshot.changes.total }))
          : null)
    }

    /* ------------------------------ signatures & credentials ------------------------------ */

    function helperScopeLabel(t, scope) {
      const known = ['system', 'global', 'local', 'worktree', 'command']
      return known.includes(scope) ? t('scope.' + scope) : t('scope.unknown')
    }

    function AuthPanel({ t, snapshot }) {
      const auth = snapshot.auth
      const commits = snapshot.commits
      const recent = commits.slice(0, 8)
      const signed = recent.filter((commit) => commit.signature !== 'N' && commit.signature !== '?').length
      const helpers = auth.credentialHelpers ?? []
      const remotes = auth.remotes ?? []
      const signing = auth.signing
      const unknown = auth.unknown ?? {}
      const helpersUnknown = unknown.helpers === true
      const remotesUnknown = unknown.remotes === true
      const signingUnknown = unknown.signing === true

      const boolText = (value) => (value === true ? t('auth.on') : value === false ? t('auth.off') : t('auth.unset'))

      const credentialCard = h('section', { className: 'gst-card gst-authCard' },
        h('div', { className: 'gst-cardTop' },
          h('span', { className: 'gst-sectionLabel gst-sectionLabelInline' }, t('auth.credentials')),
          h('span', { className: 'gst-badge gst-tone-muted' }, t('auth.secretsBadge'))),
        h('h2', { className: 'gst-cardTitle' }, t('auth.credentialTitle')),
        h('p', { className: 'gst-cardBody' }, t('auth.credentialBody')),
        h('div', { className: 'gst-authLabel' }, t('auth.helpers')),
        helpersUnknown
          ? h('p', { className: 'gst-muted' }, t('auth.helpersUnknown'))
          : helpers.length === 0
            ? h('p', { className: 'gst-muted' }, t('auth.helpersEmpty'))
            : h('ul', { className: 'gst-authList' }, helpers.map((helper, index) => h('li', { key: index, className: 'gst-authRow' },
              h('code', { className: 'gst-code' }, helper.value),
              helper.scope !== 'unknown'
                ? h('span', { className: 'gst-muted gst-small' }, helperScopeLabel(t, helper.scope))
                : null))),
        h('div', { className: 'gst-authLabel' }, t('auth.remoteLabel')),
        remotesUnknown
          ? h('p', { className: 'gst-muted' }, t('auth.remotesUnknown'))
          : remotes.length === 0
            ? h('p', { className: 'gst-muted' }, t('auth.remotesEmpty'))
            : h('ul', { className: 'gst-authList' }, remotes.map((remote, index) => h('li', { key: index, className: 'gst-authRow' },
              h('span', { className: 'gst-code' }, remote.name),
              h('span', { className: 'gst-muted gst-small' },
                remote.host === ''
                  ? String(remote.protocol).toUpperCase()
                  : String(remote.protocol).toUpperCase() + ' · ' + remote.host)))),
        h('p', { className: 'gst-hint' }, t('auth.secretNote')))

      const signingCard = h('section', { className: 'gst-card gst-authCard' },
        h('div', { className: 'gst-cardTop' },
          h('span', { className: 'gst-sectionLabel gst-sectionLabelInline' }, t('auth.signing')),
          h('span', { className: 'gst-badge gst-tone-muted' }, t('auth.signedCount', { signed, total: recent.length }))),
        h('h2', { className: 'gst-cardTitle' }, t('auth.signingTitle')),
        h('p', { className: 'gst-cardBody' }, t('auth.signingBody')),
        recent.length === 0
          ? h('p', { className: 'gst-muted' }, t('auth.noCommits'))
          : h('ul', { className: 'gst-authList', 'aria-label': t('auth.recent') }, recent.map((commit) => h('li', {
            key: commit.hash,
            className: 'gst-verifyRow',
          },
          h('code', { className: 'gst-verifySha' }, commit.shortHash),
          h('span', { className: 'gst-verifySubject' }, commit.subject || t('history.noSubject')),
          h('span', { className: 'gst-verifyState gst-tone-' + signatureTone(commit.signature) }, t('sig.' + commit.signature))))),
        h('details', { className: 'gst-policy' },
          h('summary', null, t('auth.policy')),
          h('dl', { className: 'gst-policyGrid' },
            h('dt', null, t('auth.commitGpgSign')),
            h('dd', null, signingUnknown ? t('auth.unknownValue') : boolText(signing.commitGpgSign)),
            h('dt', null, t('auth.gpgFormat')),
            h('dd', null, signingUnknown ? t('auth.unknownValue') : signing.format),
            h('dt', null, t('auth.signingKey')),
            h('dd', null, signingUnknown ? t('auth.unknownValue') : (signing.signingKeyConfigured ? t('auth.set') : t('auth.notSet'))),
            h('dt', null, t('auth.allowedSigners')),
            h('dd', null, signingUnknown ? t('auth.unknownValue') : (signing.allowedSignersConfigured ? t('auth.set') : t('auth.notSet'))))))

      return h('div', { role: 'tabpanel', id: 'gst-panel-auth', 'aria-labelledby': 'gst-tab-auth' },
        h('p', { className: 'gst-lede' }, t('auth.lede')),
        h('div', { className: 'gst-authGrid' }, credentialCard, signingCard),
        h('div', { className: 'gst-callout' }, t('auth.safetyCallout')))
    }

    /* ------------------------------ state views ------------------------------ */

    function NoSessionState({ t }) {
      return h('section', { className: 'gst-empty' },
        h('div', { className: 'gst-emptyIcon' }, h(SessionGlyph, { size: 26 })),
        h('h2', { className: 'gst-emptyTitle' }, t('noSession.title')),
        h('p', { className: 'gst-emptyBody' }, t('noSession.body')),
        h('p', { className: 'gst-emptyHint' }, t('noSession.hint')))
    }

    function NotGitState({ t, cwd, onRetry, showPath, setShowPath }) {
      return h('section', { className: 'gst-empty' },
        h('div', { className: 'gst-emptyIcon' }, h(NoRepoGlyph, { size: 26 })),
        h('h2', { className: 'gst-emptyTitle' }, t('notGit.title')),
        h('p', { className: 'gst-emptyBody' }, t('notGit.body')),
        h('div', { className: 'gst-emptyActions' },
          h('button', { type: 'button', className: 'gst-btn gst-btnPrimary', onClick: onRetry }, t('retry')),
          h('button', {
            type: 'button',
            className: 'gst-btn',
            'aria-expanded': showPath,
            onClick: () => setShowPath((value) => !value),
          }, showPath ? t('notGit.hidePath') : t('notGit.showPath'))),
        showPath ? h('code', { className: 'gst-path', 'aria-label': t('path.label') }, cwd) : null)
    }

    function ErrorState({ t, code, message, onRetry }) {
      return h('section', { className: 'gst-empty', role: 'alert' },
        h('div', { className: 'gst-emptyIcon' }, h(ErrorGlyph, { size: 26 })),
        h('h2', { className: 'gst-emptyTitle' }, t('error.title')),
        h('p', { className: 'gst-emptyBody' }, errorText(t, code)),
        message !== undefined && message !== ''
          ? h('details', { className: 'gst-errorDetails' },
            h('summary', null, t('error.details')),
            h('code', { className: 'gst-errorRaw' }, message))
          : null,
        h('div', { className: 'gst-emptyActions' },
          h('button', { type: 'button', className: 'gst-btn gst-btnPrimary', onClick: onRetry }, t('retry'))))
    }

    /* ------------------------------ page ------------------------------ */

    function GitWorkbenchPage(props) {
      const t = props.t
      const sessionId = props.sessionId
      const useWorkspaces = props.useWorkspaces
      const workspace = typeof useWorkspaces === 'function'
        ? useWorkspaces((state) => workspaceOfSession(state, sessionId))
        : undefined

      const [snapshot, setSnapshot] = useState(null)
      const [loading, setLoading] = useState(false)
      const [failure, setFailure] = useState(null)
      const [reloadKey, setReloadKey] = useState(0)
      const [tab, setTab] = useState('history')
      const [showPath, setShowPath] = useState(false)
      const [feedback, setFeedback] = useState(null)
      const mutationRef = useRef(null)

      useEffect(() => {
        setFeedback(null)
        setShowPath(false)
        setTab('history')
        mutationRef.current = null
      }, [sessionId])

      useEffect(() => {
        if (feedback === null || feedback.tone === 'error') return undefined
        const timer = setTimeout(() => setFeedback(null), 6000)
        return () => clearTimeout(timer)
      }, [feedback])

      useEffect(() => {
        if (sessionId === undefined || sessionId === null) {
          setSnapshot(null)
          setFailure(null)
          setLoading(false)
          return undefined
        }
        let alive = true
        const controller = new AbortController()
        setLoading(true)
        setFailure(null)
        rpcRequest({ op: 'snapshot', sessionId }, controller.signal).then((value) => {
          if (!alive) return
          setSnapshot(value)
          setLoading(false)
        }).catch((error) => {
          if (!alive || (error !== null && error.name === 'AbortError')) return
          setFailure({ code: codeOfError(error), message: String(error?.message ?? error), sessionId })
          setLoading(false)
        })
        return () => {
          alive = false
          controller.abort()
        }
      }, [sessionId, reloadKey])

      const data = snapshot !== null && snapshot.sessionId === sessionId ? snapshot : null
      const activeFailure = failure !== null && failure.sessionId === sessionId ? failure : null
      const ok = data !== null && data.state === 'ok'
      const refresh = () => setReloadKey((value) => value + 1)
      const headKey = ok
        ? String(data.repo?.root ?? '') + ':' + String(data.head?.branch ?? 'detached')
          + ':' + String(data.head?.oid ?? 'unborn')
        : ''
      const changesKey = ok
        ? 'changes:' + String(sessionId ?? '') + ':' + String(data.repo?.root ?? '')
        : 'changes'
      const claimMutation = (owner) => {
        if (mutationRef.current !== null && mutationRef.current !== owner) return false
        mutationRef.current = owner
        return true
      }
      const releaseMutation = (owner) => {
        if (mutationRef.current === owner) mutationRef.current = null
      }
      const notify = (key, params) => {
        setFeedback({ tone: 'ok', key, params: params ?? {}, at: Date.now() })
      }
      const reportFeedback = (value) => {
        setFeedback({ ...value, at: Date.now() })
      }

      let body = null
      if (sessionId === undefined || sessionId === null) {
        body = h(NoSessionState, { t })
      } else if (data === null && activeFailure === null) {
        body = h('div', { className: 'gst-pageLoading' }, h(LoadingLine, { t }))
      } else if (activeFailure !== null) {
        body = h(ErrorState, { t, code: activeFailure.code, message: activeFailure.message, onRetry: refresh })
      } else if (data.state === 'not-git') {
        body = h(NotGitState, { t, cwd: data.cwd, onRetry: refresh, showPath, setShowPath })
      } else if (data.state === 'error') {
        body = h(ErrorState, { t, code: data.error.code, message: data.error.message, onRetry: refresh })
      } else if (ok) {
        body = h(React.Fragment, null,
          h(TabBar, { t, data, tab, setTab }),
          h(FeedbackBanner, { t, feedback, onDismiss: () => setFeedback(null) }),
          // Keep every visited panel mounted so commit/file selections survive tab switches.
          h('div', { hidden: tab !== 'history' },
            h(HistoryPanel, {
              key: 'history:' + headKey,
              t,
              sessionId,
              snapshot: data,
              onChanged: refresh,
              notify,
              claimMutation,
              releaseMutation,
            })),
          h('div', { hidden: tab !== 'changes' },
            h(ChangesPanel, {
              key: changesKey,
              t,
              sessionId,
              snapshot: data,
              onChanged: refresh,
              notify,
              claimMutation,
              releaseMutation,
            })),
          h('div', { hidden: tab !== 'auth' },
            h(AuthPanel, { t, snapshot: data })),
          h('p', { className: 'gst-footnote' }, t('footer.safety')))
      } else {
        body = h(ErrorState, { t, code: 'internal', message: '', onRetry: refresh })
      }

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', {
          className: cx('gst-page', props.inConversation === true && 'gst-pageInConversation'),
          ...(props.inConversation === true ? { 'data-conversation-composer-overlay': '' } : {}),
        },
          h('div', { className: 'gst-scroll' },
            h('div', { className: 'gst-content' },
              h(PageHeader, {
                t, sessionId, data, workspace, busy: loading,
                canRefresh: sessionId !== undefined && sessionId !== null,
                onRefresh: refresh,
                onChanged: refresh,
                onFeedback: reportFeedback,
                claimMutation,
                releaseMutation,
              }),
              body))))
    }

    /** Root-scoped `main` panel wrapper: resolves the Session retained by the main view. */
    function MainGitWorkbenchPage(props) {
      const sessionId = typeof props.useSessions === 'function' ? props.useSessions(mainSessionIdOf) : undefined
      return h(GitWorkbenchPage, { ...props, sessionId })
    }

    /** Conversation view entry: owns full height and leaves room for the floating composer. */
    function ConversationGitWorkbenchPage(props) {
      return h(GitWorkbenchPage, { ...props, inConversation: true })
    }

    /* ------------------------------ styles ------------------------------ */

    const CSS = `
.gst-page { --gst-text-add: color-mix(in srgb, var(--dsw-alias-state-success-primary) 58%, var(--dsw-alias-label-primary)); --gst-text-del: color-mix(in srgb, var(--dsw-alias-state-error-primary) 58%, var(--dsw-alias-label-primary)); --gst-text-warn: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 58%, var(--dsw-alias-label-primary)); --gst-surface-subtle: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); --gst-surface-hover: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); --gst-surface-selected: color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent); --gst-border-strong: color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent); box-sizing: border-box; display: flex; width: 100%; height: 100%; min-height: 0; overflow: hidden; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-size: 13px; line-height: 1.55; -webkit-font-smoothing: antialiased; }
.gst-page *, .gst-page *::before, .gst-page *::after { box-sizing: border-box; }
.gst-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
.gst-content { width: 100%; max-width: calc(1120px + 2 * clamp(20px, 4vw, 44px)); margin: 0 auto; padding: calc(28px + var(--dsh-frame-top-clearance, 0px)) clamp(20px, 4vw, 44px) 44px; display: flex; flex-direction: column; min-height: 100%; }
.gst-pageInConversation .gst-content { padding-top: 20px; padding-bottom: calc(44px + var(--dsh-composer-height, 152px)); }
.gst-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 20px; }
.gst-heading { min-width: 0; }
.gst-eyebrow { margin-bottom: 5px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.12em; color: var(--dsw-alias-label-secondary); }
.gst-title { margin: 0; font-size: 20px; line-height: 28px; font-weight: 500; }
.gst-sub { margin: 5px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.gst-projectLine { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.gst-projectBadge { display: inline-flex; align-items: center; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 5px; color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 700; letter-spacing: 0.05em; }
.gst-projectPath { min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-headTools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.gst-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 240px; min-height: 28px; padding: 3px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 550; white-space: nowrap; }
.gst-chipText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gst-chipMuted { color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }
.gst-syncWrap { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.gst-syncGroup { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
.gst-syncBtn { min-height: 26px; gap: 4px; padding: 2px 8px; border-color: transparent; background: transparent; font-size: 11.5px; }
.gst-syncBtn:hover:not(:disabled) { background: var(--gst-surface-hover); }
.gst-syncCount { font-size: 10px; font-weight: 700; color: var(--dsw-alias-brand-primary); font-variant-numeric: tabular-nums; }
.gst-syncHint { max-width: 240px; font-size: 10.5px; line-height: 1.4; color: var(--dsw-alias-label-secondary); }
.gst-repoName { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gst-iconBtn { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.gst-iconBtn:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-iconBtn:disabled { opacity: 0.5; cursor: default; }
.gst-iconBtn.is-busy svg { animation: gst-spin 1s linear infinite; }

.gst-tabs { display: flex; gap: 4px; margin-bottom: 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); overflow-x: auto; scrollbar-width: none; }
.gst-tabs::-webkit-scrollbar { display: none; }
.gst-tab { appearance: none; flex: none; display: inline-flex; align-items: center; gap: 6px; margin-bottom: -1px; padding: 9px 12px 10px; border: 0; border-bottom: 2px solid transparent; border-radius: 6px 6px 0 0; background: none; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; cursor: pointer; }
.gst-tab:hover { color: var(--dsw-alias-label-primary); }
.gst-tab[aria-selected="true"] { border-bottom-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); font-weight: 600; }
.gst-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 5px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 600; font-variant-numeric: tabular-nums; }

.gst-feedback { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin: -6px 0 16px; padding: 9px 10px 9px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; }
.gst-feedbackOk { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, var(--dsw-alias-border-l1)); }
.gst-feedbackError { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); }
.gst-feedbackBody { min-width: 0; }
.gst-feedbackText { display: block; font-weight: 550; overflow-wrap: anywhere; }
.gst-actionError { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin: 0 0 14px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
.gst-actionErrorBody { min-width: 0; }
.gst-actionErrorText { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-actionError .gst-errorDetails { margin-top: 6px; }
.gst-iconBtnSmall { width: 24px; height: 24px; border-radius: 6px; font-size: 16px; line-height: 1; }

.gst-grid { display: grid; grid-template-columns: minmax(230px, 320px) minmax(0, 1fr); gap: 16px; align-items: start; }
.gst-historyLayout { display: grid; grid-template-columns: 188px minmax(0, 1fr); gap: 14px; align-items: start; }
.gst-historyLayoutNoRefs { grid-template-columns: minmax(0, 1fr); }
.gst-historyMain { min-width: 0; }
.gst-historyGrid { grid-template-columns: minmax(240px, 300px) minmax(0, 1fr); gap: 14px; }
.gst-card { min-width: 0; border: 1px solid var(--gst-border-strong); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.gst-listCard { overflow: hidden; }
.gst-listHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 10.5px; font-weight: 700; letter-spacing: 0.09em; color: var(--dsw-alias-label-secondary); }
.gst-listScroll { max-height: min(62vh, 660px); overflow: auto; }
.gst-graphScroll { max-height: min(70vh, 760px); }
.gst-bulkBar { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.gst-changeGroup + .gst-changeGroup { border-top: 1px solid var(--dsw-alias-border-l1); }
.gst-changeGroupTitle { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 12px 4px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; color: var(--dsw-alias-label-secondary); }
.gst-changeItem { display: flex; align-items: stretch; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.gst-changeItem:last-child { border-bottom: 0; }
.gst-changeItem:hover { background: var(--gst-surface-hover); }
.gst-changeItem.is-active { background: var(--gst-surface-selected); box-shadow: inset 3px 0 0 var(--dsw-alias-brand-primary); }
.gst-changeSelect { flex: 1 1 auto; width: auto; min-width: 0; padding: 8px 8px 8px 12px; border-bottom: 0; }
.gst-changeSelect:hover { background: transparent; }
.gst-rowAction { flex: none; align-self: center; min-height: 24px; margin: 0 8px 0 4px; padding: 2px 7px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.gst-rowAction:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--gst-surface-hover); }
.gst-rowAction:disabled { opacity: 0.5; cursor: default; }
.gst-rowActionResolve { border-color: var(--dsw-alias-state-warn-primary); color: var(--gst-text-warn); }
.gst-bulkHint { flex-basis: 100%; margin: 0; font-size: 10.5px; line-height: 1.45; color: var(--dsw-alias-label-secondary); }

.gst-composer { margin-bottom: 14px; padding: 14px 16px 12px; }
.gst-composerHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.gst-composerHeading { min-width: 0; }
.gst-composerTitle { margin: 0; font-size: 15px; }
.gst-composerHint { margin: 3px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gst-composerFields { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 10px; align-items: start; margin-top: 10px; }
.gst-composer .gst-actionError { margin: 10px 0 0; }
.gst-composerFooter { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; }
.gst-composerOptions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; }
.gst-composerSubmit { gap: 6px; }
.gst-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.gst-fieldLabel { font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; color: var(--dsw-alias-label-secondary); }
.gst-input { width: 100%; min-height: 32px; padding: 6px 9px; border: 1px solid var(--gst-border-strong); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1.5; }
.gst-input:focus { border-color: var(--dsw-alias-brand-primary); }
.gst-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.85; }
.gst-input:hover:not(:disabled) { border-color: var(--dsw-alias-label-secondary); }
.gst-input:disabled { opacity: 0.6; cursor: default; }
.gst-textarea { min-height: 58px; resize: vertical; }
.gst-inputSmall { min-height: 28px; padding: 4px 7px; font-size: 11.5px; }
.gst-checkboxRow { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
.gst-checkbox { width: 14px; height: 14px; margin: 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.gst-inlineHint { margin: 0; }

.gst-commit { display: flex; align-items: flex-start; gap: 9px; width: 100%; padding: 11px 12px; border: 0; border-bottom: 1px solid var(--dsw-alias-border-l1); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.gst-commit:last-child { border-bottom: 0; }
.gst-commit:hover { background: var(--gst-surface-hover); }
.gst-commit.is-active { background: var(--gst-surface-selected); box-shadow: inset 3px 0 0 var(--dsw-alias-brand-primary); }
.gst-commitDot { flex: none; width: 8px; height: 8px; margin-top: 5px; border-radius: 999px; background: var(--dsw-alias-state-idle-primary); }
.gst-dot-ok { background: var(--dsw-alias-state-success-primary); }
.gst-dot-warn { background: var(--dsw-alias-state-warn-primary); }
.gst-dot-bad { background: var(--dsw-alias-state-error-primary); }
.gst-commitBody { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.gst-commitSubject { font-size: 13px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.gst-commitMeta { font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-graphPrefix { flex: none; display: inline-block; min-width: 1.8em; white-space: pre; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.gst-graphStar { font-weight: 700; }
.gst-graphMark { color: var(--dsw-alias-label-secondary); }
.gst-graphLinkRow { display: flex; padding: 0 12px; pointer-events: none; }

.gst-refsCard { overflow: hidden; }
.gst-refsBody { max-height: min(64vh, 700px); overflow: auto; padding: 2px 10px 10px; }
.gst-refGroup { padding-top: 9px; }
.gst-refGroupTitle { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 0 0 4px; padding: 0 2px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; color: var(--dsw-alias-label-secondary); }
.gst-refGroupCount { font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gst-refList { display: flex; flex-direction: column; gap: 1px; }
.gst-refItem { display: flex; align-items: center; justify-content: space-between; gap: 5px; width: 100%; padding: 4px 5px; border: 0; border-radius: 5px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.gst-refItem:hover { background: var(--gst-surface-hover); }
.gst-refItem.is-active { background: var(--gst-surface-selected); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.gst-refName { min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; }
.gst-refHead { flex: none; padding: 0 4px; border-radius: 4px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9px; font-weight: 700; }
.gst-refEmpty { margin: 2px 5px 4px; font-size: 11px; }
.gst-refHint { margin: 9px 2px 0; font-size: 10.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.gst-refRow { display: flex; align-items: stretch; gap: 2px; }
.gst-refRow .gst-refItem { flex: 1 1 auto; min-width: 0; width: auto; }
.gst-refSwitch { flex: none; align-self: center; min-height: 24px; padding: 2px 6px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.gst-refSwitch:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-refSwitch:disabled { opacity: 0.5; cursor: default; }
.gst-refActions { margin: 8px 0 2px; }
.gst-branchForm { margin: 8px 2px 4px; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); }
.gst-branchFormTitle { margin-bottom: 6px; font-size: 11.5px; font-weight: 600; overflow-wrap: anywhere; }
.gst-inlineActions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }

.gst-detail { min-width: 0; padding: 18px 20px 22px; }
.gst-detailTop { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.gst-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.gst-sha { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border: 1px solid currentColor; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.gst-tone-ok { color: var(--gst-text-add); }
.gst-tone-warn { color: var(--gst-text-warn); }
.gst-tone-bad { color: var(--gst-text-del); }
.gst-tone-muted { color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l2); }
.gst-tone-info { color: var(--dsw-alias-brand-primary); }
.gst-detailTitle { margin: 10px 0 4px; font-size: 18px; line-height: 1.35; font-weight: 600; overflow-wrap: anywhere; }
.gst-detailMeta { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-refs { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
.gst-detailActions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.gst-ref { padding: 2px 6px; border-radius: 5px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; overflow-wrap: anywhere; }
.gst-refHead { color: var(--dsw-alias-label-primary); font-weight: 600; }
.gst-commitMessage { margin: 10px 0 0; padding: 10px 12px; border-radius: 7px; background: var(--gst-surface-subtle); font: inherit; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.gst-stats { margin: 14px 0 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.gst-add { color: var(--gst-text-add); }
.gst-del { color: var(--gst-text-del); }
.gst-sectionLabel { margin: 16px 0 6px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.09em; color: var(--dsw-alias-label-secondary); }
.gst-sectionLabelInline { margin: 0; }
.gst-authLabel { margin: 12px 0 4px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; color: var(--dsw-alias-label-secondary); }
.gst-fileList { margin: 0; padding: 0; border-top: 1px solid var(--dsw-alias-border-l1); list-style: none; }
.gst-fileRow { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 2px; border: 0; border-bottom: 1px solid var(--dsw-alias-border-l1); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.gst-fileRowWide { padding: 9px 12px; }
.gst-fileRow:hover { background: var(--gst-surface-hover); }
.gst-fileRow.is-active { background: var(--gst-surface-selected); box-shadow: inset 3px 0 0 var(--dsw-alias-brand-primary); }
.gst-fileBadge { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 20px; padding: 1px 5px; border-radius: 5px; background: var(--gst-surface-subtle); border: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; font-weight: 700; }
.gst-filePath { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.gst-fileStat { flex: none; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; }

.gst-patch { margin-top: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-base); }
.gst-patchHead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 7px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 11px; color: var(--dsw-alias-label-secondary); }
.gst-patchTag { font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; color: var(--dsw-alias-label-secondary); }
.gst-diff { overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; line-height: 1.55; tab-size: 4; }
.gst-diffLine { min-width: max-content; padding: 0 10px; white-space: pre; color: var(--dsw-alias-label-primary); }
.gst-diff-add { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--gst-text-add); }
.gst-diff-del { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--gst-text-del); }
.gst-diff-hunk { background: var(--gst-surface-subtle); color: var(--dsw-alias-brand-primary); }
.gst-diff-meta { color: var(--dsw-alias-label-secondary); }
.gst-diff-file { color: var(--dsw-alias-label-secondary); font-weight: 600; }
.gst-diff-ctx { color: var(--dsw-alias-label-primary); }
.gst-diffNotice { margin: 8px 10px; }
.gst-diffBody { margin-top: 10px; }
.gst-patchError { margin-top: 12px; }

.gst-counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-bottom: 14px; }
.gst-countCard { padding: 12px 14px; border: 1px solid var(--gst-border-strong); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.gst-countValue { font-size: 20px; font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; }
.gst-countLabel { margin-top: 3px; font-size: 11px; color: var(--dsw-alias-label-secondary); }

.gst-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 42vh; padding: 56px 20px 72px; text-align: center; }
.gst-emptyInline { min-height: 32vh; }
.gst-emptyIcon { display: flex; align-items: center; justify-content: center; width: 54px; height: 54px; margin-bottom: 16px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 16px; color: var(--dsw-alias-label-secondary); }
.gst-emptyTitle { margin: 0; font-size: 17px; font-weight: 600; }
.gst-emptyBody { max-width: 58ch; margin: 8px 0 0; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
.gst-emptyHint { max-width: 58ch; margin: 6px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.gst-emptyActions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 16px; }
.gst-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px; padding: 4px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; }
.gst-btn:hover:not(:disabled) { background: var(--gst-surface-hover); }
.gst-btn:disabled { opacity: 0.5; cursor: default; }
.gst-btnPrimary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.gst-btnPrimary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: 0.88; }
.gst-btnSmall { min-height: 26px; padding: 2px 8px; font-size: 11.5px; }
.gst-btnFull { width: 100%; }
.gst-path { display: block; max-width: 100%; margin: 14px auto 0; padding: 8px 10px; border-radius: 7px; background: var(--gst-surface-subtle); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; overflow-wrap: anywhere; text-align: left; }

.gst-loading { display: flex; align-items: center; gap: 8px; padding: 20px 4px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.gst-pageLoading { padding: 12px 0; }
.gst-spinner { flex: none; width: 14px; height: 14px; border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); border-radius: 50%; animation: gst-spin 1s linear infinite; }
.gst-spinnerSmall { width: 11px; height: 11px; border-width: 1.5px; }

.gst-errorTitle { margin: 0 0 4px; font-size: 13px; font-weight: 600; }
.gst-errorMessage { margin: 0 0 10px; font-size: 12px; }
.gst-detailError { padding: 6px 2px; }
.gst-errorDetails { max-width: 100%; margin-top: 10px; text-align: left; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gst-errorDetails summary { cursor: pointer; }
.gst-errorRaw { display: block; margin-top: 6px; padding: 8px 10px; border-radius: 7px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; }

.gst-lede { margin: 0 0 14px; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.gst-authGrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; align-items: start; }
.gst-authCard { padding: 16px 18px; }
.gst-cardTop { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.gst-cardTitle { margin: 8px 0 4px; font-size: 15px; font-weight: 600; }
.gst-cardBody { margin: 0 0 12px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.gst-authList { margin: 0; padding: 0; list-style: none; }
.gst-authRow { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 6px 0; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; font-size: 12px; }
.gst-authList > .gst-authRow:first-child { border-top: 0; }
.gst-code { min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; overflow-wrap: anywhere; }
.gst-muted { color: var(--dsw-alias-label-secondary); }
.gst-small { flex: none; max-width: 50%; font-size: 10.5px; text-align: right; overflow-wrap: anywhere; }
.gst-verifyRow { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.gst-authList > .gst-verifyRow:first-child { border-top: 0; }
.gst-verifySha { flex: none; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.gst-verifySubject { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.gst-verifyState { flex: none; font-size: 11px; font-weight: 600; }
.gst-policy { margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
.gst-policy > summary { cursor: pointer; font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.gst-policyGrid { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; margin: 8px 0 0; font-size: 11.5px; }
.gst-policyGrid dt { min-width: 0; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-policyGrid dd { margin: 0; text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.gst-verification { margin-top: 8px; }
.gst-verificationText { margin: 4px 0 0; padding: 8px 10px; max-height: 200px; overflow: auto; border-radius: 7px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.gst-note { margin: 12px 0 0; padding: 9px 11px; border-radius: 7px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.gst-hint { margin: 10px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gst-callout { margin-top: 14px; padding: 10px 12px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.6; }
.gst-footnote { margin: 18px 0 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.gst-visuallyHidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

.gst-modalBackdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.45)); }
.gst-modal { width: min(440px, 100%); padding: 18px 20px; border: 1px solid var(--gst-border-strong); border-radius: 12px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 18px 50px var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.35)); }
.gst-modal:focus { outline: none; }
.gst-modalTitle { margin: 0; font-size: 16px; font-weight: 600; }
.gst-modalBody { margin: 8px 0 0; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-modalActions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 16px; }

.gst-page button:focus-visible, .gst-page summary:focus-visible, .gst-page .gst-diff:focus-visible, .gst-page input:focus-visible, .gst-page textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.gst-listScroll button:focus-visible, .gst-refsBody button:focus-visible, .gst-page .gst-diff:focus-visible { outline-offset: -2px; }

@keyframes gst-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .gst-spinner, .gst-iconBtn.is-busy svg { animation: none; } }
@media (max-width: 1180px) {
  .gst-historyLayout { grid-template-columns: minmax(0, 1fr); }
  .gst-refsBody { max-height: 32vh; }
}
@media (max-width: 980px) {
  .gst-historyGrid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 860px) {
  .gst-grid { grid-template-columns: minmax(0, 1fr); }
  .gst-listScroll { max-height: 40vh; }
  .gst-composerFields { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .gst-header { align-items: stretch; }
  .gst-headTools { justify-content: flex-start; }
  .gst-repoName { max-width: 100%; }
}
`

    /* ------------------------------ plugin export ------------------------------ */

    return {
      name: 'dsh-git-tools',
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)

        ctx.effect(() => {
          const disposers = Object.keys(DICTS).map((localeId) => ctx.locale.register(NS, localeId, DICTS[localeId]))
          return () => {
            for (const dispose of disposers) {
              if (typeof dispose === 'function') dispose()
            }
          }
        }, 'dsh-git-tools: locale dictionaries')

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, MainGitWorkbenchPage))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 26,
          locale: NS,
          label: () => t('nav.label'),
        }, GitWorkbenchIcon))

        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: PANEL_ID,
          order: 20,
          locale: NS,
          label: () => t('nav.label'),
        }, ConversationGitWorkbenchPage))
      },
      __dicts: DICTS,
      __test: {
        mainSessionIdOf,
        workspaceOfSession,
        prettyPath,
        parseDiffLines,
        signatureTone,
        timeAgo,
        errorText,
        fileStateOf,
        commitStateOf,
        classifyDiffLine,
        groupChanges,
        isStageableFile,
        buildCommitMessage,
        commitButtonKey,
        branchNameOf,
        ActionError,
        ConfirmDialog,
        SyncActions,
        ChangesPanel,
        HistoryPanel,
        GitWorkbenchPage,
        GraphPrefix,
        RefsPanel,
        PANEL_ID,
        NS,
        RPC_PATH,
      },
    }
  },
})
