/*
 * Client half of dsh-git-tools.
 *
 * Two distinct surfaces share the plugin:
 * - the conversation `Git workbench` view, which reads and writes the current
 *   Session's repository;
 * - a root-scoped `Git workbench settings` main panel paired with a
 *   `sidebar.panellist` entry, which manages HTTPS realm credentials without
 *   touching any repository. No repository path is chosen in the browser.
 */
window.__ModuleLoader__.load({
  id: 'dsh-git-tools',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React

    const PANEL_ID = 'git-workbench'
    const SETTINGS_PANEL_ID = 'git-workbench-settings'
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
      'refs.filterPlaceholder': 'Filter branches and tags…',
      'refs.noMatch': 'No refs match.',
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
      'error.operation-in-progress': 'Finish or abort the in-progress merge, rebase, cherry-pick, or revert before unstaging everything.',
      'error.plan-changed': 'The repository changed after you opened the confirmation. Review it and try again.',
      'error.action-busy': 'Another Git action is still running. Wait for it to finish, then try again.',
      'error.checkout-needs-confirm': 'The working tree has uncommitted changes. Review the switch and confirm it again.',
      'error.ai-no-staged': 'Stage some changes before asking for an AI commit message suggestion.',
      'error.ai-unavailable': 'AI commit message help is not available because no language model is configured.',
      'error.ai-timeout': 'The language model took too long to suggest a commit message.',
      'error.ai-failed': 'The language model could not suggest a commit message.',
      'error.ai-bad-output': 'The language model did not return a usable commit message. Try again.',
      'error.ai-diff-too-large': 'The staged diff is too large for an AI suggestion. Stage fewer files and try again.',
      'error.ai-stale': 'The repository changed while the model was working. Try again.',
      'error.credentials-unavailable': 'The DSH credential store is not available in this profile.',
      'error.credentials-failed': 'The DSH credential store could not complete that request.',
      'error.invalid-realm': 'Enter a host such as github.com, without a repository path.',
      'error.invalid-username': 'Enter a username for this realm.',
      'error.invalid-secret': 'Enter a token or password that contains no control characters.',
      'error.ui-settings-failed': 'Could not save the sidebar entry position.',
      'error.ui-settings-outdated': 'The Host has not loaded the updated plugin yet. Reload DSH, then try again.',
      'error.invalid-label': 'Enter a credential name up to 80 characters without control characters.',
      'error.credential-not-found': 'That credential no longer exists. Refresh and try again.',
      'error.realm-mismatch': 'That credential belongs to another realm.',
      'error.auth-settings-failed': 'Could not save the authentication selection.',

      'nav.settingsLabel': 'Git workbench settings',
      'settings.kicker': 'GIT WORKBENCH',
      'settings.appTitle': 'Settings',
      'settings.localOnly': 'Stored on this machine',
      'settings.backToChat': 'Back to chat',
      'settings.heroKicker': 'Credentials & access',
      'settings.title': 'Remote access',
      'settings.lede': 'Store multiple named HTTPS credentials for the Git workbench. Values live in the DSH credential store; each project can choose which saved credential handles each remote address.',
      'settings.sectionsLabel': 'Settings sections',
      'settings.credentialsTitle': 'Realm credentials',
      'settings.tabSecurity': 'Security & scope',
      'settings.credentialsDesc': 'A realm is a host such as github.com (optionally with a non-default port), never a repository path or full remote URL. Add as many named credentials as you need; the default is the fallback when a realm matches.',
      'settings.savedTitle': 'Saved credentials',
      'settings.count': '{count} stored',
      'settings.storedBadge': 'Stored',
      'settings.loading': 'Loading credentials…',
      'settings.loadFailed': 'Could not load stored credentials.',
      'settings.unavailable': 'The DSH credential store is not available in this profile, so realm credentials cannot be managed here.',
      'settings.empty': 'No realm credentials stored',
      'settings.emptyHint': 'Add a name, host, username and token or password in the form. Existing Git credential helpers remain in use for realms without a stored credential.',
      'settings.labelLabel': 'Name (optional)',
      'settings.labelPlaceholder': 'e.g. Work GitHub',
      'settings.realmLabel': 'Realm host',
      'settings.realmPresetLabel': 'Quick pick',
      'settings.realmPresetPlaceholder': 'Choose a common host…',
      'settings.realmPresetCustom': 'Custom host…',
      'settings.realmPresetHint': 'Pick a preset or type any HTTPS host; non-default ports are allowed.',
      'settings.realmPlaceholder': 'github.com',
      'settings.usernameLabel': 'Username',
      'settings.usernamePlaceholder': 'your username or email',
      'settings.secretLabel': 'Token or password',
      'settings.secretPlaceholder': 'Paste a personal access token or password',
      'settings.secretKeepPlaceholder': 'Leave blank to keep the current secret',
      'settings.secretHint': 'Stored write-only: it is never shown again or sent back to this page.',
      'settings.showSecret': 'Show secret',
      'settings.hideSecret': 'Hide secret',
      'settings.formAddTitle': 'Add a credential',
      'settings.formEditTitle': 'Edit {name}',
      'settings.formDesc': 'Save a named credential and its HTTPS realm so fetch, pull and push can authenticate to that host.',
      'settings.defaultLabel': 'Default credential',
      'settings.defaultHint': 'Used automatically when a project has no override for this credential’s own realm. A project can pick its own credential for each remote address in the workbench.',
      'settings.defaultNone': 'No default — match by realm only',
      'settings.defaultSaved': 'Default credential saved.',
      'settings.defaultBadge': 'Default',
      'settings.formEditHint': 'The realm cannot be changed while editing; add a new credential to use another realm. Leave the token field blank to keep the existing secret, or enter a new value to replace it.',
      'settings.save': 'Save credential',
      'settings.update': 'Update credential',
      'settings.saving': 'Saving…',
      'settings.cancelEdit': 'Cancel',
      'settings.savedNotice': 'Saved the credential for {realm}.',
      'settings.updatedNotice': 'Updated the credential for {realm}.',
      'settings.deletedNotice': 'Removed the credential for {realm}.',
      'settings.edit': 'Edit',
      'settings.editAction': 'Edit {realm}',
      'settings.remove': 'Remove',
      'settings.removeAction': 'Remove {realm}',
      'settings.removeConfirmTitle': 'Remove credential for {realm}?',
      'settings.removeConfirmBody': 'The Git workbench will stop supplying this realm credential. Your Git credential helpers and repository configuration are not changed.',
      'settings.removeConfirm': 'Remove credential',
      'settings.removing': 'Removing…',
      'settings.saveFailed': 'Could not save this credential.',
      'settings.deleteFailed': 'Could not remove this credential.',
      'settings.usageTitle': 'How it is used',
      'settings.usageDesc': 'What the workbench does with a stored realm credential.',
      'settings.usage1Title': 'Scoped by host',
      'settings.usage1': 'Fetch, pull, and push ask for the record only when an HTTPS remote URL matches the realm. Redirects to another host or plain HTTP requests receive no credential; SSH remotes are not affected.',
      'settings.usage2Title': 'Kept out of Git config',
      'settings.usage2': 'Values are saved as DSH credential records owned by this plugin, not written to the repository, remote URLs, or Git configuration. Existing Git credential helpers keep working for realms without a record. Repository hooks inherit Git’s environment during that command; only use trusted repositories.',
      'settings.usage3Title': 'Write-only in the UI',
      'settings.usage3': 'A saved secret is never listed or returned to the browser. Enter a new value to replace it, or remove the record here.',
      'settings.flowTitle': 'What happens on fetch, pull or push',
      'settings.flowStore': 'Read the matching realm record from the DSH credential store.',
      'settings.flowMatch': 'Require an HTTPS remote whose host matches that realm.',
      'settings.flowHelper': 'Answer only that host through a temporary Git helper.',
      'settings.flowScope': 'Other hosts, redirects and plain HTTP receive nothing.',
      'settings.footnote': 'Secrets are write-only here. Existing Git credential helpers and SSH agents keep working for realms without a saved record.',
      'settings.leaveTitle': 'Leave without saving?',
      'settings.leaveBody': 'Your credential draft has not been saved. Leaving returns to the conversation and discards the draft.',
      'settings.leaveConfirm': 'Leave without saving',
      'settings.scopeTitle': 'Settings, not repository actions',
      'settings.scopeBody': 'History, changes, commits and sync stay in the conversation’s Git workbench tab. This screen never reads or changes your repository.',
      'placement.title': 'Entry position',
      'placement.hint': 'Choose whether Git workbench settings sits inside More or gets its own row in the sidebar. Changes apply immediately and are remembered.',
      'placement.more': 'Inside More',
      'placement.moreNote': 'Keeps the main panel list clear.',
      'placement.sidebar': 'In the sidebar',
      'placement.sidebarNote': 'Adds a Git workbench settings row to the global panel list.',
      'placement.saved': 'Sidebar entry position saved.',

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
      'history.allBranches': 'All branches',
      'history.commitCount': '{count} commits',
      'history.col.description': 'Description',
      'history.col.author': 'Author',
      'history.col.when': 'When',
      'history.col.commit': 'Commit',
      'history.outsideWindow': 'This commit is older than the newest {shown} loaded commits, so the graph cannot highlight it.',
      'history.filterPlaceholder': 'Filter commits…',
      'history.noMatches': 'No commits match.',
      'history.matchCount': '{shown} of {total} loaded commits',
      'history.hiddenByFilter': 'The selected commit is hidden by the current filter. Clear the search to highlight it.',
      'history.goToChanges': 'Go to Changes',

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
      'changes.workingGroup': 'Unstaged',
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
      'changes.changedCount': '{count} changed files',
      'changes.unstagedCount': '{count} unstaged',
      'changes.stagedCount': '{count} staged',
      'changes.conflictCount': 'Conflicts · {count}',

      'attention.banner': 'Uncommitted changes · {count}',
      'attention.bannerConflict': 'Conflicts need attention · {count}',
      'attention.review': 'Review changes',
      'attention.navPending': 'Changes, uncommitted: {count}',
      'attention.navConflict': 'Changes, uncommitted: {count}, conflicts: {conflicts}',

      'commit.region': 'Create a commit',
      'commit.title': 'Commit staged changes',
      'commit.stagedCount': '{count} staged',
      'commit.summary': 'Summary',
      'commit.required': 'Required',
      'commit.summaryPlaceholder': 'What changed?',
      'commit.description': 'Description',
      'commit.optional': 'Optional',
      'commit.descriptionPlaceholder': 'Why, and anything worth remembering',
      'commit.amend': 'Amend the last commit',
      'commit.amendCleanAction': 'Amend the last commit…',
      'commit.amendHint': 'Replaces the previous commit instead of creating a new one.',
      'commit.amendButton': 'Amend commit',
      'commit.button': 'Commit {count} files',
      'commit.buttonOne': 'Commit 1 file',
      'commit.buttonZero': 'Commit',
      'commit.noStaged': 'Stage part of the working tree to enable Commit.',
      'commit.cleanHint': 'The working tree is clean; there is nothing to commit.',
      'commit.conflictsHint': 'Resolve the conflicts above before committing.',
      'commit.needSummary': 'Add a summary to enable Commit.',
      'commit.keyboardHint': 'Ctrl+Enter (⌘+Enter on Mac) commits.',
      'commit.aiSuggest': 'Suggest with AI',
      'commit.aiSuggesting': 'Thinking…',
      'commit.aiTitle': 'Suggest a Conventional Commit message from the staged diff',
      'commit.aiNoStaged': 'Stage changes first to ask the model for a suggestion.',
      'commit.aiConflict': 'Resolve conflicts before asking for a commit message suggestion.',
      'commit.aiFailed': 'Could not generate a commit message suggestion.',
      'commit.aiReplaceTitle': 'Replace the current draft with an AI suggestion?',
      'commit.aiReplaceBody': 'This replaces the current Summary and Description. You can edit the suggestion before committing.',
      'commit.aiReplaceConfirm': 'Generate suggestion',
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

      'projectAuth.kicker': 'PROJECT ACCESS',
      'projectAuth.title': 'Project credentials',
      'projectAuth.desc': 'Choose the saved credential fetch, pull and push use for each HTTPS remote address in this repository. Automatic follows your default credential, or the only matching credential; Git helpers stay available for everything else.',
      'projectAuth.loading': 'Reading project credentials…',
      'projectAuth.loadFailed': 'Could not read this project’s credential choices.',
      'projectAuth.saved': 'Project credential selection saved.',
      'projectAuth.manage': 'Manage credentials',
      'projectAuth.autoDefault': 'Automatic — default: {name}',
      'projectAuth.autoSingle': 'Automatic — only matching credential: {name}',
      'projectAuth.autoMultiple': 'Automatic — multiple credentials match (choose one)',
      'projectAuth.autoNone': 'Automatic — no saved credential for this host',
      'projectAuth.gitOnly': 'Git helpers only — never use a stored credential',
      'projectAuth.defaultSuffix': ' (default)',
      'projectAuth.noHttpsRemotes': 'This repository has no HTTPS remotes yet. Add an HTTPS remote, then choose its credential here.',
      'projectAuth.noCredentialForRealm': 'No saved credential matches this host. Add one in Settings.',
      'projectAuth.realmLabel': 'Credential for {realm}',
      'projectAuth.footer': 'Selections are saved per repository and apply to fetch, pull and push. Credentials whose realm is a different host are never sent to this address.',
      'auth.lede': 'This page covers two separate things: the credentials Git uses to log in, and commit signature verification. It shows their status without displaying secret values.',
      'auth.credentials': 'Login credentials',
      'auth.secretsBadge': 'Secrets not shown',
      'auth.credentialTitle': 'How Git gets credentials',
      'auth.credentialBody': 'HTTPS credentials can come from realm credentials saved in Git workbench settings (DSH credential store), or from Git’s own credential helpers or OS keychain. They are not written to the repository.',
      'auth.helpers': 'credential.helper',
      'auth.helpersEmpty': 'No credential helper is configured.',
      'auth.helpersUnknown': 'Could not read the credential helper configuration.',
      'auth.remoteLabel': 'Remote hosts',
      'auth.remotesEmpty': 'No remotes are configured.',
      'auth.remotesUnknown': 'Could not read the remote configuration.',
      'auth.secretNote': 'Only credentials you save in Git workbench settings are supplied to matching HTTP(S) fetch, pull, and push calls. Saved secrets are never shown in the workbench.',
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
      'auth.safetyCallout': 'Local actions and sync use Git commands for this repository; sync also talks only to its configured remotes. Signing keys and TLS material stay with Git; saved realm secrets are write-only in the workbench. Pushes always ask for confirmation and are never forced.',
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
      'refs.filterPlaceholder': '筛选分支与标签…',
      'refs.noMatch': '没有匹配的分支或标签。',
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
      'error.operation-in-progress': '全部取消暂存前，请先完成或中止进行中的 merge、rebase、cherry-pick 或 revert。',
      'error.plan-changed': '打开确认对话框后，仓库发生了变化。请重新检查后再试。',
      'error.action-busy': '另一个 Git 操作还在进行中。请等它完成后再试。',
      'error.checkout-needs-confirm': '工作区有未提交的改动。请重新检查并确认切换。',
      'error.ai-no-staged': '请先暂存一些改动，再请求 AI commit 信息建议。',
      'error.ai-unavailable': '未配置语言模型，无法使用 AI commit 信息建议。',
      'error.ai-timeout': '语言模型构思 commit 信息超时。',
      'error.ai-failed': '语言模型无法建议 commit 信息。',
      'error.ai-bad-output': '语言模型未返回可用的 commit 信息，请重试。',
      'error.ai-diff-too-large': '已暂存的 diff 太大，无法用 AI 建议；请减少暂存的文件再试。',
      'error.ai-stale': '模型构思期间仓库发生了变化，请重试。',
      'error.credentials-unavailable': '此配置未提供 DSH 凭据库。',
      'error.credentials-failed': 'DSH 凭据库未能完成该请求。',
      'error.invalid-realm': '请输入主机名，例如 github.com，不要包含仓库路径。',
      'error.invalid-username': '请输入该 realm 的用户名。',
      'error.invalid-secret': '请输入不含控制字符的 token 或密码。',
      'error.ui-settings-failed': '无法保存侧栏入口位置。',
      'error.ui-settings-outdated': 'Host 尚未载入更新后的插件。请重新加载 DSH 后重试。',
      'error.invalid-label': '请输入不超过 80 个字符且不含控制字符的凭据名称。',
      'error.credential-not-found': '该凭据已不存在。请刷新后重试。',
      'error.realm-mismatch': '该凭据属于另一个 realm。',
      'error.auth-settings-failed': '无法保存认证选择。',

      'nav.settingsLabel': 'Git 工作台设置',
      'settings.kicker': 'GIT WORKBENCH',
      'settings.appTitle': '设置',
      'settings.localOnly': '存储在此电脑',
      'settings.backToChat': '返回对话',
      'settings.heroKicker': '凭据与访问',
      'settings.title': '远端访问',
      'settings.lede': '为 Git 工作台保存多个具名 HTTPS 凭据。数值存放在 DSH 凭据库；每个项目可以为各远端地址选择使用哪个已保存凭据。',
      'settings.sectionsLabel': '设置分区',
      'settings.credentialsTitle': 'Realm 认证',
      'settings.tabSecurity': '安全与范围',
      'settings.credentialsDesc': 'Realm 是一个主机名，例如 github.com（可带非默认端口），不是仓库路径或完整远端 URL。可按需要添加多个具名凭据；默认凭据在 realm 匹配时作为后备。',
      'settings.savedTitle': '已保存的凭据',
      'settings.count': '已存储 {count} 个',
      'settings.storedBadge': '已存储',
      'settings.loading': '正在载入认证…',
      'settings.loadFailed': '无法载入已存储的认证。',
      'settings.unavailable': '此配置未提供 DSH 凭据库，因此无法在这里管理 realm 认证。',
      'settings.empty': '尚未存储 realm 认证',
      'settings.emptyHint': '在表单中添加名称、主机、用户名以及 token 或密码。没有存储凭据的 realm 会继续使用现有的 Git credential helper。',
      'settings.labelLabel': '名称（可选）',
      'settings.labelPlaceholder': '例如：公司 GitHub',
      'settings.realmLabel': 'Realm 主机',
      'settings.realmPresetLabel': '常用主机',
      'settings.realmPresetPlaceholder': '选择常用主机…',
      'settings.realmPresetCustom': '自定义主机…',
      'settings.realmPresetHint': '可选择常用主机，或直接输入任何 HTTPS 主机；可包含非默认端口。',
      'settings.realmPlaceholder': 'github.com',
      'settings.usernameLabel': '用户名',
      'settings.usernamePlaceholder': '你的用户名或邮箱',
      'settings.secretLabel': 'Token 或密码',
      'settings.secretPlaceholder': '粘贴个人访问 token 或密码',
      'settings.secretKeepPlaceholder': '留空以保留目前的密钥',
      'settings.secretHint': '只写存储：保存后不会再次显示，也不会传回本页。',
      'settings.showSecret': '显示密钥',
      'settings.hideSecret': '隐藏密钥',
      'settings.formAddTitle': '新增凭据',
      'settings.formEditTitle': '编辑 {name}',
      'settings.formDesc': '保存具名凭据及其 HTTPS realm，让 fetch、pull 和 push 能向该主机认证。',
      'settings.defaultLabel': '默认凭据',
      'settings.defaultHint': '当项目未为该凭据所属 realm 单独选择时自动使用。也可以在对话内的 Git 工作台为每个远端地址选择凭据。',
      'settings.defaultNone': '不设默认 — 仅按 realm 匹配',
      'settings.defaultSaved': '已保存默认凭据。',
      'settings.defaultBadge': '默认',
      'settings.formEditHint': '编辑时不能更改 realm；要使用其他 realm，请新增认证。Token 栏留空可保留现有密钥，输入新值即可替换。',
      'settings.save': '保存认证',
      'settings.update': '更新认证',
      'settings.saving': '正在保存…',
      'settings.cancelEdit': '取消',
      'settings.savedNotice': '已保存 {realm} 的认证。',
      'settings.updatedNotice': '已更新 {realm} 的认证。',
      'settings.deletedNotice': '已移除 {realm} 的认证。',
      'settings.edit': '编辑',
      'settings.editAction': '编辑 {realm}',
      'settings.remove': '移除',
      'settings.removeAction': '移除 {realm}',
      'settings.removeConfirmTitle': '移除 {realm} 的认证？',
      'settings.removeConfirmBody': 'Git 工作台将不再提供此 realm 的认证。你的 Git credential helper 和仓库设置不会改变。',
      'settings.removeConfirm': '移除认证',
      'settings.removing': '正在移除…',
      'settings.saveFailed': '无法保存此认证。',
      'settings.deleteFailed': '无法移除此认证。',
      'settings.usageTitle': '使用方式',
      'settings.usageDesc': '工作台会如何使用已存储的 realm 认证。',
      'settings.usage1Title': '按主机范围',
      'settings.usage1': '只有 HTTPS 远端 URL 匹配该 realm 时，fetch、pull 和 push 才会读取此记录。跳转到其他主机的重定向或纯 HTTP 请求不会得到认证；SSH 远端不受影响。',
      'settings.usage2Title': '不写入 Git 设置',
      'settings.usage2': '值会保存为本插件拥有的 DSH 凭据记录，不会写入仓库、远端 URL 或 Git 设置。没有记录的 realm 会继续使用现有的 Git credential helper。该命令执行期间，仓库 hooks 会继承 Git 的环境；请只对可信仓库使用。',
      'settings.usage3Title': '界面只写',
      'settings.usage3': '已保存的密钥不会列出或传回浏览器。输入新值即可替换，或在这里移除记录。',
      'settings.flowTitle': 'fetch、pull 或 push 时会发生什么',
      'settings.flowStore': '从 DSH 凭据库读取匹配的 realm 记录。',
      'settings.flowMatch': '要求远端是匹配该 realm 主机的 HTTPS 地址。',
      'settings.flowHelper': '通过临时 Git helper，只回应这一个主机。',
      'settings.flowScope': '其他主机、重定向和纯 HTTP 都不会得到认证。',
      'settings.footnote': '密钥在此只写。没有保存记录的 realm 会继续使用现有的 Git credential helper 和 SSH agent。',
      'settings.leaveTitle': '不保存就离开？',
      'settings.leaveBody': '你的凭据草稿尚未保存。离开会返回对话并丢弃草稿。',
      'settings.leaveConfirm': '不保存并离开',
      'settings.scopeTitle': '设置，不是仓库操作',
      'settings.scopeBody': 'History、改动、commit 和同步仍然在对话里的 Git 工作台分页；这里不会读取或改动你的仓库。',
      'placement.title': '入口位置',
      'placement.hint': '选择「Git 工作台设置」收在「更多」菜单，或在侧栏拥有独立一行；更改即时生效并会被记住。',
      'placement.more': '收在「更多」',
      'placement.moreNote': '不占用主面板列表。',
      'placement.sidebar': '放在侧栏',
      'placement.sidebarNote': '在全局面板列表加一行「Git 工作台设置」。',
      'placement.saved': '侧栏入口位置已保存。',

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
      'history.allBranches': '全部分支',
      'history.commitCount': '{count} 个 commit',
      'history.col.description': '描述',
      'history.col.author': '作者',
      'history.col.when': '时间',
      'history.col.commit': 'Commit',
      'history.outsideWindow': '这个 commit 比已载入的最新 {shown} 个更旧，图表无法标示它。',
      'history.filterPlaceholder': '筛选 commits…',
      'history.noMatches': '没有匹配的 commit。',
      'history.matchCount': '{shown} / {total} 个已载入 commit',
      'history.hiddenByFilter': '所选 commit 被当前筛选隐藏了；清除搜索即可标示它。',
      'history.goToChanges': '前往「改动」',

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
      'changes.workingGroup': '未暂存',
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
      'changes.changedCount': '{count} 个改动文件',
      'changes.unstagedCount': '未暂存 {count} 项',
      'changes.stagedCount': '已暂存 {count} 项',
      'changes.conflictCount': '冲突 · {count}',

      'attention.banner': '未提交改动 · {count}',
      'attention.bannerConflict': '冲突需要处理 · {count}',
      'attention.review': '查看改动',
      'attention.navPending': '改动，未提交：{count}',
      'attention.navConflict': '改动，未提交：{count}，冲突：{conflicts}',

      'commit.region': '建立 commit',
      'commit.title': 'Commit 已暂存的改动',
      'commit.stagedCount': '{count} 个已暂存',
      'commit.summary': '摘要',
      'commit.required': '必填',
      'commit.summaryPlaceholder': '改了什么？',
      'commit.description': '说明',
      'commit.optional': '选填',
      'commit.descriptionPlaceholder': '为什么改，以及需要记住的事',
      'commit.amend': '修订上一个 commit',
      'commit.amendCleanAction': '修订上一个 commit…',
      'commit.amendHint': '覆盖上一个 commit，而不是建立新的。',
      'commit.amendButton': '修订 commit',
      'commit.button': 'Commit {count} 个文件',
      'commit.buttonOne': 'Commit 1 个文件',
      'commit.buttonZero': 'Commit',
      'commit.noStaged': '暂存部分改动后才能 Commit。',
      'commit.cleanHint': '工作区是干净的，没有可 commit 的内容。',
      'commit.conflictsHint': '请先解决上方的冲突，再 commit。',
      'commit.needSummary': '填写摘要后才能 Commit。',
      'commit.keyboardHint': 'Ctrl+Enter（Mac 为 ⌘+Enter）即可 commit。',
      'commit.aiSuggest': 'AI 建议',
      'commit.aiSuggesting': '构思中…',
      'commit.aiTitle': '根据已暂存的 diff 建议 Conventional Commit 信息',
      'commit.aiNoStaged': '请先暂存改动，再让模型建议。',
      'commit.aiConflict': '请先解决冲突，再请求 commit 信息建议。',
      'commit.aiFailed': '无法生成 commit 信息建议。',
      'commit.aiReplaceTitle': '用 AI 建议替换目前的草稿？',
      'commit.aiReplaceBody': '这会替换目前的摘要和说明；你仍可在 commit 前编辑建议。',
      'commit.aiReplaceConfirm': '生成建议',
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

      'projectAuth.kicker': '项目访问',
      'projectAuth.title': '项目凭据',
      'projectAuth.desc': '为此仓库中每个 HTTPS 远端地址选择 fetch、pull 和 push 使用的已保存凭据。自动会沿用默认凭据，或唯一匹配的凭据；其他情况仍可使用 Git credential helper。',
      'projectAuth.loading': '正在读取项目凭据…',
      'projectAuth.loadFailed': '无法读取此项目的凭据选择。',
      'projectAuth.saved': '已保存项目凭据选择。',
      'projectAuth.manage': '管理凭据',
      'projectAuth.autoDefault': '自动 — 默认：{name}',
      'projectAuth.autoSingle': '自动 — 唯一匹配凭据：{name}',
      'projectAuth.autoMultiple': '自动 — 有多个匹配凭据（请选择）',
      'projectAuth.autoNone': '自动 — 此主机没有已保存凭据',
      'projectAuth.gitOnly': '仅使用 Git credential helper — 不使用已保存凭据',
      'projectAuth.defaultSuffix': '（默认）',
      'projectAuth.noHttpsRemotes': '此仓库尚未设置 HTTPS 远端。添加 HTTPS 远端后即可在此选择凭据。',
      'projectAuth.noCredentialForRealm': '没有匹配此主机的已保存凭据。请在设置中添加。',
      'projectAuth.realmLabel': '{realm} 使用的凭据',
      'projectAuth.footer': '选择按仓库保存，并应用于 fetch、pull 和 push。Realm 属于其他主机的凭据绝不会发送到这个地址。',
      'auth.lede': '这个页面涵盖两件事：Git 的登录凭据，以及 commit 的签名验证。它只显示状态，不会显示密钥内容。',
      'auth.credentials': '登录凭据',
      'auth.secretsBadge': '不显示密钥',
      'auth.credentialTitle': 'Git 向谁拿凭据？',
      'auth.credentialBody': 'HTTPS 帐密可以来自 Git 工作台设置里保存的 realm 认证（DSH 凭据库），或来自 Git 的 credential helper／OS keychain；不会写入仓库。',
      'auth.helpers': 'credential.helper',
      'auth.helpersEmpty': '没有设置 credential helper。',
      'auth.helpersUnknown': '无法读取 credential helper 设置。',
      'auth.remoteLabel': '远程主机',
      'auth.remotesEmpty': '没有设置 remote。',
      'auth.remotesUnknown': '无法读取 remote 设置。',
      'auth.secretNote': '只有在 Git 工作台设置里保存的认证，才会于匹配的 HTTP(S) fetch、pull、push 时提供给 Git；已保存的密钥不会在工作台中显示。',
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
      'auth.safetyCallout': '本机操作与同步只会对这个仓库使用 Git 命令；同步也只会连接这个仓库设置的远端。签名金钥和 TLS 材料由 Git 处理；设置里保存的 realm 密钥在工作台中只写。push 一定会先确认，而且永不强制推送。',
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
      'refs.filterPlaceholder': '篩選分支與標籤…',
      'refs.noMatch': '沒有符合的分支或標籤。',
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
      'error.operation-in-progress': '全部取消暫存前，請先完成或中止進行中的 merge、rebase、cherry-pick 或 revert。',
      'error.plan-changed': '開啟確認對話框後，儲存庫發生了變化。請重新檢查後再試。',
      'error.action-busy': '另一個 Git 操作還在進行中。請等它完成後再試。',
      'error.checkout-needs-confirm': '工作區有未提交的改動。請重新檢查並確認切換。',
      'error.ai-no-staged': '請先暫存一些改動，再請求 AI commit 訊息建議。',
      'error.ai-unavailable': '未設定語言模型，無法使用 AI commit 訊息建議。',
      'error.ai-timeout': '語言模型構思 commit 訊息超時。',
      'error.ai-failed': '語言模型無法建議 commit 訊息。',
      'error.ai-bad-output': '語言模型未回傳可用的 commit 訊息，請重試。',
      'error.ai-diff-too-large': '已暫存的 diff 太大，無法用 AI 建議；請減少暫存檔案再試。',
      'error.ai-stale': '模型構思期間儲存庫發生了變化，請重試。',
      'error.credentials-unavailable': '呢個設定檔冇提供 DSH 憑證庫。',
      'error.credentials-failed': 'DSH 憑證庫未能完成呢個要求。',
      'error.invalid-realm': '輸入主機名，例如 github.com，唔好包含倉庫路徑。',
      'error.invalid-username': '輸入呢個 realm 嘅使用者名稱。',
      'error.invalid-secret': '輸入 token 或密碼，入面唔可以有控制字元。',
      'error.ui-settings-failed': '未能儲存側欄入口位置。',
      'error.ui-settings-outdated': 'Host 仲未載入更新後嘅 plugin。請重新載入 DSH 再試。',
      'error.invalid-label': '輸入最多 80 個字元、唔含控制字元嘅憑證名稱。',
      'error.credential-not-found': '呢個憑證已經唔存在。請重新整理再試。',
      'error.realm-mismatch': '呢個憑證屬於另一個 realm。',
      'error.auth-settings-failed': '未能儲存認證選擇。',

      'nav.settingsLabel': 'Git 工作台設定',
      'settings.kicker': 'GIT WORKBENCH',
      'settings.appTitle': '設定',
      'settings.localOnly': '儲存在此電腦',
      'settings.backToChat': '返回對話',
      'settings.heroKicker': '憑證與存取',
      'settings.title': '遠端存取',
      'settings.lede': '為 Git 工作台儲存多個具名 HTTPS 憑證。數值放喺 DSH 憑證庫；每個項目可以為各遠端地址揀用邊個已儲存憑證。',
      'settings.sectionsLabel': '設定分區',
      'settings.credentialsTitle': 'Realm 認證',
      'settings.tabSecurity': '安全與範圍',
      'settings.credentialsDesc': 'Realm 係一個主機名，例如 github.com（可以帶非預設 port），唔係倉庫路徑或者完整遠端 URL。可以按需要加入多個具名憑證；預設憑證喺 realm 匹配時作為後備。',
      'settings.savedTitle': '已儲存嘅憑證',
      'settings.count': '已儲存 {count} 個',
      'settings.storedBadge': '已儲存',
      'settings.loading': '正在載入認證…',
      'settings.loadFailed': '未能載入已儲存嘅認證。',
      'settings.unavailable': '呢個設定檔冇提供 DSH 憑證庫，所以未能喺呢度管理 realm 認證。',
      'settings.empty': '未儲存 realm 認證',
      'settings.emptyHint': '喺表格加入名稱、主機、使用者名稱同 token 或密碼。冇儲存憑證嘅 realm 會繼續用現有嘅 Git credential helper。',
      'settings.labelLabel': '名稱（可選）',
      'settings.labelPlaceholder': '例如：公司 GitHub',
      'settings.realmLabel': 'Realm 主機',
      'settings.realmPresetLabel': '常用主機',
      'settings.realmPresetPlaceholder': '揀常用主機…',
      'settings.realmPresetCustom': '自訂主機…',
      'settings.realmPresetHint': '可揀常用主機，或者直接輸入任何 HTTPS 主機；可以包含非預設 port。',
      'settings.realmPlaceholder': 'github.com',
      'settings.usernameLabel': '使用者名稱',
      'settings.usernamePlaceholder': '你嘅使用者名稱或電郵',
      'settings.secretLabel': 'Token 或密碼',
      'settings.secretPlaceholder': '貼上個人存取 token 或密碼',
      'settings.secretKeepPlaceholder': '留空以保留目前嘅密鑰',
      'settings.secretHint': '只寫儲存：儲存後唔會再顯示，亦唔會傳返呢一頁。',
      'settings.showSecret': '顯示密鑰',
      'settings.hideSecret': '隱藏密鑰',
      'settings.formAddTitle': '新增憑證',
      'settings.formEditTitle': '編輯 {name}',
      'settings.formDesc': '儲存具名憑證同佢嘅 HTTPS realm，令 fetch、pull 同 push 可以向該主機認證。',
      'settings.defaultLabel': '預設憑證',
      'settings.defaultHint': '當項目冇為呢個憑證所屬 realm 另外揀選時自動使用。亦可以喺對話內 Git 工作台為每個遠端地址揀憑證。',
      'settings.defaultNone': '唔設預設 — 只按 realm 匹配',
      'settings.defaultSaved': '已儲存預設憑證。',
      'settings.defaultBadge': '預設',
      'settings.formEditHint': '編輯時不能更改 realm；要使用其他 realm，請新增認證。Token 欄留空可保留現有密鑰，輸入新值即可替換。',
      'settings.save': '儲存認證',
      'settings.update': '更新認證',
      'settings.saving': '正在儲存…',
      'settings.cancelEdit': '取消',
      'settings.savedNotice': '已儲存 {realm} 嘅認證。',
      'settings.updatedNotice': '已更新 {realm} 嘅認證。',
      'settings.deletedNotice': '已移除 {realm} 嘅認證。',
      'settings.edit': '編輯',
      'settings.editAction': '編輯 {realm}',
      'settings.remove': '移除',
      'settings.removeAction': '移除 {realm}',
      'settings.removeConfirmTitle': '移除 {realm} 嘅認證？',
      'settings.removeConfirmBody': 'Git 工作台將唔會再提供呢個 realm 嘅認證。你嘅 Git credential helper 同倉庫設定唔會改變。',
      'settings.removeConfirm': '移除認證',
      'settings.removing': '正在移除…',
      'settings.saveFailed': '未能儲存呢個認證。',
      'settings.deleteFailed': '未能移除呢個認證。',
      'settings.usageTitle': '使用方式',
      'settings.usageDesc': '工作台會點樣使用已儲存嘅 realm 認證。',
      'settings.usage1Title': '按主機範圍',
      'settings.usage1': '只有 HTTPS 遠端 URL 匹配該 realm 嗰陣，fetch、pull 同 push 先會讀取呢個記錄。跳去其他主機嘅重定向或者純 HTTP 請求唔會得到認證；SSH 遠端唔受影響。',
      'settings.usage2Title': '唔寫入 Git 設定',
      'settings.usage2': '值會儲存為本插件擁有嘅 DSH 憑證記錄，唔會寫入倉庫、遠端 URL 或 Git 設定。冇記錄嘅 realm 會繼續用現有嘅 Git credential helper。執行該指令期間，倉庫 hooks 會繼承 Git 嘅環境；請只對可信倉庫使用。',
      'settings.usage3Title': '介面只寫',
      'settings.usage3': '已儲存嘅密鑰唔會列出或者傳返瀏覽器。輸入新值就可以替換，或者喺呢度移除記錄。',
      'settings.flowTitle': 'fetch、pull 或 push 時會發生咩事',
      'settings.flowStore': '由 DSH 憑證庫讀取匹配嘅 realm 記錄。',
      'settings.flowMatch': '要求遠端係匹配該 realm 主機嘅 HTTPS 地址。',
      'settings.flowHelper': '透過臨時 Git helper，只回覆呢一個主機。',
      'settings.flowScope': '其他主機、重定向同純 HTTP 都唔會得到認證。',
      'settings.footnote': '密鑰喺呢度只寫。冇儲存記錄嘅 realm 會繼續用現有嘅 Git credential helper 同 SSH agent。',
      'settings.leaveTitle': '唔儲存就離開？',
      'settings.leaveBody': '你嘅憑證草稿仲未儲存。離開會返去對話並丟棄草稿。',
      'settings.leaveConfirm': '唔儲存並離開',
      'settings.scopeTitle': '設定，唔係儲存庫操作',
      'settings.scopeBody': 'History、改動、commit 同同步仍然喺對話入面嘅 Git 工作台分頁；呢度唔會讀取或者改動你嘅倉庫。',
      'placement.title': '入口位置',
      'placement.hint': '揀「Git 工作台設定」收喺「更多」選單，或者喺側欄有獨立一行；更改即時生效並會被記住。',
      'placement.more': '收在「更多」',
      'placement.moreNote': '唔佔用主面板列表。',
      'placement.sidebar': '放在側欄',
      'placement.sidebarNote': '喺全局面板列表加一行「Git 工作台設定」。',
      'placement.saved': '側欄入口位置已儲存。',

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
      'history.allBranches': '全部分支',
      'history.commitCount': '{count} 個 commit',
      'history.col.description': '描述',
      'history.col.author': '作者',
      'history.col.when': '時間',
      'history.col.commit': 'Commit',
      'history.outsideWindow': '這個 commit 比已載入的最新 {shown} 個更舊，圖表無法標示它。',
      'history.filterPlaceholder': '篩選 commits…',
      'history.noMatches': '沒有符合的 commit。',
      'history.matchCount': '{shown} / {total} 個已載入 commit',
      'history.hiddenByFilter': '所選 commit 被目前篩選隱藏了；清除搜尋即可標示它。',
      'history.goToChanges': '前往「改動」',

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
      'changes.workingGroup': '未暫存',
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
      'changes.changedCount': '{count} 個改動檔案',
      'changes.unstagedCount': '未暫存 {count} 項',
      'changes.stagedCount': '已暫存 {count} 項',
      'changes.conflictCount': '衝突 · {count}',

      'attention.banner': '未提交改動 · {count}',
      'attention.bannerConflict': '衝突需要處理 · {count}',
      'attention.review': '查看改動',
      'attention.navPending': '改動，未提交：{count}',
      'attention.navConflict': '改動，未提交：{count}，衝突：{conflicts}',

      'commit.region': '建立 commit',
      'commit.title': 'Commit 已暫存的改動',
      'commit.stagedCount': '{count} 個已暫存',
      'commit.summary': '摘要',
      'commit.required': '必填',
      'commit.summaryPlaceholder': '改了什麼？',
      'commit.description': '說明',
      'commit.optional': '選填',
      'commit.descriptionPlaceholder': '為什麼改，以及需要記住的事',
      'commit.amend': '修訂上一個 commit',
      'commit.amendCleanAction': '修訂上一個 commit…',
      'commit.amendHint': '覆蓋上一個 commit，而不是建立新的。',
      'commit.amendButton': '修訂 commit',
      'commit.button': 'Commit {count} 個檔案',
      'commit.buttonOne': 'Commit 1 個檔案',
      'commit.buttonZero': 'Commit',
      'commit.noStaged': '暫存部分改動後才能 Commit。',
      'commit.cleanHint': '工作區是乾淨的，沒有可 commit 的內容。',
      'commit.conflictsHint': '請先解決上方的衝突，再 commit。',
      'commit.needSummary': '填寫摘要後才能 Commit。',
      'commit.keyboardHint': 'Ctrl+Enter（Mac 為 ⌘+Enter）即可 commit。',
      'commit.aiSuggest': 'AI 建議',
      'commit.aiSuggesting': '構思中…',
      'commit.aiTitle': '根據已暫存的 diff 建議 Conventional Commit 訊息',
      'commit.aiNoStaged': '請先暫存改動，再讓模型建議。',
      'commit.aiConflict': '請先解決衝突，再請求 commit 訊息建議。',
      'commit.aiFailed': '無法生成 commit 訊息建議。',
      'commit.aiReplaceTitle': '用 AI 建議取代目前的草稿？',
      'commit.aiReplaceBody': '這會取代目前的摘要和說明；你仍可在 commit 前編輯建議。',
      'commit.aiReplaceConfirm': '生成建議',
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

      'projectAuth.kicker': '項目存取',
      'projectAuth.title': '項目憑證',
      'projectAuth.desc': '為呢個倉庫每個 HTTPS 遠端地址揀 fetch、pull 同 push 用邊個已儲存憑證。自動會跟預設憑證，或者唯一匹配憑證；其他情況仍然可以用 Git credential helper。',
      'projectAuth.loading': '正在讀取項目憑證…',
      'projectAuth.loadFailed': '未能讀取呢個項目嘅憑證選擇。',
      'projectAuth.saved': '已儲存項目憑證選擇。',
      'projectAuth.manage': '管理憑證',
      'projectAuth.autoDefault': '自動 — 預設：{name}',
      'projectAuth.autoSingle': '自動 — 唯一匹配憑證：{name}',
      'projectAuth.autoMultiple': '自動 — 有多個匹配憑證（請揀選）',
      'projectAuth.autoNone': '自動 — 呢個主機冇已儲存憑證',
      'projectAuth.gitOnly': '只用 Git credential helper — 唔用已儲存憑證',
      'projectAuth.defaultSuffix': '（預設）',
      'projectAuth.noHttpsRemotes': '呢個倉庫未有 HTTPS 遠端。加咗 HTTPS 遠端之後就可以喺度揀憑證。',
      'projectAuth.noCredentialForRealm': '冇已儲存憑證匹配呢個主機。請去設定加入。',
      'projectAuth.realmLabel': '{realm} 用嘅憑證',
      'projectAuth.footer': '選擇按倉庫儲存，並套用於 fetch、pull 同 push。Realm 屬於其他主機嘅憑證絕對唔會送去呢個地址。',
      'auth.lede': '這個頁面涵蓋兩件事：Git 的登入憑證，以及 commit 的簽章驗證。它只顯示狀態，不會顯示密鑰內容。',
      'auth.credentials': '登入憑證',
      'auth.secretsBadge': '不顯示密鑰',
      'auth.credentialTitle': 'Git 向誰拿憑證？',
      'auth.credentialBody': 'HTTPS 帳密可以來自 Git 工作台設定裡儲存的 realm 認證（DSH 憑證庫），或來自 Git 的 credential helper／OS keychain；不會寫入倉庫。',
      'auth.helpers': 'credential.helper',
      'auth.helpersEmpty': '沒有設定 credential helper。',
      'auth.helpersUnknown': '無法讀取 credential helper 設定。',
      'auth.remoteLabel': '遠端主機',
      'auth.remotesEmpty': '沒有設定 remote。',
      'auth.remotesUnknown': '無法讀取 remote 設定。',
      'auth.secretNote': '只有喺 Git 工作台設定儲存嘅認證，先會喺匹配嘅 HTTP(S) fetch、pull、push 時提供畀 Git；已儲存嘅密鑰唔會喺工作台顯示。',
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
      'auth.safetyCallout': '本機操作與同步只會對這個儲存庫使用 Git 指令；同步也只會連線到這個儲存庫設定的遠端。簽章密鑰同 TLS 材料由 Git 處理；設定裡儲存嘅 realm 密鑰喺工作台只寫。push 一定會先確認，而且永不強制推送。',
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
  'credentials-unavailable', 'credentials-failed', 'invalid-realm', 'invalid-username', 'invalid-secret',
  'ui-settings-failed', 'ui-settings-outdated', 'invalid-label', 'credential-not-found', 'realm-mismatch', 'auth-settings-failed',
  'ai-unavailable', 'ai-timeout', 'ai-failed', 'ai-bad-output', 'ai-no-staged', 'ai-diff-too-large', 'ai-stale',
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

    function actionFailureNotice(error) {
      const code = codeOfError(error)
      const raw = String(error?.message ?? error ?? '')
      if (code === 'bad-input' && /unknown operation/i.test(raw)) {
        return { tone: 'error', code: 'ui-settings-outdated', raw: '' }
      }
      return { tone: 'error', code, raw }
    }

    function credentialNameOf(item) {
      if (item === null || item === undefined) return ''
      const label = typeof item.label === 'string' ? item.label.trim() : ''
      return label !== '' ? label : String(item.username ?? item.realm ?? '')
    }

    function credentialOptionLabel(item) {
      const name = credentialNameOf(item)
      const details = []
      if (typeof item?.username === 'string' && item.username !== '' && item.username !== name) details.push(item.username)
      if (typeof item?.realm === 'string' && item.realm !== '') details.push(item.realm)
      return details.length > 0 ? name + ' — ' + details.join(' · ') : name
    }

    const COMMON_REALMS = [
      { id: 'github', label: 'GitHub', host: 'github.com' },
      { id: 'gitlab', label: 'GitLab', host: 'gitlab.com' },
      { id: 'bitbucket', label: 'Bitbucket', host: 'bitbucket.org' },
      { id: 'gitee', label: 'Gitee', host: 'gitee.com' },
      { id: 'codeberg', label: 'Codeberg', host: 'codeberg.org' },
      { id: 'azure-devops', label: 'Azure DevOps', host: 'dev.azure.com' },
    ]

    /** Select value for the quick-pick: a preset host, 'custom', or '' (nothing yet). */
    function realmPresetOf(value) {
      let host = String(value ?? '').trim().toLowerCase()
      host = host.replace(/^https:\/\//, '').replace(/\/+$/, '')
      if (host === '') return ''
      return COMMON_REALMS.some((preset) => preset.host === host) ? host : 'custom'
    }

    /* ------------------------------ sidebar entry placement ------------------------------ */

    let sidebarPlacement = 'more'
    const sidebarPlacementWatchers = new Set()
    let sidebarPlacementController = null
    let openSettingsPanel = () => {}

    function normalizeSidebarPlacement(value) {
      return value === 'sidebar' ? 'sidebar' : 'more'
    }

    function publishSidebarPlacement(next) {
      const value = normalizeSidebarPlacement(next)
      if (sidebarPlacement === value) return
      sidebarPlacement = value
      for (const watcher of [...sidebarPlacementWatchers]) {
        try { watcher() } catch { /* a listener must not break the publisher */ }
      }
    }

    function subscribeSidebarPlacement(watcher) {
      sidebarPlacementWatchers.add(watcher)
      return () => { sidebarPlacementWatchers.delete(watcher) }
    }

    function getSidebarPlacement() {
      return sidebarPlacement
    }

    function setSidebarPlacement(value) {
      if (sidebarPlacementController !== null && typeof sidebarPlacementController.set === 'function') {
        sidebarPlacementController.set(value)
      } else {
        publishSidebarPlacement(value)
      }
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

    function stagedFingerprintOf(snapshot) {
      const files = Array.isArray(snapshot?.changes?.files) ? snapshot.changes.files : []
      return [
        String(snapshot?.head?.oid ?? 'unborn'),
        String(snapshot?.head?.branch ?? ''),
        ...files.filter((file) => file.staged === true).map((file) => [
          file.path, file.origPath ?? '', file.x ?? '', file.y ?? '',
          file.additions ?? '', file.deletions ?? '',
        ].join(':')),
      ].join('~')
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

    const GRAPH_ROW_HEIGHT = 34

    function splitFilePath(path) {
      const value = String(path ?? '')
      const at = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'))
      if (at < 0) return { dir: '', name: value }
      return { dir: value.slice(0, at + 1), name: value.slice(at + 1) }
    }

    function refChipOf(ref) {
      const value = String(ref ?? '')
      if (value.startsWith('HEAD -> ')) return { label: value.slice('HEAD -> '.length), kind: 'head' }
      if (value === 'HEAD') return { label: 'HEAD', kind: 'head' }
      if (value.startsWith('tag: ')) return { label: value.slice('tag: '.length), kind: 'tag' }
      return { label: value, kind: 'ref' }
    }

    /**
     * Turn a newest-first commit list (with `parents` hashes) into a stable
     * lane layout for an SVG commit graph. Lanes are kept at their index until
     * the branch ends, so edges do not zig-zag; merge commits are hollow nodes.
     */
    function buildGraphLayout(commits) {
      const input = Array.isArray(commits) ? commits : []
      const lanes = []
      const raw = []
      let maxLanes = 1

      for (const commit of input) {
        const hash = String(commit?.hash ?? '')
        const parents = Array.isArray(commit?.parents) ? commit.parents.filter(Boolean) : []
        const incoming = lanes.slice()
        const matches = []
        for (let index = 0; index < incoming.length; index += 1) {
          if (incoming[index] === hash) matches.push(index)
        }
        let nodeLane
        if (matches.length > 0) {
          nodeLane = matches[0]
          for (const index of matches) lanes[index] = null
        } else {
          nodeLane = lanes.indexOf(null)
          if (nodeLane < 0) {
            nodeLane = lanes.length
            lanes.push(null)
          }
        }

        const targetLanes = []
        for (let parentIndex = 0; parentIndex < parents.length; parentIndex += 1) {
          const parent = parents[parentIndex]
          if (parentIndex === 0) {
            const existing = lanes.indexOf(parent)
            if (existing >= 0) {
              // The parent's lane is already active (a branch converges into
              // another lane). Keep that lane stable and curve into it instead
              // of moving the lane index under a drawn line.
              targetLanes.push(existing)
            } else {
              lanes[nodeLane] = parent
              targetLanes.push(nodeLane)
            }
          } else {
            let target = lanes.indexOf(parent)
            if (target < 0) {
              target = lanes.indexOf(null)
              if (target < 0) {
                target = lanes.length
                lanes.push(null)
              }
              lanes[target] = parent
            }
            targetLanes.push(target)
          }
        }

        const outgoing = lanes.slice()
        maxLanes = Math.max(maxLanes, incoming.length, outgoing.length, nodeLane + 1)
        raw.push({ hash, lane: nodeLane, isMerge: parents.length > 1, incoming, outgoing, targetLanes, parents })
      }

      const laneStep = maxLanes > 10 ? 10 : 16
      const graphWidth = Math.max(44, 8 * 2 + Math.max(0, maxLanes - 1) * laneStep + 8)
      const xOf = (lane) => 8 + lane * laneStep + 4
      const mid = GRAPH_ROW_HEIGHT / 2

      const rows = raw.map((item) => {
        const nodeX = xOf(item.lane)
        const edges = []
        for (let index = 0; index < item.incoming.length; index += 1) {
          const expected = item.incoming[index]
          if (expected === null) continue
          const topX = xOf(index)
          if (expected === item.hash) {
            edges.push(index === item.lane
              ? { d: `M${topX} 0 L${topX} ${mid}`, lane: index }
              : { d: `M${topX} 0 C${topX} ${mid * 0.55} ${nodeX} ${mid * 0.55} ${nodeX} ${mid}`, lane: index })
          } else {
            edges.push({ d: `M${topX} 0 L${topX} ${GRAPH_ROW_HEIGHT}`, lane: index })
          }
        }
        for (const targetLane of item.targetLanes) {
          const bottomX = xOf(targetLane)
          edges.push(targetLane === item.lane
            ? { d: `M${nodeX} ${mid} L${nodeX} ${GRAPH_ROW_HEIGHT}`, lane: targetLane }
            : {
                d: `M${nodeX} ${mid} C${nodeX} ${mid + (GRAPH_ROW_HEIGHT - mid) * 0.45} ${bottomX} ${mid + (GRAPH_ROW_HEIGHT - mid) * 0.45} ${bottomX} ${GRAPH_ROW_HEIGHT}`,
                lane: targetLane,
              })
        }
        return {
          ...item,
          graphWidth,
          node: { x: nodeX, y: mid, lane: item.lane, isMerge: item.isMerge },
          edges,
        }
      })

      return { rows, laneCount: maxLanes, laneStep, graphWidth }
    }

    function filterCommits(commits, query) {
      const needle = String(query ?? '').trim().toLowerCase()
      if (needle === '') return commits
      return (Array.isArray(commits) ? commits : []).filter((commit) => {
        const haystack = [
          commit.subject, commit.authorName, commit.shortHash, commit.hash,
          ...(Array.isArray(commit.refs) ? commit.refs : []),
        ].join(' ').toLowerCase()
        return haystack.includes(needle)
      })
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

    function classifyDiffLine(line, inHunk = false) {
      if (line.startsWith('diff --git') || line.startsWith('diff --cc') || line.startsWith('diff --combined')
        || line.startsWith('index ')
        || line.startsWith('new file mode') || line.startsWith('deleted file mode')
        || line.startsWith('old mode') || line.startsWith('new mode')
        || line.startsWith('similarity index') || line.startsWith('dissimilarity index')
        || line.startsWith('rename from') || line.startsWith('rename to')
        || line.startsWith('copy from') || line.startsWith('copy to')
        || line.startsWith('\\')) return 'meta'
      if (!inHunk && (line.startsWith('--- ') || line.startsWith('+++ '))) return 'file'
      if (line.startsWith('@@')) return 'hunk'
      if (line.startsWith('+')) return 'add'
      if (line.startsWith('-')) return 'del'
      return 'ctx'
    }

    function parseDiffLines(text) {
      const lines = String(text ?? '').split('\n')
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      let oldNo = null
      let newNo = null
      let inHunk = false
      let combinedPrefix = 0
      return lines.map((line) => {
        const rawKind = classifyDiffLine(line, inHunk)
        const result = { kind: rawKind, text: line, oldNo: null, newNo: null }
        if (rawKind === 'meta') {
          if (line.startsWith('diff --')) {
            inHunk = false
            combinedPrefix = 0
            oldNo = null
            newNo = null
          }
          return result
        }
        if (rawKind === 'file') return result
        if (rawKind === 'hunk') {
          inHunk = true
          const marker = /^@+/.exec(line)
          const marks = marker === null ? 2 : marker[0].length
          if (marks > 2) {
            // Combined diff (`git diff --cc`): one old range per parent and a
            // common result range. Prefix columns equal the parent count.
            const rest = line.slice(marks)
            const closingAt = rest.indexOf('@'.repeat(marks))
            const rangesText = closingAt >= 0 ? rest.slice(0, closingAt) : rest
            const oldRanges = rangesText.match(/-\d+(?:,\d+)?/g) ?? []
            combinedPrefix = oldRanges.length
            const plus = /\+(\d+)(?:,\d+)?/.exec(rangesText)
            oldNo = null
            newNo = plus === null ? null : Number(plus[1])
          } else {
            combinedPrefix = 0
            const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
            if (match !== null) {
              oldNo = Number(match[1])
              newNo = Number(match[2])
            }
          }
          return result
        }
        if (combinedPrefix > 0) {
          const prefix = line.slice(0, combinedPrefix)
          const plus = prefix.includes('+')
          const minus = prefix.includes('-')
          result.kind = plus && !minus ? 'add' : minus && !plus ? 'del' : 'ctx'
          if (result.kind !== 'del') {
            result.newNo = newNo
            if (newNo !== null) newNo += 1
          }
          return result
        }
        if (rawKind === 'add') {
          result.newNo = newNo
          if (newNo !== null) newNo += 1
        } else if (rawKind === 'del') {
          result.oldNo = oldNo
          if (oldNo !== null) oldNo += 1
        } else if (oldNo !== null || newNo !== null) {
          result.oldNo = oldNo
          result.newNo = newNo
          if (oldNo !== null) oldNo += 1
          if (newNo !== null) newNo += 1
        }
        return result
      })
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

    function FetchGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.9,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M6.8 12.8h10a2.9 2.9 0 0 0 .5-5.75A4.8 4.8 0 0 0 7.4 6.55 3.9 3.9 0 0 0 6.8 12.8Z' }),
      h('path', { d: 'M12 10.2v9.2' }),
      h('path', { d: 'm9.1 16.6 2.9 2.9 2.9-2.9' }))
    }

    function PullGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.9,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M12 4v11' }),
      h('path', { d: 'M8 11l4 4 4-4' }),
      h('path', { d: 'M5 19h14' }))
    }

    function PushGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.9,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M12 20V9' }),
      h('path', { d: 'M8 13l4-4 4 4' }),
      h('path', { d: 'M5 5h14' }))
    }

    function CheckCircleGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 12, cy: 12, r: 9 }),
      h('path', { d: 'm8 12.4 2.7 2.7 5.4-5.6' }))
    }

    function AiGlyph({ size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M11 3.5 12.9 8.6 18 10.5l-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9L11 3.5Z' }),
      h('path', { d: 'm18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z' }))
    }

    function HistoryGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 12, cy: 12, r: 8.2 }),
      h('path', { d: 'M12 7.4v5l3.2 1.9' }))
    }

    function ChangesGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M5.5 4.5h8.2l4.8 4.8v10.2h-13z' }),
      h('path', { d: 'M13.5 4.5v5h5' }),
      h('path', { d: 'M8.4 13h7.2' }),
      h('path', { d: 'M8.4 16.4h4.8' }))
    }

    function ShieldGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M12 3.2l7 2.9v5.1c0 4.4-2.8 8.1-7 9.8-4.2-1.7-7-5.4-7-9.8V6.1z' }),
      h('path', { d: 'M8.8 12.1l2.2 2.2 4.2-4.3' }))
    }

    function SettingsGlyph({ size = 18 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M4 7.5h8.2' }),
      h('circle', { cx: 15.2, cy: 7.5, r: 2.5 }),
      h('path', { d: 'M17.7 7.5H20' }),
      h('path', { d: 'M4 16.5h2.8' }),
      h('circle', { cx: 9.3, cy: 16.5, r: 2.5 }),
      h('path', { d: 'M11.8 16.5H20' }))
    }

    function KeyGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 7.8, cy: 16.2, r: 3.3 }),
      h('path', { d: 'M10.2 13.8 19.6 4.4' }),
      h('path', { d: 'm15.6 8.4 2.8 2.8' }),
      h('path', { d: 'm18 6 2.8 2.8' }))
    }

    function LockGlyph({ size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('rect', { x: 5.2, y: 10.6, width: 13.6, height: 9, rx: 2.2 }),
      h('path', { d: 'M8.4 10.6V8a3.6 3.6 0 0 1 7.2 0v2.6' }),
      h('path', { d: 'M12 14.6v1.6' }))
    }

    function ChatGlyph({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('path', { d: 'M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H11l-4.5 3.5V16A2.5 2.5 0 0 1 5 13.5v-7z' }))
    }

    function GlobeGlyph({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 12, cy: 12, r: 8.2 }),
      h('path', { d: 'M4.4 12h15.2' }),
      h('path', { d: 'M12 3.8c2.3 2.2 3.5 5 3.5 8.2s-1.2 6-3.5 8.2c-2.3-2.2-3.5-5-3.5-8.2s1.2-6 3.5-8.2Z' }))
    }

    function UserGlyph({ size = 13 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      h('circle', { cx: 12, cy: 8.2, r: 3.2 }),
      h('path', { d: 'M5.5 19.2c.8-3.3 3.3-5.1 6.5-5.1s5.7 1.8 6.5 5.1' }))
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

    const MORE_ENTRY_CSS = `
.gst-moreRow { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px; padding: 7px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.4; text-align: left; cursor: pointer; }
.gst-moreRow:hover { background: var(--dsw-alias-bg-layer-2); }
.gst-moreRow:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.gst-moreRowIcon { display: inline-grid; place-items: center; flex: none; width: 16px; height: 16px; color: var(--dsw-alias-label-secondary); }
.gst-moreRow:hover .gst-moreRowIcon { color: var(--dsw-alias-label-primary); }
.gst-moreRowLabel { min-width: 0; }
`

    /**
     * Row inside the sidebar's More menu while the settings entry is tucked
     * there. The menu shell only keyboard-walks `button[role="menuitem"]`, and
     * opening the panel must go through the layout service: `onOpen(id)` only
     * knows panels that are currently in the sidebar list. The row carries its
     * own CSS because the settings panel (and its stylesheet) is not mounted
     * yet when the menu opens.
     */
    function SidebarMoreEntry(props) {
      const t = props !== null && props !== undefined && typeof props.t === 'function' ? props.t : null
      const label = t !== null
        ? t('nav.settingsLabel')
        : (typeof props?.label === 'string' ? props.label : 'Git workbench settings')
      const open = () => {
        try {
          if (typeof props?.onDismiss === 'function') props.onDismiss()
        } catch { /* menu already closed */ }
        try {
          openSettingsPanel()
        } catch { /* layout may be unavailable */ }
      }
      return h(React.Fragment, null,
        h('style', null, MORE_ENTRY_CSS),
        h('button', {
          type: 'button',
          role: 'menuitem',
          className: 'gst-moreRow',
          onClick: open,
        },
        h('span', { className: 'gst-moreRowIcon', 'aria-hidden': 'true' }, h(SettingsGlyph, { size: 16 })),
        h('span', { className: 'gst-moreRowLabel' }, label)))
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
      }, lines.map((line, index) => {
        if (line.kind === 'meta' || line.kind === 'file' || line.kind === 'hunk') {
          return h('div', {
            key: index,
            className: 'gst-diffLine gst-diff-' + line.kind,
          }, line.text === '' ? ' ' : line.text)
        }
        return h('div', {
          key: index,
          className: 'gst-diffRow gst-diff-' + line.kind,
        },
        h('span', {
          className: 'gst-diffNo', 'aria-hidden': 'true',
        }, line.oldNo === null ? '' : String(line.oldNo)),
        h('span', {
          className: 'gst-diffNo', 'aria-hidden': 'true',
        }, line.newNo === null ? '' : String(line.newNo)),
        h('span', { className: 'gst-diffCode' }, line.text === '' ? ' ' : line.text))
      }))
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
    let commitHintSeq = 0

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
        const Glyph = action === 'fetch' ? FetchGlyph : action === 'pull' ? PullGlyph : PushGlyph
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
        busy === action
          ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' })
          : h('span', { className: 'gst-syncIcon', 'aria-hidden': 'true' }, h(Glyph, { size: 16 })),
        h('span', null, busy === action ? t('sync.' + action + 'ing') : label),
        countText !== '' && busy !== action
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
      return h('header', { className: 'gst-appbar' },
        h('div', { className: 'gst-appIdentity' },
          h('span', { className: 'gst-appMark', 'aria-hidden': 'true' }, h(GitWorkbenchIcon, { size: 17 })),
          h('div', { className: 'gst-appTitleBlock' },
            h('div', { className: 'gst-appKicker' }, t('eyebrow')),
            h('div', { className: 'gst-appRepoLine' },
              h('h1', { className: 'gst-appTitle', title: projectTitle }, projectTitle),
              projectPath !== ''
                ? h('code', { className: 'gst-appPath', title: projectPath }, prettyPath(projectPath))
                : h('span', { className: 'gst-appPath' }, t('subtitle'))))),
        h('div', { className: 'gst-appTools' },
          ok ? h('span', { className: 'gst-chip', title: branchText ?? t('branch.label') },
            h(BranchGlyph, { size: 15 }), h('span', { className: 'gst-chipText' }, branchText)) : null,
          ok ? h(SyncActions, {
            key: 'sync:' + String(sessionId ?? '') + ':' + String(data.repo?.root ?? ''),
            t,
            sessionId,
            data,
            onChanged,
            onFeedback,
            claimMutation,
            releaseMutation,
          }) : null,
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

    function WorkspaceSidebar({
      t, data, view, setView, selectedHash,
      onPickCommit, onNewBranch, onSwitchBranch, branchBusy, branchForm, branchError, dirty,
      onBranchNameChange, onSubmitBranch, onCancelBranch, onDismissBranchError,
    }) {
      const pendingCount = Number(data.changes?.total) || 0
      const conflictCount = Number(data.changes?.counts?.conflicts) || 0
      const views = [
        {
          id: 'history', shortcut: 'Alt+1', label: t('tab.history'), Glyph: HistoryGlyph,
          count: data.commitTotal ?? data.commits.length, tone: null, attention: false, pulse: false,
        },
        {
          id: 'changes', shortcut: 'Alt+2', label: t('tab.changes'), Glyph: ChangesGlyph,
          count: pendingCount > 0 ? pendingCount : null,
          tone: pendingCount > 0 ? (conflictCount > 0 ? 'conflict' : 'attention') : null,
          attention: pendingCount > 0,
          pulse: pendingCount > 0 && view !== 'changes',
        },
        {
          id: 'auth', shortcut: 'Alt+3', label: t('tab.auth'), Glyph: ShieldGlyph,
          count: null, tone: null, attention: false, pulse: false,
        },
      ]
      return h('aside', { className: 'gst-sidebar' },
        h('nav', { className: 'gst-viewNav', 'aria-label': t('tab.label') },
      views.map((entry) => h('button', {
        key: entry.id,
        type: 'button',
        className: cx(
          'gst-viewNavItem',
          view === entry.id && 'is-active',
          entry.attention && 'has-attention',
          entry.tone === 'conflict' && 'has-conflict',
        ),
        'aria-current': view === entry.id ? 'page' : undefined,
        'aria-keyshortcuts': entry.shortcut,
        'aria-label': entry.id === 'changes' && entry.attention
          ? t(entry.tone === 'conflict' ? 'attention.navConflict' : 'attention.navPending', {
            count: pendingCount,
            conflicts: conflictCount,
          })
          : undefined,
        title: entry.shortcut,
            onClick: () => setView(entry.id),
          },
        h(entry.Glyph, { size: 16 }),
        h('span', { className: 'gst-viewNavLabel' }, entry.label),
        entry.pulse
          ? h('span', { className: 'gst-viewNavPulse is-pulsing', 'aria-hidden': 'true' })
          : null,
        entry.count !== null
          ? h('span', {
            className: cx(
              'gst-viewNavCount',
              entry.tone === 'attention' && 'is-attention',
              entry.tone === 'conflict' && 'is-conflict',
            ),
          }, String(entry.count))
          : null))),
        h('div', { className: 'gst-sidebarDivider' }),
        h(RefsPanel, {
          t,
          refs: data.refs,
          selectedHash,
          onPick: onPickCommit,
          onNewBranch,
          onSwitchBranch,
          branchBusy,
          branchForm,
          branchError,
          dirty,
          onBranchNameChange,
          onSubmitBranch,
          onCancelBranch,
          onDismissBranchError,
        }))
    }

    function RefsPanel({
      t, refs, selectedHash, onPick,
      onNewBranch, onSwitchBranch, branchBusy, branchForm, branchError, dirty,
      onBranchNameChange, onSubmitBranch, onCancelBranch, onDismissBranchError,
    }) {
      const [filter, setFilter] = useState('')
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
      const needle = filter.trim().toLowerCase()
      const filterActive = needle !== ''
      const visibleGroups = groups.map((group) => ({
        ...group,
        items: filterActive ? group.items.filter((ref) => ref.name.toLowerCase().includes(needle)) : group.items,
      }))
      const anyMatches = visibleGroups.some((group) => group.items.length > 0)
      const showFilter = shown > 8 || filter !== ''
      return h('div', { className: 'gst-refsPane', role: 'region', 'aria-label': t('refs.title') },
        h('div', { className: 'gst-sideSectionHead' },
          h('span', { className: 'gst-sideTitle' }, t('refs.title')),
          h('span', { className: 'gst-count' }, String(total))),
        !formOpen && typeof onNewBranch === 'function'
          ? h('button', {
            type: 'button',
            className: 'gst-refNew',
            onClick: () => onNewBranch(null),
            disabled: busy,
          }, h('span', { className: 'gst-refNewPlus', 'aria-hidden': 'true' }, '+'), t('refs.newBranch'))
          : null,
        showFilter
          ? h('label', { className: 'gst-refFilter' },
            h('span', { className: 'gst-visuallyHidden' }, t('refs.filterPlaceholder')),
            h('input', {
              className: 'gst-input gst-inputSmall',
              type: 'search',
              value: filter,
              placeholder: t('refs.filterPlaceholder'),
              disabled: busy,
              onChange: (event) => setFilter(event.target.value),
            }))
          : null,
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
        !formOpen
          ? h(ActionError, {
            t,
            message: t('refs.actionFailed'),
            error: branchError,
            onDismiss: onDismissBranchError,
          })
          : null,
        filterActive && !anyMatches
          ? h('p', { className: 'gst-refEmpty' }, t('refs.noMatch'))
          : visibleGroups.map((group) => {
            if (filterActive && group.items.length === 0) return null
            return h('section', { key: group.key, className: 'gst-refGroup' },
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
                      'data-current-branch': ref.current === true ? 'true' : undefined,
                      title: ref.name + ' @ ' + String(ref.hash).slice(0, 7),
                      onClick: () => onPick(ref.hash),
                    },
                    h('span', { className: 'gst-refName' }, ref.name),
                    ref.current === true ? h('span', { className: 'gst-refHead' }, 'HEAD') : null),
                    switchButton)
                })
              )
          )}),
        h('p', { className: 'gst-refHint' }, t('refs.hint')),
        refs.truncated
          ? h('p', { className: 'gst-refHint' }, t('refs.truncated', { shown, total }))
          : null)
    }

    function CommitGraph({ row, selected }) {
      if (row === null || row === undefined) return null
      const laneColor = (lane) => `var(--gst-lane-${lane % 6})`
      const node = row.node
      return h('svg', {
        className: 'gst-graphSvg',
        width: row.graphWidth,
        height: GRAPH_ROW_HEIGHT,
        viewBox: `0 0 ${row.graphWidth} ${GRAPH_ROW_HEIGHT}`,
        'aria-hidden': 'true',
        focusable: 'false',
      },
      row.edges.map((edge, index) => h('path', {
        key: index,
        d: edge.d,
        fill: 'none',
        stroke: laneColor(edge.lane),
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      })),
      selected
        ? h('circle', {
          cx: node.x, cy: node.y, r: 6.4, fill: 'none',
          stroke: laneColor(node.lane), strokeWidth: 1, opacity: 0.45,
        })
        : null,
      h('circle', {
        cx: node.x,
        cy: node.y,
        r: node.isMerge ? 4.3 : 4.2,
        fill: node.isMerge ? 'var(--dsw-alias-bg-base)' : laneColor(node.lane),
        stroke: laneColor(node.lane),
        strokeWidth: node.isMerge ? 2 : 1.2,
      }))
    }

    function CommitRefChips({ t, refs, limit = 3 }) {
      const list = Array.isArray(refs) ? refs : []
      if (list.length === 0) return null
      const shown = limit > 0 ? list.slice(0, limit) : list
      const hidden = list.length - shown.length
      return h('span', { className: 'gst-commitRefs' },
        shown.map((ref, index) => {
          const chip = refChipOf(ref)
          return h('span', {
            key: ref + ':' + index,
            className: 'gst-refChip gst-refChip-' + chip.kind,
            title: ref,
          }, chip.label)
        }),
        hidden > 0
          ? h('span', {
            className: 'gst-refChip gst-refChip-more',
            title: list.slice(limit).join(', '),
          }, '+' + String(hidden))
          : null)
    }

    function HistoryPanel({
      t, sessionId, snapshot, selectedHash: controlledHash, onSelectHash,
      onBranchFromCommit, branchBusy, onGoToChanges, selectionNonce,
    }) {
      const commits = snapshot.commits
      const [fallbackHash, setFallbackHash] = useState(null)
      const [query, setQuery] = useState('')
      const trimmedQuery = query.trim().toLowerCase()
      const filtering = trimmedQuery !== ''
      const visibleCommits = useMemo(() => {
        return filterCommits(commits, query)
      }, [commits, filtering, trimmedQuery])
      const graph = useMemo(() => {
        if (!filtering) return buildGraphLayout(commits)
        const visibleHashes = new Set(visibleCommits.map((commit) => commit.hash))
        return buildGraphLayout(visibleCommits.map((commit) => ({
          ...commit,
          parents: Array.isArray(commit.parents)
            ? commit.parents.filter((parent) => visibleHashes.has(parent))
            : [],
        })))
      }, [commits, filtering, visibleCommits])
      const effectiveHash = controlledHash ?? fallbackHash ?? (commits.length > 0 ? commits[0].hash : null)
      const [detail, setDetail] = useState(null)
      const [detailLoading, setDetailLoading] = useState(false)
      const [detailError, setDetailError] = useState(null)
      const [detailNonce, setDetailNonce] = useState(0)
      const [patchPath, setPatchPath] = useState(null)
      const [patchLoading, setPatchLoading] = useState(false)
      const [patchError, setPatchError] = useState(null)
      const [patch, setPatch] = useState(null)
      const [patchNonce, setPatchNonce] = useState(0)
      const rowRefs = useRef({})
      const now = Math.floor(Date.now() / 1000)
      const graphRowByHash = useMemo(() => {
        const map = new Map()
        for (const row of graph.rows) map.set(row.hash, row)
        return map
      }, [graph])
      const selectedInList = commits.some((commit) => commit.hash === effectiveHash)

      useEffect(() => {
        setPatchPath(null)
        setPatch(null)
        setPatchError(null)
      }, [effectiveHash])

      useEffect(() => {
        if (controlledHash === null || controlledHash === undefined) return
        const node = rowRefs.current[controlledHash]
        if (node !== undefined && node !== null && typeof node.scrollIntoView === 'function') {
          node.scrollIntoView({ block: 'nearest' })
        }
      }, [controlledHash, filtering, selectionNonce])

      useEffect(() => {
        if (effectiveHash === null) {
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
        rpcRequest({ op: 'commitDetail', sessionId, hash: effectiveHash }, controller.signal).then((value) => {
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
      }, [sessionId, effectiveHash, snapshot.fetchedAt, detailNonce])

      useEffect(() => {
        if (patchPath === null || effectiveHash === null) {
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
        rpcRequest({ op: 'commitDiff', sessionId, hash: effectiveHash, path: patchPath }, controller.signal).then((value) => {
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
      }, [sessionId, effectiveHash, patchPath, snapshot.fetchedAt, patchNonce])

      function pickCommit(hash) {
        if (typeof onSelectHash === 'function') onSelectHash(hash)
        else setFallbackHash(hash)
      }

      function pickFile(path) {
        setPatchPath((current) => (current === path ? null : path))
      }

      function moveRowFocus(event, index) {
        let next = null
        if (event.key === 'ArrowDown') next = Math.min(visibleCommits.length - 1, index + 1)
        else if (event.key === 'ArrowUp') next = Math.max(0, index - 1)
        else if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = visibleCommits.length - 1
        if (next === null) return
        event.preventDefault()
        const target = visibleCommits[next]
        if (target === undefined) return
        pickCommit(target.hash)
        const node = rowRefs.current[target.hash]
        if (node !== undefined && node !== null && typeof node.focus === 'function') node.focus()
      }

      const emptyTitle = t('history.empty')
      if (commits.length === 0) {
        return h('section', {
          className: 'gst-view gst-historyView',
          role: 'region',
          'aria-label': t('tab.history'),
        },
        h('div', { className: 'gst-viewBar' },
          h('h2', { className: 'gst-viewTitle', tabIndex: -1 }, t('tab.history')),
          h('span', { className: 'gst-viewMeta' }, t('history.allBranches'))),
        h('section', { className: 'gst-empty gst-emptyInline' },
          h('div', { className: 'gst-emptyIcon' }, h(BranchGlyph, { size: 26 })),
          h('h2', { className: 'gst-emptyTitle' }, emptyTitle),
          h('p', { className: 'gst-emptyBody' }, t('history.emptyHint')),
          typeof onGoToChanges === 'function'
            ? h('div', { className: 'gst-emptyActions' },
              h('button', {
                type: 'button',
                className: 'gst-btn',
                onClick: onGoToChanges,
              }, t('history.goToChanges')))
            : null))
      }

      const activeDetail = detail !== null && detail.hash === effectiveHash ? detail : null
      const totalCommits = snapshot.commitTotal ?? commits.length

      const table = h('section', {
        className: 'gst-commitTable',
        'aria-label': t('history.graphLabel'),
        style: { '--gst-graph-w': String(graph.graphWidth) + 'px' },
      },
      h('div', { className: 'gst-commitScroll' },
        h('div', { className: 'gst-commitHead' },
          h('span', { className: 'gst-commitCol gst-colGraph' }),
          h('span', { className: 'gst-commitCol gst-colDesc' }, t('history.col.description')),
          h('span', { className: 'gst-commitCol gst-colAuthor' }, t('history.col.author')),
          h('span', { className: 'gst-commitCol gst-colWhen' }, t('history.col.when')),
          h('span', { className: 'gst-commitCol gst-colHash' }, t('history.col.commit'))),
        visibleCommits.length === 0
          ? h('p', { className: 'gst-commitNote gst-commitEmptyNote' }, t('history.noMatches'))
          : visibleCommits.map((commit, index) => {
          const active = commit.hash === effectiveHash
          return h('button', {
            key: commit.hash,
            ref: (node) => {
              if (node !== null && node !== undefined) rowRefs.current[commit.hash] = node
              else delete rowRefs.current[commit.hash]
            },
            type: 'button',
            className: cx('gst-commitRow', active && 'is-active'),
            'aria-pressed': active,
            title: commit.hash + '\n' + (commit.subject || t('history.noSubject')),
            onClick: () => pickCommit(commit.hash),
            onKeyDown: (event) => moveRowFocus(event, index),
          },
          h('span', { className: 'gst-colGraph' },
            h(CommitGraph, {
              row: graphRowByHash.get(commit.hash),
              selected: active,
            })),
          h('span', { className: 'gst-colDesc' },
            h(CommitRefChips, { t, refs: commit.refs, limit: 3 }),
            h('span', { className: 'gst-commitSubject' }, commit.subject || t('history.noSubject')),
            h('span', { className: 'gst-visuallyHidden' }, t('sig.' + commit.signature))),
          h('span', { className: 'gst-colAuthor', title: commit.authorName }, commit.authorName),
          h('span', { className: 'gst-colWhen', title: formatDate(commit.authoredAt) }, timeAgo(commit.authoredAt, now, t)),
          h('code', { className: 'gst-colHash' }, commit.shortHash))
        }),
        totalCommits > commits.length
          ? h('p', { className: 'gst-commitNote' },
            t('history.showingNewest', { shown: commits.length, total: totalCommits }))
          : null))

      let detailNode
      if (detailLoading) {
        detailNode = h('div', { className: 'gst-inspectorState' }, h(LoadingLine, { t, label: t('history.loading') }))
      } else if (detailError !== null) {
        detailNode = h('div', { className: 'gst-inspectorState gst-detailError', role: 'alert' },
          h('p', { className: 'gst-errorTitle' }, t('history.detailError')),
          h('p', { className: 'gst-muted gst-errorMessage' }, errorText(t, detailError.code)),
          h('button', {
            type: 'button', className: 'gst-btn gst-btnSmall',
            onClick: () => setDetailNonce((n) => n + 1),
          }, t('retry')))
      } else if (activeDetail === null) {
        detailNode = h('div', { className: 'gst-inspectorState' },
          h('p', { className: 'gst-muted' }, t('history.detail')))
      } else {
        const signature = activeDetail.signature
        const signatureLines = signature.detail
        detailNode = h('div', { className: 'gst-inspectorBody' },
          h('div', { className: 'gst-detailTop' },
            h('code', { className: 'gst-sha gst-mono' }, activeDetail.shortHash),
            h(SignatureBadge, { t, status: signature.status }),
            h('span', { className: 'gst-detailSpacer' }),
            typeof onBranchFromCommit === 'function'
              ? h('button', {
                type: 'button',
                className: 'gst-btn gst-btnSmall',
                onClick: () => onBranchFromCommit(effectiveHash),
                disabled: branchBusy !== null && branchBusy !== undefined,
              }, t('refs.branchFromCommit'))
              : null),
          h('h2', { className: 'gst-detailTitle' }, activeDetail.subject || t('history.noSubject')),
          h('p', { className: 'gst-detailMeta' },
            activeDetail.authorName + ' · ' + timeAgo(activeDetail.authoredAt, now, t)
            + ' · ' + formatDate(activeDetail.authoredAt)),
          activeDetail.refs.length > 0
            ? h('div', { className: 'gst-detailRefs' }, h(CommitRefChips, { t, refs: activeDetail.refs, limit: 0 }))
            : null,
          activeDetail.body.trim() !== '' && activeDetail.body.trim() !== activeDetail.subject
            ? h('pre', { className: 'gst-commitMessage' }, activeDetail.body.trim())
            : null,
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
              const split = splitFilePath(file.path)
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
                    : h(React.Fragment, null,
                      split.dir !== '' ? h('span', { className: 'gst-fileDir' }, split.dir) : null,
                      h('span', { className: 'gst-fileName' }, split.name))),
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
                  h('button', {
                    type: 'button', className: 'gst-btn gst-btnSmall',
                    onClick: () => setPatchNonce((n) => n + 1),
                  }, t('retry')))
                : patch === null
                  ? null
                  : patch.text.trim() === ''
                    ? h('p', { className: 'gst-hint' }, t('history.patchEmpty'))
                    : h('div', { className: 'gst-patch' },
                      h('div', { className: 'gst-patchHead' }, h('span', { className: 'gst-mono' }, patchPath)),
                      h(DiffBlock, { t, text: patch.text, truncated: patch.truncated, binary: patch.binary })))
      }

      return h('section', {
        className: 'gst-view gst-historyView',
        role: 'region',
        'aria-label': t('tab.history'),
      },
      h('div', { className: 'gst-viewBar' },
        h('div', { className: 'gst-viewBarMain' },
          h('h2', { className: 'gst-viewTitle', tabIndex: -1 }, t('tab.history')),
          h('span', { className: 'gst-viewMeta' },
            filtering
              ? t('history.matchCount', { shown: visibleCommits.length, total: commits.length })
              : t('history.allBranches') + ' · ' + t('history.commitCount', { count: totalCommits }))),
        h('label', { className: 'gst-historyFilter' },
          h('span', { className: 'gst-visuallyHidden' }, t('history.filterPlaceholder')),
          h('input', {
            className: 'gst-input gst-inputSmall',
            type: 'search',
            value: query,
            placeholder: t('history.filterPlaceholder'),
            onChange: (event) => setQuery(event.target.value),
          }))),
      h('div', { className: 'gst-historySplit' },
        table,
        h('aside', { className: 'gst-inspector', 'aria-label': t('history.detail') },
          effectiveHash !== null && !selectedInList
            ? h('p', { className: 'gst-inspectorNotice' }, t('history.outsideWindow', { shown: commits.length }))
            : effectiveHash !== null && filtering && !visibleCommits.some((commit) => commit.hash === effectiveHash)
              ? h('p', { className: 'gst-inspectorNotice' }, t('history.hiddenByFilter'))
              : null,
          detailNode)))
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
      const [aiBusy, setAiBusy] = useState(false)
      const [aiError, setAiError] = useState(null)
      const [aiConfirm, setAiConfirm] = useState(false)
      const pendingFocusRef = useRef(null)
      const filePaneRef = useRef(null)
      const summaryRef = useRef(null)
      const composerHeadingRef = useRef(null)
      const commitHintIdRef = useRef(null)
      const snapshotRef = useRef(snapshot)
      snapshotRef.current = snapshot
      if (commitHintIdRef.current === null) {
        commitHintSeq += 1
        commitHintIdRef.current = 'gst-commit-hint-' + String(commitHintSeq)
      }
      const commitHintId = commitHintIdRef.current

      const groups = useMemo(() => groupChanges(files), [files])
      const headExists = snapshot.head !== null && snapshot.head !== undefined
        && snapshot.head.oid !== null && snapshot.head.oid !== undefined
      const stagedCount = groups.staged.length
      const unstagedCount = groups.working.filter((file) => file.conflict !== true).length
      const conflictCount = Number(snapshot.changes.counts.conflicts) || 0
      const hasConflicts = conflictCount > 0 || groups.working.some((file) => file.conflict)
      const conflictBadgeCount = Math.max(conflictCount, groups.working.filter((file) => file.conflict === true).length)
      const amendActive = amend === true && headExists
      const commitMessage = buildCommitMessage(summary, description)
      const formBusy = commitBusy || stageBusy !== null || aiBusy
      const commitDisabled = commitBusy || stageBusy !== null || aiBusy || hasConflicts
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
        const pending = pendingFocusRef.current
        if (pending === null) return
        pendingFocusRef.current = null
        if (typeof document === 'undefined') return
        const pane = filePaneRef.current
        let target = null
        if (pending.kind === 'file' && pane !== null) {
          const rows = Array.from(pane.querySelectorAll('.gst-changeItem .gst-changeSelect'))
          target = pending.path === null || pending.path === undefined
            ? null
            : rows.find((node) => node.getAttribute('data-path') === pending.path) ?? null
          if (target === null) target = pane.querySelector('.gst-changeItem.is-active .gst-changeSelect')
        } else if (pending.kind === 'bulk' && pane !== null) {
          target = pane.querySelector('button[data-bulk="' + pending.after + '"]')
        } else if (pending.kind === 'commit') {
          target = summaryRef.current ?? composerHeadingRef.current
        }
        if (target !== null && target !== undefined && typeof target.focus === 'function') target.focus()
      }, [snapshot.fetchedAt])

      useEffect(() => {
        setPickedPath(null)
        setCommitError(null)
        setAiConfirm(false)
        setAiError(null)
      }, [snapshot.head?.oid, snapshot.head?.branch])

      useEffect(() => {
        if (stagedCount === 0 || hasConflicts) setAiConfirm(false)
      }, [stagedCount, hasConflicts])

      async function runStage(op, payload, busyKey) {
        if (stageBusy !== null || commitBusy || aiBusy) return
        if (typeof claimMutation === 'function' && !claimMutation('changes')) {
          setStageError({ code: 'action-busy', message: '' })
          return
        }
        setStageError(null)
        const isBulk = busyKey === 'stageAll' || busyKey === 'unstageAll'
        pendingFocusRef.current = isBulk
          ? {
            kind: 'bulk',
            after: busyKey === 'stageAll' ? 'unstageAll' : 'stageAll',
            op: busyKey,
          }
          : { kind: 'file', path: Array.isArray(payload.paths) ? payload.paths[0] : null }
        setStageBusy(busyKey)
        try {
          await rpcRequest({ op, sessionId, ...payload })
          if (typeof onChanged === 'function') onChanged()
        } catch (error) {
          const pending = pendingFocusRef.current
          pendingFocusRef.current = null
          setStageError(actionErrorOf(error))
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const pane = filePaneRef.current
              if (pane === null) return
              let target = null
              if (pending !== null && pending.kind === 'file' && pending.path) {
                const rows = Array.from(pane.querySelectorAll('.gst-changeItem .gst-changeSelect'))
                target = rows.find((node) => node.getAttribute('data-path') === pending.path) ?? null
              } else if (pending !== null && pending.kind === 'bulk' && pending.op) {
                target = pane.querySelector('button[data-bulk="' + pending.op + '"]')
              }
              if (target !== null && target !== undefined && typeof target.focus === 'function') target.focus()
            })
          }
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
        pendingFocusRef.current = { kind: 'commit' }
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
          pendingFocusRef.current = null
          setCommitError(actionErrorOf(error))
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const node = summaryRef.current ?? composerHeadingRef.current
              if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
            })
          }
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
        if (aiError !== null) setAiError(null)
      }

      function editDescription(value) {
        setDescription(value)
        if (commitError !== null) setCommitError(null)
        if (aiError !== null) setAiError(null)
      }

      async function requestAiSuggestion() {
        if (aiBusy || stagedCount === 0 || hasConflicts || formBusy) return
        if (typeof claimMutation === 'function' && !claimMutation('changes')) {
          setAiError({ code: 'action-busy', message: '' })
          return
        }
        const startFingerprint = stagedFingerprintOf(snapshotRef.current)
        setAiError(null)
        setAiBusy(true)
        try {
          const value = await rpcRequest({ op: 'suggestCommitMessage', sessionId })
          if (stagedFingerprintOf(snapshotRef.current) !== startFingerprint) {
            setAiError({ code: 'ai-stale', message: '' })
            return
          }
          setSummary(String(value?.summary ?? ''))
          setDescription(String(value?.description ?? ''))
          if (commitError !== null) setCommitError(null)
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const node = summaryRef.current
              if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
            })
          }
        } catch (error) {
          setAiError(actionErrorOf(error))
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const node = composerHeadingRef.current
              if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
            })
          }
        } finally {
          if (typeof releaseMutation === 'function') releaseMutation('changes')
          setAiBusy(false)
        }
      }

      function clickAiSuggestion() {
        if (aiBusy || stagedCount === 0 || hasConflicts) return
        if (summary.trim() !== '' || description.trim() !== '') {
          setAiConfirm(true)
          return
        }
        void requestAiSuggestion()
      }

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

      const isClean = !commitBusy && stageBusy === null && files.length === 0 && !hasConflicts
        && summary.trim() === '' && description.trim() === '' && !amendActive && commitError === null

      if (isClean) {
        return h('section', {
          className: 'gst-view gst-workingView',
          role: 'region',
          'aria-label': t('tab.changes'),
        },
        h('div', { className: 'gst-viewBar' },
          h('h2', { className: 'gst-viewTitle', tabIndex: -1 }, t('tab.changes'))),
        h('div', { className: 'gst-cleanStage' },
          h('span', { className: 'gst-cleanStageIcon', 'aria-hidden': 'true' }, h(CheckCircleGlyph, { size: 28 })),
          h('h3', {
            className: 'gst-cleanStageTitle',
            ref: composerHeadingRef,
            tabIndex: -1,
          }, t('changes.empty')),
          h('p', { className: 'gst-cleanStageHint' }, t('commit.cleanHint')),
          headExists
            ? h('button', {
              type: 'button',
              className: 'gst-btn gst-cleanAmend',
              onClick: () => {
                setAmend(true)
                if (commitError !== null) setCommitError(null)
                if (typeof requestAnimationFrame === 'function') {
                  requestAnimationFrame(() => {
                    const node = summaryRef.current
                    if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
                  })
                }
              },
            }, t('commit.amendCleanAction'))
            : null))
      }

      function fileRow(file, groupKey, action) {
        const state = fileStateOf(file)
        const busyKey = action + ':' + file.path
        const busy = stageBusy === busyKey
        const resolving = file.conflict === true && action === 'stage'
        const actionLabel = resolving
          ? t('changes.resolveFile', { path: file.path })
          : action === 'stage'
            ? t('changes.stageFile', { path: file.path })
            : t('changes.unstageFile', { path: file.path })
        const split = splitFilePath(file.path)
        return h('div', {
          key: groupKey + ':' + file.path,
          className: cx('gst-changeItem', file.conflict === true && 'is-conflict', file.path === selectedPath && 'is-active'),
        },
        h('button', {
          type: 'button',
          className: 'gst-fileRow gst-changeSelect',
          'data-path': file.path,
          'aria-pressed': file.path === selectedPath,
          onClick: () => setPickedPath(file.path),
        },
        h(FileBadge, { t, state }),
        h('span', { className: 'gst-filePath' },
          file.origPath !== null && file.origPath !== undefined
            ? file.origPath + ' → ' + file.path
            : h(React.Fragment, null,
              split.dir !== '' ? h('span', { className: 'gst-fileDir' }, split.dir) : null,
              h('span', { className: 'gst-fileName' }, split.name))),
        file.additions !== null && file.additions !== undefined && !file.binary
          ? h('span', { className: 'gst-fileStat' },
            h('span', { className: 'gst-add' }, '+' + String(file.additions)),
            ' ',
            h('span', { className: 'gst-del' }, '−' + String(file.deletions)))
          : (file.binary ? h('span', { className: 'gst-fileStat gst-muted' }, 'bin') : null)),
        h('button', {
          type: 'button',
          className: cx('gst-rowAction', resolving && 'gst-rowActionResolve'),
          onClick: () => {
            setPickedPath(file.path)
            void runStage(action === 'stage' ? 'stage' : 'unstage', { paths: [file.path] }, busyKey)
          },
          disabled: stageBusy !== null || commitBusy || aiBusy,
          'aria-label': actionLabel,
          'aria-busy': busy,
          title: actionLabel,
        }, busy
          ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' })
          : (resolving ? t('changes.resolve') : (action === 'stage' ? t('changes.stage') : t('changes.unstage')))))
      }

      function fileGroup({ key, title, items, action, bulkOp, bulkLabel, bulkEnabled }) {
        if (items.length === 0) return null
        const bulkBusy = stageBusy === bulkOp
        return h('section', { key, className: 'gst-fileGroup', 'aria-label': title },
          h('div', { className: 'gst-fileGroupHead' },
            h('h3', { className: 'gst-fileGroupTitle' },
              h('span', { className: 'gst-groupLabel' }, title),
              h('span', {
                className: cx(
                  'gst-count',
                  action === 'stage'
                    ? (hasConflicts ? 'gst-count-conflict' : 'gst-count-attention')
                    : 'gst-count-staged',
                ),
              }, String(items.length))),
            h('button', {
              type: 'button',
              className: 'gst-miniBtn',
              onClick: () => { void runStage(bulkOp, {}, bulkOp) },
              disabled: stageBusy !== null || commitBusy || aiBusy || !bulkEnabled,
              'aria-busy': bulkBusy,
              title: hasConflicts ? t('changes.conflictBulkHint') : bulkLabel,
              'data-bulk': bulkOp,
            }, bulkBusy
              ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' })
              : bulkLabel)),
          h('div', { className: 'gst-fileList' },
            items.map((file) => fileRow(file, key, action))))
      }

      const workingFiles = [...groups.working].sort((left, right) =>
        Number(Boolean(right.conflict)) - Number(Boolean(left.conflict)))

      const conflictBanner = hasConflicts
        ? h('div', { className: 'gst-conflictBanner', role: 'status' },
          h('span', { className: 'gst-conflictMark', 'aria-hidden': 'true' }),
          h('span', null, t('changes.conflictBulkHint')))
        : null

      const filePane = h('section', {
        className: 'gst-filePane',
        ref: filePaneRef,
        'aria-label': t('changes.list'),
      },
        stageError !== null
          ? h(ActionError, {
            t,
            message: t('changes.actionFailed'),
            error: stageError,
            onDismiss: () => setStageError(null),
          })
          : null,
        conflictBanner,
        files.length === 0
          ? h('div', { className: 'gst-cleanState' },
            h('div', { className: 'gst-emptyIcon' }, h(ChangesGlyph, { size: 24 })),
            h('h3', { className: 'gst-emptyTitle' }, t('changes.empty')),
            h('p', { className: 'gst-emptyBody' }, t('changes.emptyHint')))
          : h(React.Fragment, null,
            fileGroup({
              key: 'working',
              title: t('changes.workingGroup'),
              items: workingFiles,
              action: 'stage',
              bulkOp: 'stageAll',
              bulkLabel: t('changes.stageAll'),
              bulkEnabled: !hasConflicts && workingFiles.some((file) => !file.conflict),
            }),
            fileGroup({
              key: 'staged',
              title: t('changes.stagedGroup'),
              items: groups.staged,
              action: 'unstage',
              bulkOp: 'unstageAll',
              bulkLabel: t('changes.unstageAll'),
              bulkEnabled: !hasConflicts && stagedCount > 0,
            })))

      let diffNode
      if (diffLoading) {
        diffNode = h(LoadingLine, { t, label: t('changes.loading') })
      } else if (diffError !== null) {
        diffNode = h('div', { className: 'gst-detailError', role: 'alert' },
          h('p', { className: 'gst-errorTitle' }, t('changes.error')),
          h('p', { className: 'gst-muted gst-errorMessage' }, errorText(t, diffError.code)),
          h('button', {
            type: 'button', className: 'gst-btn gst-btnSmall',
            onClick: () => setDiffNonce((n) => n + 1),
          }, t('retry')))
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

      const selectedSplit = selectedPath === null ? null : splitFilePath(selectedPath)
      const stageChips = []
      if (selectedFile !== null) {
        if (selectedFile.untracked) stageChips.push('untracked')
        if (selectedFile.conflict) stageChips.push('conflict')
        if (selectedFile.staged) stageChips.push('staged')
        if (selectedFile.unstaged) stageChips.push('unstaged')
      }

      const diffPane = h('aside', { className: 'gst-inspector gst-diffPane', 'aria-label': t('changes.detail') },
        selectedFile === null
          ? h('div', { className: 'gst-inspectorState' },
            h('p', { className: 'gst-muted' }, t(files.length === 0 ? 'changes.emptyHint' : 'changes.selectHint')))
          : h(React.Fragment, null,
            h('div', { className: 'gst-diffHead' },
              h('div', { className: 'gst-diffFileTop' },
                h(FileBadge, { t, state: fileStateOf(selectedFile) }),
                h('span', { className: 'gst-diffPath', title: selectedPath },
                  h('span', { className: 'gst-fileDir' }, selectedSplit.dir),
                  h('span', { className: 'gst-fileName' }, selectedSplit.name)),
                selectedFile.additions !== null && selectedFile.additions !== undefined && !selectedFile.binary
                  ? h('span', { className: 'gst-fileStat' },
                    h('span', { className: 'gst-add' }, '+' + String(selectedFile.additions)),
                    ' ',
                    h('span', { className: 'gst-del' }, '−' + String(selectedFile.deletions)))
                  : null),
              h('div', { className: 'gst-stageChips' },
                stageChips.map((kind) => h('span', {
                  key: kind,
                  className: 'gst-stageChip gst-stageChip-' + kind,
                }, t('changes.stage.' + kind))))),
            h('div', { className: 'gst-diffBody' }, diffNode)))

      const commitDock = h('form', {
          className: 'gst-composer gst-commitDock',
          'aria-label': t('commit.region'),
          onSubmit: (event) => {
            event.preventDefault()
            void runCommit()
          },
        },
        h('div', { className: 'gst-composerHead gst-dockHead' },
          h('h3', {
            className: 'gst-dockTitle',
            ref: composerHeadingRef,
            tabIndex: -1,
          }, t('commit.title')),
          h('div', { className: 'gst-dockHeadActions' },
            stagedCount > 0
              ? h('span', { className: 'gst-stagedPill', title: t('changes.counts.staged') },
                h('span', { className: 'gst-stagedDot', 'aria-hidden': 'true' }),
                t('commit.stagedCount', { count: stagedCount }))
              : null,
            h('button', {
              type: 'button',
              className: cx('gst-btn gst-btnSmall gst-aiSuggest', aiBusy && 'is-busy'),
              onClick: clickAiSuggestion,
              disabled: stagedCount === 0 || hasConflicts || formBusy,
              'aria-busy': aiBusy,
              title: hasConflicts
                ? t('commit.aiConflict')
                : stagedCount === 0 ? t('commit.aiNoStaged') : t('commit.aiTitle'),
            },
            aiBusy
              ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' })
              : h(AiGlyph, { size: 14 }),
            h('span', null, aiBusy ? t('commit.aiSuggesting') : t('commit.aiSuggest'))))),
        h(ActionError, {
          t,
          message: t('commit.failed'),
          error: commitError,
          onDismiss: () => setCommitError(null),
        }),
        h(ActionError, {
          t,
          message: t('commit.aiFailed'),
          error: aiError,
          onDismiss: () => setAiError(null),
        }),
        h('div', { className: 'gst-composerFields gst-dockFields' },
          h('label', { className: 'gst-field' },
            h('span', { className: 'gst-fieldLabel' },
              h('span', null, t('commit.summary')),
              h('span', { className: 'gst-fieldMeta' }, t('commit.required'))),
            h('input', {
              className: 'gst-input',
              ref: summaryRef,
              type: 'text',
              name: 'commit-summary',
              value: summary,
              placeholder: t('commit.summaryPlaceholder'),
              disabled: formBusy,
              maxLength: 200,
              autoComplete: 'off',
              'aria-required': 'true',
              onChange: (event) => editSummary(event.target.value),
              onKeyDown: onComposerKeyDown,
            })),
          h('label', { className: 'gst-field' },
            h('span', { className: 'gst-fieldLabel' },
              h('span', null, t('commit.description')),
              h('span', { className: 'gst-fieldMeta' }, t('commit.optional'))),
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
        h('div', { className: 'gst-dockFooter' },
          h('div', { className: 'gst-dockOptions' },
            headExists
              ? h('label', { className: 'gst-checkboxRow' },
                h('input', {
                  type: 'checkbox',
                  className: 'gst-checkbox',
                  checked: amendActive,
                  disabled: formBusy,
                  onChange: (event) => {
                    const next = event.target.checked
                    setAmend(next)
                    if (commitError !== null) setCommitError(null)
                    if (!next && files.length === 0 && summary.trim() === '' && description.trim() === ''
                      && typeof requestAnimationFrame === 'function') {
                      requestAnimationFrame(() => {
                        const node = composerHeadingRef.current
                        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
                      })
                    }
                  },
                }),
                h('span', null, t('commit.amend')))
              : null,
            amendActive
              ? h('span', { className: 'gst-dockOptionHint' }, t('commit.amendHint'))
              : null),
          h('div', { className: 'gst-dockSubmitWrap' },
            h('span', {
              className: 'gst-dockMessage',
              id: commitHintId,
              role: 'status',
            }, composerHint),
            h('button', {
              type: 'submit',
              className: 'gst-btn gst-btnPrimary gst-composerSubmit gst-commitBtn',
              disabled: commitDisabled,
              'aria-busy': commitBusy,
              'aria-describedby': commitHintId,
            },
            commitBusy ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' }) : null,
            h('span', null, commitBusy
              ? t('commit.working')
              : t(commitButtonKey(stagedCount, amendActive, headExists), { count: stagedCount }))))))

      return h(React.Fragment, null,
        h('section', {
          className: 'gst-view gst-workingView',
        role: 'region',
        'aria-label': t('tab.changes'),
      },
      h('div', { className: 'gst-viewBar' },
        h('h2', { className: 'gst-viewTitle', tabIndex: -1 }, t('tab.changes')),
        h('div', { className: 'gst-changeSummary', role: 'status' },
          hasConflicts
            ? h('span', { className: 'gst-statusPill is-conflict' },
              h('span', { className: 'gst-statusDot', 'aria-hidden': 'true' }),
              t('changes.conflictCount', { count: conflictBadgeCount }))
            : null,
          unstagedCount > 0
            ? h('span', { className: 'gst-statusPill is-attention' },
              h('span', { className: 'gst-statusDot', 'aria-hidden': 'true' }),
              t('changes.unstagedCount', { count: unstagedCount }))
            : null,
          stagedCount > 0
            ? h('span', { className: 'gst-statusPill is-staged' },
              h('span', { className: 'gst-statusDot', 'aria-hidden': 'true' }),
              t('changes.stagedCount', { count: stagedCount }))
            : null)),
      h('div', { className: 'gst-workingBody' },
        h('div', { className: 'gst-workingSplit' }, filePane, diffPane),
        commitDock),
      snapshot.changes.truncated
        ? h('p', { className: 'gst-viewNote' },
          t('changes.truncatedList', { shown: files.length, total: snapshot.changes.total }))
        : null),
      aiConfirm
        ? h(ConfirmDialog, {
          t,
          title: t('commit.aiReplaceTitle'),
          body: t('commit.aiReplaceBody'),
          confirmLabel: t('commit.aiReplaceConfirm'),
          busyLabel: t('commit.aiSuggesting'),
          busy: aiBusy,
          onConfirm: () => {
            setAiConfirm(false)
            void requestAiSuggestion()
          },
          onCancel: () => { if (!aiBusy) setAiConfirm(false) },
        })
        : null)
    }

    /* ------------------------------ signatures & credentials ------------------------------ */

    function helperScopeLabel(t, scope) {
      const known = ['system', 'global', 'local', 'worktree', 'command']
      return known.includes(scope) ? t('scope.' + scope) : t('scope.unknown')
    }

    function projectCredentialValue(realm, overrides, credentials) {
      const raw = overrides?.[realm]
      if (raw === 'none') return 'none'
      return typeof raw === 'string' && credentials.some((item) => item.id === raw && item.realm === realm) ? raw : ''
    }

    function projectCredentialAutoLabel(t, realm, credentials, defaultCredentialId) {
      const matching = credentials.filter((item) => item.realm === realm)
      const defaultMatch = matching.find((item) => item.id === defaultCredentialId)
      if (defaultMatch !== undefined) return t('projectAuth.autoDefault', { name: credentialNameOf(defaultMatch) })
      if (matching.length === 1) return t('projectAuth.autoSingle', { name: credentialNameOf(matching[0]) })
      if (matching.length > 1) return t('projectAuth.autoMultiple')
      return t('projectAuth.autoNone')
    }

    /**
     * Per-project credential choice for the repository's HTTPS remote realms.
     * One selector per realm keeps different hosts (and fetch vs push URLs)
     * independent; nothing here can send a credential to a realm it doesn't own.
     */
    function ProjectCredentialsCard({ t, sessionId, snapshot, active = true }) {
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState(null)
      const [credentials, setCredentials] = useState([])
      const [defaultCredentialId, setDefaultCredentialId] = useState(null)
      const [realms, setRealms] = useState([])
      const [overrides, setOverrides] = useState({})
      const [savingRealm, setSavingRealm] = useState(null)
      const [notice, setNotice] = useState(null)
      const [reloadKey, setReloadKey] = useState(0)

      useEffect(() => {
        if (sessionId === undefined || sessionId === null) {
          setLoading(false)
          setCredentials([])
          setDefaultCredentialId(null)
          setRealms([])
          setOverrides({})
          return undefined
        }
        if (active !== true) return undefined
        let alive = true
        const controller = new AbortController()
        setLoading(true)
        setLoadError(null)
        Promise.all([
          rpcRequest({ op: 'credentialList' }, controller.signal),
          rpcRequest({ op: 'projectAuthGet', sessionId }, controller.signal),
        ]).then(([list, project]) => {
          if (!alive) return
          setCredentials(Array.isArray(list?.items) ? list.items : [])
          setDefaultCredentialId(typeof project?.defaultCredentialId === 'string'
            ? project.defaultCredentialId
            : (typeof list?.defaultCredentialId === 'string' ? list.defaultCredentialId : null))
          setRealms(Array.isArray(project?.realms) ? project.realms : [])
          setOverrides(project?.overrides !== null && typeof project?.overrides === 'object' && !Array.isArray(project.overrides)
            ? project.overrides
            : {})
          setLoading(false)
        }).catch((error) => {
          if (!alive) return
          setLoadError(actionErrorOf(error))
          setLoading(false)
        })
        return () => {
          alive = false
          controller.abort()
        }
      }, [sessionId, snapshot?.fetchedAt, reloadKey, active])

      async function changeRealm(realm, raw) {
        if (savingRealm !== null) return
        setSavingRealm(realm)
        setNotice(null)
        try {
          const value = await rpcRequest({
            op: 'projectAuthSet',
            sessionId,
            realm,
            value: raw === '' ? null : raw,
          })
          setOverrides(value?.overrides !== null && typeof value?.overrides === 'object' && !Array.isArray(value.overrides)
            ? value.overrides
            : {})
          setNotice({ tone: 'ok', key: 'projectAuth.saved' })
        } catch (error) {
          setNotice(actionFailureNotice(error))
        } finally {
          setSavingRealm(null)
        }
      }

      let body
      if (loading) {
        body = h('div', { className: 'gst-projectAuthState' },
          h(LoadingLine, { t, label: t('projectAuth.loading') }))
      } else if (loadError !== null) {
        body = h('div', { className: 'gst-projectAuthState' },
          h(ActionError, {
            t,
            message: t('projectAuth.loadFailed'),
            error: loadError,
            onDismiss: () => setLoadError(null),
          }),
          h('button', {
            type: 'button',
            className: 'gst-btn gst-btnSmall',
            onClick: () => setReloadKey((value) => value + 1),
          }, t('retry')))
      } else if (realms.length === 0) {
        body = h('p', { className: 'gst-muted gst-projectAuthEmpty' }, t('projectAuth.noHttpsRemotes'))
      } else {
        body = h('div', { className: 'gst-projectAuthList' },
          realms.map((target, index) => {
            const realm = target?.realm
            if (typeof realm !== 'string' || realm === '') return null
            const matching = credentials.filter((item) => item.realm === realm)
            const selected = projectCredentialValue(realm, overrides, credentials)
            const remotes = Array.isArray(target.remotes) ? target.remotes : []
            const remoteText = remotes.map((remote) => {
              const directions = Array.isArray(remote?.directions) ? remote.directions : []
              return String(remote?.name ?? '') + (directions.length > 0 ? ' (' + directions.join(' / ') + ')' : '')
            }).join(' · ')
            const selectId = 'gst-project-auth-' + index
            return h('div', { className: 'gst-projectAuthRow', key: realm },
              h('div', { className: 'gst-projectAuthInfo' },
                h('div', { className: 'gst-projectAuthRealmLine' },
                  h('code', { className: 'gst-projectAuthRealm' }, realm),
                  matching.length === 0
                    ? h('span', { className: 'gst-projectAuthNoCred' }, t('projectAuth.noCredentialForRealm'))
                    : null),
                remoteText !== ''
                  ? h('span', { className: 'gst-projectAuthRemotes' }, remoteText)
                  : null),
              h('div', { className: 'gst-projectAuthControl' },
                h('label', { className: 'gst-visuallyHidden', htmlFor: selectId },
                  t('projectAuth.realmLabel', { realm })),
                h('select', {
                  id: selectId,
                  className: 'gst-input gst-projectAuthSelect',
                  value: selected,
                  disabled: savingRealm !== null,
                  'aria-busy': savingRealm === realm ? 'true' : undefined,
                  onChange: (event) => { void changeRealm(realm, event.target.value) },
                },
                h('option', { value: '' }, projectCredentialAutoLabel(t, realm, credentials, defaultCredentialId)),
                h('option', { value: 'none' }, t('projectAuth.gitOnly')),
                matching.map((item) => h('option', { key: item.id, value: item.id },
                  credentialOptionLabel(item) + (item.id === defaultCredentialId ? t('projectAuth.defaultSuffix') : ''))))))
          }))
      }

      return h('section', {
        className: 'gst-card gst-authCard gst-projectAuthCard',
        'aria-labelledby': 'gst-projectAuth-title',
      },
      h('div', { className: 'gst-cardTop' },
        h('span', { className: 'gst-sectionLabel gst-sectionLabelInline' }, t('projectAuth.kicker')),
        h('button', {
          type: 'button',
          className: 'gst-btn gst-btnSmall gst-projectAuthManage',
          onClick: () => { openSettingsPanel() },
        }, h(KeyGlyph, { size: 13 }), t('projectAuth.manage'))),
      h('h2', { className: 'gst-cardTitle', id: 'gst-projectAuth-title' }, t('projectAuth.title')),
      h('p', { className: 'gst-cardBody' }, t('projectAuth.desc')),
      h(FeedbackBanner, { t, feedback: notice, onDismiss: () => setNotice(null) }),
      body,
      h('p', { className: 'gst-hint gst-projectAuthFooter' }, t('projectAuth.footer')))
    }

    function AuthPanel({ t, snapshot, sessionId, active = true }) {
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

      return h('section', {
        className: 'gst-view gst-authView',
        role: 'region',
        'aria-label': t('tab.auth'),
      },
      h('div', { className: 'gst-viewBar' },
        h('h2', { className: 'gst-viewTitle', tabIndex: -1 }, t('tab.auth'))),
      h('div', { className: 'gst-authScroll' },
        sessionId !== undefined && sessionId !== null
          ? h(ProjectCredentialsCard, { t, sessionId, snapshot, active })
          : null,
        h('p', { className: 'gst-lede' }, t('auth.lede')),
        h('div', { className: 'gst-authGrid' }, credentialCard, signingCard),
        h('div', { className: 'gst-callout' }, t('auth.safetyCallout'))))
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

    function PendingChangesBar({ t, count, conflicts, onReview }) {
      if (!(Number(count) > 0)) return null
      const urgent = Number(conflicts) > 0
      return h('div', {
        className: cx('gst-pendingBar', urgent && 'is-conflict'),
      },
      h('span', { className: 'gst-pendingDot is-pulsing', 'aria-hidden': 'true' }),
      h('span', { className: 'gst-pendingText', role: 'status' },
        urgent ? t('attention.bannerConflict', { count: Number(conflicts) }) : t('attention.banner', { count: Number(count) })),
      h('button', {
        type: 'button',
        className: 'gst-btn gst-btnSmall gst-pendingReview',
        onClick: onReview,
      }, t('attention.review')))
    }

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
      const [view, setView] = useState('history')
      const [showPath, setShowPath] = useState(false)
      const [feedback, setFeedback] = useState(null)
      const [pickedHash, setPickedHash] = useState(null)
      const [pickNonce, setPickNonce] = useState(0)
      const [branchBusy, setBranchBusy] = useState(null)
      const [branchError, setBranchError] = useState(null)
      const [branchForm, setBranchForm] = useState(null)
      const [pendingSwitch, setPendingSwitch] = useState(null)
      const mutationRef = useRef(null)
      const focusBranchRef = useRef(false)
      const lastHeadKeyRef = useRef('')

      useEffect(() => {
        setFeedback(null)
        setShowPath(false)
        setView('history')
        setPickedHash(null)
        setPickNonce(0)
        setBranchBusy(null)
        setBranchError(null)
        setBranchForm(null)
        setPendingSwitch(null)
        mutationRef.current = null
      }, [sessionId])

      useEffect(() => {
        if (feedback === null || feedback.tone === 'error') return undefined
        const timer = setTimeout(() => setFeedback(null), 6000)
        return () => clearTimeout(timer)
      }, [feedback])

      useEffect(() => {
        if (typeof document === 'undefined') return undefined
        function onKeyDown(event) {
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
          const target = event.target
          const tag = target !== null && target !== undefined ? String(target.tagName ?? '') : ''
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true) return
          if (document.querySelector('.gst-page .gst-modalBackdrop') !== null) return
          const digit = event.code === 'Digit1' || event.key === '1'
            ? '1'
            : event.code === 'Digit2' || event.key === '2'
              ? '2'
              : event.code === 'Digit3' || event.key === '3' ? '3' : null
          const next = digit === '1' ? 'history' : digit === '2' ? 'changes' : digit === '3' ? 'auth' : null
          if (next === null) return
          event.preventDefault()
          setView(next)
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const slot = document.querySelector('.gst-page .gst-viewSlot:not([hidden])')
              const title = slot === null ? null : slot.querySelector('.gst-viewTitle')
              if (title !== null && title !== undefined && typeof title.focus === 'function') title.focus()
            })
          }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [])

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
        ? String(sessionId ?? '') + ':' + String(data.repo?.root ?? '') + ':' + String(data.head?.branch ?? 'detached')
          + ':' + String(data.head?.oid ?? 'unborn')
        : ''
      const changesKey = ok
        ? 'changes:' + String(sessionId ?? '') + ':' + String(data.repo?.root ?? '')
        : 'changes'
      const dirtyCount = ok ? (data.changes?.total ?? 0) : 0
      const conflictCount = ok ? Number(data.changes?.counts?.conflicts) || 0 : 0
      const headChanged = ok && headKey !== lastHeadKeyRef.current
      const currentPickedHash = headChanged ? null : pickedHash
      const activeHash = currentPickedHash ?? (ok && data.commits.length > 0 ? data.commits[0].hash : null)

      useEffect(() => {
        lastHeadKeyRef.current = headKey
        setPickedHash(null)
      }, [headKey])

      useEffect(() => {
        if (!focusBranchRef.current) return
        focusBranchRef.current = false
        if (typeof document === 'undefined') return
        const node = document.querySelector('.gst-page .gst-refItem[data-current-branch="true"]')
        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
      }, [headKey])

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
        if (!claimMutation('branch')) {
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
          focusBranchRef.current = true
          notify('refs.branchCreated', { branch: value?.branch ?? name })
          refresh()
        } catch (error) {
          setBranchError(actionErrorOf(error))
        } finally {
          releaseMutation('branch')
          setBranchBusy(null)
        }
      }

      async function switchTo(branch, confirmedDirty = false) {
        if (branchBusy !== null) return
        if (!claimMutation('branch')) {
          setBranchError({ code: 'action-busy', message: '' })
          setPendingSwitch(null)
          return
        }
        setBranchBusy('switch:' + branch)
        setBranchError(null)
        try {
          await rpcRequest({ op: 'checkout', sessionId, branch, confirmDirty: confirmedDirty === true })
          focusBranchRef.current = true
          notify('refs.branchSwitched', { branch })
          refresh()
        } catch (error) {
          const failure = actionErrorOf(error)
          setBranchError(failure)
          if (failure.code === 'checkout-needs-confirm') refresh()
        } finally {
          releaseMutation('branch')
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

      function pickFromSidebar(hash) {
        setPickedHash(hash)
        setPickNonce((value) => value + 1)
        setView('history')
      }

      let content = null
      if (ok) {
        content = h(React.Fragment, null,
          h('div', { className: 'gst-workspace' },
            h(WorkspaceSidebar, {
              key: 'sidebar:' + String(sessionId ?? '') + ':' + String(data.repo?.root ?? ''),
              t,
              data,
              view,
              setView,
              selectedHash: activeHash,
              onPickCommit: pickFromSidebar,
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
            h('main', { className: 'gst-main' },
              h(FeedbackBanner, { t, feedback, onDismiss: () => setFeedback(null) }),
              view !== 'changes'
                ? h(PendingChangesBar, {
                  t,
                  count: dirtyCount,
                  conflicts: conflictCount,
                  onReview: () => setView('changes'),
                })
                : null,
              h('div', { className: 'gst-viewSlot', hidden: view !== 'history' },
                h(HistoryPanel, {
                  key: 'history:' + headKey,
                  t,
                  sessionId,
                  snapshot: data,
                  selectedHash: currentPickedHash,
                  selectionNonce: pickNonce,
                  onSelectHash: setPickedHash,
                  onBranchFromCommit: openBranchForm,
                  branchBusy,
                  onGoToChanges: () => setView('changes'),
                })),
              h('div', { className: 'gst-viewSlot', hidden: view !== 'changes' },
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
              h('div', { className: 'gst-viewSlot', hidden: view !== 'auth' },
                h(AuthPanel, { t, snapshot: data, sessionId, active: view === 'auth' })))),
          pendingSwitch !== null
            ? h(ConfirmDialog, {
              t,
              title: t('refs.switchConfirmTitle'),
              body: t('refs.switchConfirmBody', {
                from: branchNameOf(t, data.head),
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
      } else {
        let stateBody = null
        if (sessionId === undefined || sessionId === null) {
          stateBody = h(NoSessionState, { t })
        } else if (data === null && activeFailure === null) {
          stateBody = h('div', { className: 'gst-pageLoading' }, h(LoadingLine, { t }))
        } else if (activeFailure !== null) {
          stateBody = h(ErrorState, { t, code: activeFailure.code, message: activeFailure.message, onRetry: refresh })
        } else if (data.state === 'not-git') {
          stateBody = h(NotGitState, { t, cwd: data.cwd, onRetry: refresh, showPath, setShowPath })
        } else if (data.state === 'error') {
          stateBody = h(ErrorState, { t, code: data.error.code, message: data.error.message, onRetry: refresh })
        } else {
          stateBody = h(ErrorState, { t, code: 'internal', message: '', onRetry: refresh })
        }
        content = h('div', { className: 'gst-stateArea' },
          h('div', { className: 'gst-stateContent' }, stateBody))
      }

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', {
          className: cx('gst-page', props.inConversation === true && 'gst-pageInConversation'),
          ...(props.inConversation === true ? { 'data-conversation-composer-overlay': '' } : {}),
        },
        h(PageHeader, {
          t, sessionId, data, workspace, busy: loading,
          canRefresh: sessionId !== undefined && sessionId !== null,
          onRefresh: refresh,
          onChanged: refresh,
          onFeedback: reportFeedback,
          claimMutation,
          releaseMutation,
        }),
        content))
    }

    /* ------------------------------ settings (main panel) ------------------------------ */

    function SecurityModelPanel({ t, hidden }) {
      const flow = ['settings.flowStore', 'settings.flowMatch', 'settings.flowHelper', 'settings.flowScope']
      const feature = (Glyph, titleKey, textKey) => h('article', { className: 'gst-securityFeature' },
        h('span', { className: 'gst-securityFeatureGlyph', 'aria-hidden': 'true' }, h(Glyph, { size: 17 })),
        h('div', { className: 'gst-securityFeatureText' },
          h('h4', null, t(titleKey)),
          h('p', null, t(textKey))))
      return h('div', {
        className: 'gst-settingsPanel gst-securityPanel',
        role: 'tabpanel',
        id: 'gst-settings-panel-security',
        'aria-labelledby': 'gst-settings-tab-security',
        tabIndex: 0,
        hidden: hidden === true,
      },
      h('div', { className: 'gst-securityHeader' },
        h('span', { className: 'gst-settingsPanelGlyph is-quiet', 'aria-hidden': 'true' }, h(ShieldGlyph, { size: 18 })),
        h('div', { className: 'gst-securityHeaderText' },
          h('h3', { className: 'gst-securityTitle' }, t('settings.usageTitle')),
          h('p', { className: 'gst-securityLede' }, t('settings.usageDesc')))),
      h('section', { className: 'gst-securityFlowCard', 'aria-label': t('settings.flowTitle') },
        h('h4', { className: 'gst-securityFlowTitle' }, t('settings.flowTitle')),
        h('ol', { className: 'gst-securityFlow' },
          flow.map((key, index) => h('li', { key, className: 'gst-securityFlowStep' },
            h('span', { className: 'gst-securityFlowNo', 'aria-hidden': 'true' }, String(index + 1)),
            h('span', { className: 'gst-securityFlowText' }, t(key)))))),
      h('div', { className: 'gst-securityGrid' },
        feature(GlobeGlyph, 'settings.usage1Title', 'settings.usage1'),
        feature(LockGlyph, 'settings.usage2Title', 'settings.usage2'),
        feature(KeyGlyph, 'settings.usage3Title', 'settings.usage3'),
        feature(GitWorkbenchIcon, 'settings.scopeTitle', 'settings.scopeBody')))
    }

    function GitSettingsPage({ t, onBackToChat }) {
      const [items, setItems] = useState([])
      const [supported, setSupported] = useState(true)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState(null)
      const [realm, setRealm] = useState('')
      const [username, setUsername] = useState('')
      const [secret, setSecret] = useState('')
      const [secretVisible, setSecretVisible] = useState(false)
      const [editingId, setEditingId] = useState(null)
      const [saving, setSaving] = useState(false)
      const [deletingId, setDeletingId] = useState(null)
      const [formError, setFormError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [removeItem, setRemoveItem] = useState(null)
      const [deleteError, setDeleteError] = useState(null)
      const [section, setSection] = useState('credentials')
      const [pendingBack, setPendingBack] = useState(false)
      const [placement, setPlacement] = useState(sidebarPlacement)
      const [placementSaving, setPlacementSaving] = useState(false)
      const [label, setLabel] = useState('')
      const [defaultCredentialId, setDefaultCredentialId] = useState(null)
      const [defaultSaving, setDefaultSaving] = useState(false)
      const [customRealmChosen, setCustomRealmChosen] = useState(false)
      const labelRef = useRef(null)
      const listHeadingRef = useRef(null)

      async function refreshList(silent) {
        if (silent !== true) setLoading(true)
        setLoadError(null)
        try {
          const value = await rpcRequest({ op: 'credentialList' })
          setSupported(value === null || value === undefined ? true : value.supported !== false)
          setItems(Array.isArray(value?.items) ? value.items : [])
          setDefaultCredentialId(typeof value?.defaultCredentialId === 'string' ? value.defaultCredentialId : null)
        } catch (error) {
          setLoadError(actionErrorOf(error))
        } finally {
          if (silent !== true) setLoading(false)
        }
      }

      useEffect(() => {
        void refreshList(false)
      }, [])

      useEffect(() => subscribeSidebarPlacement(() => setPlacement(sidebarPlacement)), [])

      const editing = editingId === null ? null : (items.find((item) => item.id === editingId) ?? null)
      const draftDirty = editing === null
        ? label !== '' || realm !== '' || username !== '' || secret !== ''
        : label !== (editing.label ?? '') || realm !== editing.realm || username !== editing.username || secret !== ''

      function clearForm() {
        setEditingId(null)
        setLabel('')
        setRealm('')
        setUsername('')
        setSecret('')
        setSecretVisible(false)
        setFormError(null)
        setCustomRealmChosen(false)
      }

      function startEdit(item) {
        setEditingId(item.id)
        setLabel(item.label ?? '')
        setRealm(item.realm)
        setUsername(item.username)
        setSecret('')
        setSecretVisible(false)
        setFormError(null)
        setNotice(null)
        setDeleteError(null)
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            const node = labelRef.current
            if (node !== null && node !== undefined && typeof node.focus === 'function') {
              node.focus()
              if (typeof node.select === 'function') node.select()
            }
          })
        }
      }

      function editField(setter, value) {
        setter(value)
        if (formError !== null) setFormError(null)
      }

      function chooseRealmPreset(value) {
        if (editing !== null) return
        if (value === 'custom') {
          setCustomRealmChosen(true)
          editField(setRealm, '')
          if (typeof document !== 'undefined' && typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const node = document.getElementById('gst-settings-realm')
              if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
            })
          }
          return
        }
        if (value === '') {
          setCustomRealmChosen(false)
          return
        }
        setCustomRealmChosen(false)
        editField(setRealm, value)
      }

      async function submitForm(event) {
        event.preventDefault()
        if (saving || deletingId !== null) return
        setNotice(null)
        setFormError(null)
        setDeleteError(null)
        if (realm.trim() === '') {
          setFormError({ code: 'invalid-realm', message: '' })
          return
        }
        if (username.trim() === '') {
          setFormError({ code: 'invalid-username', message: '' })
          return
        }
        if (editing === null && secret === '') {
          setFormError({ code: 'invalid-secret', message: '' })
          return
        }
        const wasEditing = editing !== null
        setSaving(true)
        try {
          const value = await rpcRequest({
            op: 'credentialSave',
            id: editing === null ? undefined : editing.id,
            label,
            realm,
            username,
            secret,
          })
          await refreshList(true)
          setNotice({
            tone: 'ok',
            key: wasEditing ? 'settings.updatedNotice' : 'settings.savedNotice',
            params: { realm: value?.label || value?.realm || realm.trim().toLowerCase() },
          })
          clearForm()
        } catch (error) {
          setFormError(actionErrorOf(error))
        } finally {
          setSaving(false)
        }
      }

      async function confirmRemove() {
        if (removeItem === null || deletingId !== null) return
        const target = removeItem
        setDeletingId(target.id)
        setNotice(null)
        setFormError(null)
        setDeleteError(null)
        try {
          await rpcRequest({ op: 'credentialDelete', id: target.id })
          await refreshList(true)
          if (editingId === target.id) clearForm()
          setRemoveItem(null)
          setNotice({ tone: 'ok', key: 'settings.deletedNotice', params: { realm: target.label || target.realm } })
        } catch (error) {
          setRemoveItem(null)
          setDeleteError(actionErrorOf(error))
        } finally {
          setDeletingId(null)
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              const node = listHeadingRef.current
              if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
            })
          }
        }
      }

      function selectSection(next) {
        setSection(next === 'security' ? 'security' : 'credentials')
      }

      function tabKeyDown(event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
        event.preventDefault()
        const tabs = ['credentials', 'security']
        const current = tabs.indexOf(section)
        const next = event.key === 'Home'
          ? tabs[0]
          : event.key === 'End'
            ? tabs[tabs.length - 1]
            : tabs[(current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
        selectSection(next)
        if (typeof document !== 'undefined') {
          const node = document.getElementById('gst-settings-tab-' + next)
          if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
        }
      }

      function requestBack() {
        if (typeof onBackToChat !== 'function') return
        if (draftDirty) {
          setPendingBack(true)
          return
        }
        onBackToChat()
      }

      async function changeSidebarPlacement(next) {
        const target = normalizeSidebarPlacement(next)
        if (placementSaving || target === placement) return
        setPlacementSaving(true)
        setNotice(null)
        try {
          const value = await rpcRequest({ op: 'uiSettingsUpdate', sidebarPlacement: target })
          const saved = normalizeSidebarPlacement(value?.sidebarPlacement)
          if (sidebarPlacementController !== null && typeof sidebarPlacementController.set === 'function') {
            sidebarPlacementController.set(saved)
          }
          publishSidebarPlacement(saved)
          setPlacement(saved)
          setNotice({ tone: 'ok', key: 'placement.saved' })
        } catch (error) {
          setNotice(actionFailureNotice(error))
        } finally {
          setPlacementSaving(false)
        }
      }

      async function changeDefault(nextId) {
        if (defaultSaving) return
        const id = typeof nextId === 'string' && nextId !== '' ? nextId : null
        setDefaultSaving(true)
        setNotice(null)
        try {
          const value = await rpcRequest({ op: 'credentialSetDefault', id })
          setDefaultCredentialId(typeof value?.defaultCredentialId === 'string' ? value.defaultCredentialId : null)
          setNotice({ tone: 'ok', key: 'settings.defaultSaved' })
        } catch (error) {
          setNotice(actionFailureNotice(error))
        } finally {
          setDefaultSaving(false)
        }
      }

      function placementKeyDown(event) {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        const next = placement === 'more' ? 'sidebar' : 'more'
        void changeSidebarPlacement(next)
        if (typeof document !== 'undefined' && typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            const node = document.getElementById('gst-placement-option-' + next)
            if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
          })
        }
      }

      const activeDefaultId = typeof defaultCredentialId === 'string'
        && items.some((item) => item.id === defaultCredentialId)
        ? defaultCredentialId
        : null
      let listBody
      if (loading) {
        listBody = h('div', { className: 'gst-settingsState' },
          h(LoadingLine, { t, label: t('settings.loading') }))
      } else if (loadError !== null) {
        listBody = h('div', { className: 'gst-settingsState' },
          h(ActionError, { t, message: t('settings.loadFailed'), error: loadError }),
          h('button', {
            type: 'button',
            className: 'gst-btn gst-btnSmall',
            onClick: () => { void refreshList(false) },
          }, t('retry')))
      } else if (!supported) {
        listBody = h('div', { className: 'gst-settingsState' },
          h('p', { className: 'gst-credEmptyTitle' }, t('settings.unavailable')))
      } else if (items.length === 0) {
        listBody = h('div', { className: 'gst-credEmpty' },
          h('span', { className: 'gst-credEmptyIcon', 'aria-hidden': 'true' }, h(KeyGlyph, { size: 23 })),
          h('p', { className: 'gst-credEmptyTitle' }, t('settings.empty')),
          h('p', { className: 'gst-credEmptyHint' }, t('settings.emptyHint')))
      } else {
        listBody = h('div', {
          className: 'gst-credList',
          role: 'list',
          'aria-label': t('settings.savedTitle'),
        },
        items.map((item) => h('div', { key: item.id, className: 'gst-credRow', role: 'listitem' },
          h('span', { className: 'gst-credAvatar', 'aria-hidden': 'true' }, h(GlobeGlyph, { size: 17 })),
          h('div', { className: 'gst-credMain' },
            item.label
              ? h('span', { className: 'gst-credName' }, item.label)
              : null,
            h('code', { className: 'gst-credRealm' }, item.realm),
            h('span', { className: 'gst-credUser' },
              h(UserGlyph, { size: 11 }),
              h('span', { className: 'gst-credUserText' }, item.username))),
          h('div', { className: 'gst-credMeta' },
            item.id === activeDefaultId
              ? h('span', { className: 'gst-credDefaultBadge' }, t('settings.defaultBadge'))
              : null,
            h('span', { className: 'gst-credStored' },
              h('span', { className: 'gst-credStoredDot', 'aria-hidden': 'true' }),
              t('settings.storedBadge')),
            h('div', { className: 'gst-credActions' },
              h('button', {
                type: 'button',
                className: 'gst-credAction',
                'aria-label': t('settings.editAction', { realm: credentialOptionLabel(item) }),
                onClick: () => startEdit(item),
                disabled: saving || deletingId !== null,
              }, t('settings.edit')),
              h('button', {
                type: 'button',
                className: 'gst-credAction gst-credRemove',
                'aria-label': t('settings.removeAction', { realm: credentialOptionLabel(item) }),
                onClick: () => {
                  setNotice(null)
                  setFormError(null)
                  setDeleteError(null)
                  setRemoveItem(item)
                },
                disabled: saving || deletingId !== null,
              }, t('settings.remove')))))))
      }

      const defaultRow = !loading && loadError === null && supported && items.length > 0
        ? h('div', { className: 'gst-credDefaultRow' },
          h('label', {
            className: 'gst-credDefaultLabel',
            htmlFor: 'gst-default-credential',
          }, t('settings.defaultLabel')),
          h('select', {
            id: 'gst-default-credential',
            className: 'gst-input gst-credDefaultSelect',
            value: activeDefaultId ?? '',
            disabled: defaultSaving || saving || deletingId !== null,
            'aria-describedby': 'gst-default-credential-hint',
            'aria-busy': defaultSaving === true ? 'true' : undefined,
            onChange: (event) => { void changeDefault(event.target.value) },
          },
          h('option', { value: '' }, t('settings.defaultNone')),
          items.map((item) => h('option', { key: item.id, value: item.id }, credentialOptionLabel(item))),
          ),
          h('span', { className: 'gst-credFieldHint', id: 'gst-default-credential-hint' }, t('settings.defaultHint')))
        : null

      const savedCount = !loading && loadError === null && supported ? items.length : null
      const formTitle = editing === null
        ? t('settings.formAddTitle')
        : t('settings.formEditTitle', { name: credentialNameOf(editing) })
      const secretPlaceholder = editing === null
        ? t('settings.secretPlaceholder')
        : t('settings.secretKeepPlaceholder')
      const saveLabel = editing === null ? t('settings.save') : t('settings.update')
      const realmPreset = realmPresetOf(realm)
      const realmPresetValue = realmPreset !== '' ? realmPreset : (customRealmChosen ? 'custom' : '')
      const form = supported && loadError === null
        ? h('aside', { className: 'gst-settingsCard gst-credFormCard', 'aria-label': formTitle },
          h('div', { className: 'gst-credFormHead' },
            h('span', { className: 'gst-settingsPanelGlyph', 'aria-hidden': 'true' }, h(KeyGlyph, { size: 18 })),
            h('div', { className: 'gst-credFormHeading' },
              h('div', { className: 'gst-credFormTitleRow' },
                h('h3', { className: 'gst-credFormTitle' }, formTitle),
                editing === null
                  ? null
                  : h('button', {
                    type: 'button',
                    className: 'gst-credCancel',
                    onClick: () => {
                      clearForm()
                      if (typeof requestAnimationFrame === 'function') {
                        requestAnimationFrame(() => {
              const node = labelRef.current
                          if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
                        })
                      }
                    },
                    disabled: saving,
                  }, t('settings.cancelEdit'))),
              h('p', { className: 'gst-credFormDesc' }, t('settings.formDesc')))),
          editing === null
            ? null
            : h('p', { className: 'gst-credFormHint' }, t('settings.formEditHint')),
          h(ActionError, {
            t,
            message: t('settings.saveFailed'),
            error: formError,
            onDismiss: () => setFormError(null),
          }),
          h('form', { className: 'gst-credForm', onSubmit: submitForm, noValidate: true },
            h('label', { className: 'gst-credField' },
              h('span', { className: 'gst-credLabel' }, t('settings.labelLabel')),
              h('input', {
                className: 'gst-input',
                ref: labelRef,
                type: 'text',
                name: 'credential-label',
                value: label,
                placeholder: t('settings.labelPlaceholder'),
                autoComplete: 'off',
                spellCheck: false,
                disabled: saving,
                onChange: (event) => editField(setLabel, event.target.value),
              })),
            editing === null
              ? h('div', { className: 'gst-credField' },
                h('label', {
                  className: 'gst-credLabel',
                  htmlFor: 'gst-settings-realm-preset',
                }, t('settings.realmPresetLabel')),
                h('select', {
                  id: 'gst-settings-realm-preset',
                  className: 'gst-input gst-realmPreset',
                  value: realmPresetValue,
                  disabled: saving,
                  'aria-describedby': 'gst-settings-realm-preset-hint',
                  onChange: (event) => chooseRealmPreset(event.target.value),
                },
                h('option', { value: '' }, t('settings.realmPresetPlaceholder')),
                COMMON_REALMS.map((preset) => h('option', {
                  key: preset.id, value: preset.host,
                }, preset.label + ' — ' + preset.host)),
                h('option', { value: 'custom' }, t('settings.realmPresetCustom'))),
                h('span', {
                  className: 'gst-credFieldHint',
                  id: 'gst-settings-realm-preset-hint',
                }, t('settings.realmPresetHint')))
              : null,
            h('label', { className: 'gst-credField' },
              h('span', { className: 'gst-credLabel' }, t('settings.realmLabel')),
              h('input', {
                className: 'gst-input',
                id: 'gst-settings-realm',
                type: 'text',
                name: 'credential-realm',
                value: realm,
                placeholder: t('settings.realmPlaceholder'),
                readOnly: editing !== null,
                'aria-readonly': editing !== null ? 'true' : undefined,
                autoComplete: 'off',
                spellCheck: false,
                disabled: saving,
                onChange: (event) => editField(setRealm, event.target.value),
              })),
            h('label', { className: 'gst-credField' },
              h('span', { className: 'gst-credLabel' }, t('settings.usernameLabel')),
              h('input', {
                className: 'gst-input',
                type: 'text',
                name: 'credential-username',
                value: username,
                placeholder: t('settings.usernamePlaceholder'),
                autoComplete: 'username',
                spellCheck: false,
                disabled: saving,
                onChange: (event) => editField(setUsername, event.target.value),
              })),
            h('div', { className: 'gst-credField' },
              h('label', { className: 'gst-credLabel', htmlFor: 'gst-settings-secret' }, t('settings.secretLabel')),
              h('div', { className: 'gst-credSecretRow' },
                h('input', {
                  className: 'gst-input',
                  id: 'gst-settings-secret',
                  type: secretVisible ? 'text' : 'password',
                  name: 'credential-secret',
                  value: secret,
                  placeholder: secretPlaceholder,
                  'aria-describedby': 'gst-settings-secret-hint',
                  autoComplete: 'new-password',
                  spellCheck: false,
                  disabled: saving,
                  onChange: (event) => editField(setSecret, event.target.value),
                }),
                h('button', {
                  type: 'button',
                  className: 'gst-btn gst-btnSmall gst-credReveal',
                  onClick: () => setSecretVisible((value) => !value),
                  disabled: saving,
                  'aria-label': t(secretVisible ? 'settings.hideSecret' : 'settings.showSecret'),
                  title: t(secretVisible ? 'settings.hideSecret' : 'settings.showSecret'),
                }, t(secretVisible ? 'settings.hideSecret' : 'settings.showSecret'))),
              h('span', { className: 'gst-credFieldHint', id: 'gst-settings-secret-hint' }, t('settings.secretHint'))),
            h('button', {
              type: 'submit',
              className: 'gst-btn gst-btnPrimary gst-credSave',
              disabled: saving || deletingId !== null,
              'aria-busy': saving,
            },
            saving ? h('span', { className: 'gst-spinner gst-spinnerSmall', 'aria-hidden': 'true' }) : null,
            h('span', null, saving ? t('settings.saving') : saveLabel))))
        : null

      const removeDialog = removeItem === null
        ? null
        : h(ConfirmDialog, {
          t,
          title: t('settings.removeConfirmTitle', { realm: credentialOptionLabel(removeItem) }),
          body: t('settings.removeConfirmBody', { realm: credentialOptionLabel(removeItem) }),
          confirmLabel: t('settings.removeConfirm'),
          busyLabel: t('settings.removing'),
          busy: deletingId === removeItem.id,
          onConfirm: () => { void confirmRemove() },
          onCancel: () => { if (deletingId === null) setRemoveItem(null) },
        })

      const backDialog = pendingBack === true && typeof onBackToChat === 'function'
        ? h(ConfirmDialog, {
          t,
          title: t('settings.leaveTitle'),
          body: t('settings.leaveBody'),
          confirmLabel: t('settings.leaveConfirm'),
          busyLabel: t('action.working'),
          busy: false,
          onConfirm: () => {
            setPendingBack(false)
            onBackToChat()
          },
          onCancel: () => setPendingBack(false),
        })
        : null

      const tabs = [
        { id: 'credentials', label: t('settings.credentialsTitle'), Glyph: KeyGlyph },
        { id: 'security', label: t('settings.tabSecurity'), Glyph: ShieldGlyph },
      ]
      const tabButton = (entry) => {
        const active = section === entry.id
        return h('button', {
          key: entry.id,
          type: 'button',
          role: 'tab',
          id: 'gst-settings-tab-' + entry.id,
          'aria-selected': active,
          'aria-controls': 'gst-settings-panel-' + entry.id,
          tabIndex: active ? 0 : -1,
          className: cx('gst-settingsTab', active && 'is-active'),
          onClick: () => selectSection(entry.id),
          onKeyDown: tabKeyDown,
        }, h(entry.Glyph, { size: 15 }), h('span', null, entry.label))
      }

      const placementOption = (value, title, note) => {
        const checked = placement === value
        return h('button', {
          key: value,
          type: 'button',
          role: 'radio',
          id: 'gst-placement-option-' + value,
          'aria-checked': checked,
          tabIndex: checked ? 0 : -1,
          className: cx('gst-placementOption', checked && 'is-checked'),
          disabled: placementSaving,
          onClick: () => { void changeSidebarPlacement(value) },
          onKeyDown: placementKeyDown,
        },
        h('span', { className: 'gst-placementDot', 'aria-hidden': 'true' }),
        h('span', { className: 'gst-placementOptionText' },
          h('strong', null, title),
          h('span', null, note)))
      }
      const placementCard = h('section', {
        className: 'gst-settingsCard gst-placementCard',
        'aria-labelledby': 'gst-placement-title',
      },
      h('div', { className: 'gst-settingsPanelHead' },
        h('span', { className: 'gst-settingsPanelGlyph is-quiet', 'aria-hidden': 'true' }, h(SettingsGlyph, { size: 18 })),
        h('div', { className: 'gst-settingsPanelHeadText' },
          h('h3', { className: 'gst-settingsPanelTitle', id: 'gst-placement-title' }, t('placement.title')),
          h('p', { className: 'gst-settingsPanelDesc' }, t('placement.hint')))),
      h('div', {
        className: 'gst-placementOptions',
        role: 'radiogroup',
        'aria-labelledby': 'gst-placement-title',
        'aria-busy': placementSaving === true ? 'true' : undefined,
      },
      placementOption('more', t('placement.more'), t('placement.moreNote')),
      placementOption('sidebar', t('placement.sidebar'), t('placement.sidebarNote'))))

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { className: 'gst-page gst-settingsPage' },
          h('header', { className: 'gst-settingsMasthead' },
            h('div', { className: 'gst-settingsBrand' },
              h('span', { className: 'gst-settingsMark', 'aria-hidden': 'true' }, h(SettingsGlyph, { size: 19 })),
              h('div', { className: 'gst-settingsBrandText' },
                h('div', { className: 'gst-settingsKicker' }, t('settings.kicker')),
                h('h1', { className: 'gst-settingsBrandTitle' }, t('settings.appTitle')))),
            typeof onBackToChat === 'function'
              ? h('button', {
                type: 'button',
                className: 'gst-settingsBack',
                onClick: requestBack,
                title: t('settings.backToChat'),
              }, h(ChatGlyph, { size: 15 }), h('span', null, t('settings.backToChat')))
              : null),
          h('main', { className: 'gst-settingsBody' },
            h('div', { className: 'gst-settingsCanvas' },
              h('section', { className: 'gst-settingsHero', 'aria-labelledby': 'gst-settings-heading' },
                h('div', { className: 'gst-settingsHeroText' },
                  h('div', { className: 'gst-settingsEyebrow' }, t('settings.heroKicker')),
                  h('h2', { className: 'gst-settingsTitle', id: 'gst-settings-heading' }, t('settings.title')),
                  h('p', { className: 'gst-settingsLede' }, t('settings.lede'))),
                h('div', { className: 'gst-settingsHeroMeta' },
                  h('span', { className: 'gst-settingsMetaChip' },
                    h(LockGlyph, { size: 13 }), t('settings.localOnly')),
                  savedCount !== null
                    ? h('span', { className: 'gst-settingsMetaChip is-accent' },
                      h(KeyGlyph, { size: 13 }), t('settings.count', { count: savedCount }))
                    : null)),
              h('div', { className: 'gst-settingsTabs', role: 'tablist', 'aria-label': t('settings.sectionsLabel') },
                tabs.map(tabButton)),
              h('div', {
                className: 'gst-settingsPanel',
                role: 'tabpanel',
                id: 'gst-settings-panel-credentials',
                'aria-labelledby': 'gst-settings-tab-credentials',
                hidden: section !== 'credentials',
              },
              h(FeedbackBanner, { t, feedback: notice, onDismiss: () => setNotice(null) }),
              h('div', { className: 'gst-settingsColumns' },
                h('section', {
                  className: 'gst-settingsCard gst-credCard',
                  'aria-labelledby': 'gst-settings-saved-title',
                },
                h('div', { className: 'gst-settingsPanelHead' },
                  h('span', { className: 'gst-settingsPanelGlyph', 'aria-hidden': 'true' }, h(ShieldGlyph, { size: 18 })),
                  h('div', { className: 'gst-settingsPanelHeadText' },
                    h('h3', {
                      className: 'gst-settingsPanelTitle',
                      id: 'gst-settings-saved-title',
                      ref: listHeadingRef,
                      tabIndex: -1,
                    }, t('settings.savedTitle')),
                    h('p', { className: 'gst-settingsPanelDesc' }, t('settings.credentialsDesc')))),
                defaultRow,
                listBody,
                deleteError !== null
                  ? h('div', { className: 'gst-credDeleteError' },
                    h(ActionError, {
                      t,
                      message: t('settings.deleteFailed'),
                      error: deleteError,
                      onDismiss: () => setDeleteError(null),
                    }))
                  : null),
                form),
              placementCard,
              h('p', { className: 'gst-settingsFoot' },
                h(LockGlyph, { size: 13 }),
                h('span', null, t('settings.footnote')))),
              h(SecurityModelPanel, { t, hidden: section !== 'security' })))),
        backDialog,
        removeDialog)
    }

    /** Root-scoped main panel: a settings screen, separate from the conversation workbench. */
    function MainGitSettingsPage(props) {
      return h(GitSettingsPage, props)
    }

    /** Conversation view entry: owns full height and leaves room for the floating composer. */
    function ConversationGitWorkbenchPage(props) {
      return h(GitWorkbenchPage, { ...props, inConversation: true })
    }

    /* ------------------------------ styles ------------------------------ */

    const CSS = `
.gst-page {
  --gst-text-add: color-mix(in srgb, var(--dsw-alias-state-success-primary) 58%, var(--dsw-alias-label-primary));
  --gst-text-del: color-mix(in srgb, var(--dsw-alias-state-error-primary) 58%, var(--dsw-alias-label-primary));
  --gst-text-warn: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 58%, var(--dsw-alias-label-primary));
  --gst-attention: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 68%, var(--dsw-alias-label-primary));
  --gst-attention-text: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 52%, var(--dsw-alias-label-primary));
  --gst-attention-soft: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent);
  --gst-attention-border: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, transparent);
  --gst-accent: color-mix(in srgb, var(--dsw-alias-state-success-primary) 56%, var(--dsw-alias-label-primary));
  --gst-accent-soft: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
  --gst-surface-subtle: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
  --gst-surface-hover: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  --gst-surface-selected: color-mix(in srgb, var(--dsw-alias-label-primary) 11%, transparent);
  --gst-border-soft: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
  --gst-border-strong: color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent);
  --gst-border-input: color-mix(in srgb, var(--dsw-alias-label-primary) 42%, transparent);
  --gst-sidebar-bg: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-base));
  --gst-lane-0: color-mix(in srgb, var(--dsw-alias-brand-primary) 74%, var(--dsw-alias-label-secondary));
  --gst-lane-1: color-mix(in srgb, var(--dsw-alias-state-success-primary) 76%, var(--dsw-alias-label-primary));
  --gst-lane-2: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 82%, var(--dsw-alias-label-primary));
  --gst-lane-3: color-mix(in srgb, var(--dsw-alias-state-error-primary) 68%, var(--dsw-alias-label-primary));
  --gst-lane-4: color-mix(in srgb, var(--dsw-alias-label-secondary) 74%, var(--dsw-alias-label-primary));
  --gst-lane-5: color-mix(in srgb, var(--dsw-alias-state-success-primary) 42%, var(--dsw-alias-state-warn-primary));
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  container-type: inline-size;
  container-name: gst-page;
}
.gst-page *,
.gst-page *::before,
.gst-page *::after { box-sizing: border-box; }
.gst-pageInConversation { padding-bottom: var(--dsh-composer-height, 152px); }
.gst-pageInConversation .gst-appbar { padding-top: 8px; }
.gst-visuallyHidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.gst-muted { color: var(--dsw-alias-label-secondary); }
.gst-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

/* ------------------------------ app bar ------------------------------ */

.gst-appbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; min-height: 48px; padding: calc(8px + var(--dsh-frame-top-clearance, 0px)) 16px 8px; border-bottom: 1px solid var(--gst-border-strong); background: var(--dsw-alias-bg-layer-1); }
.gst-appIdentity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.gst-appMark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 1px solid color-mix(in srgb, var(--gst-accent) 32%, transparent); border-radius: 7px; background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-appTitleBlock { min-width: 0; }
.gst-appKicker { margin-bottom: 1px; font-size: 10px; line-height: 1.25; font-weight: 700; letter-spacing: 0.12em; color: var(--dsw-alias-label-secondary); }
.gst-appRepoLine { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; min-width: 0; }
.gst-appTitle { margin: 0; font-size: 15px; line-height: 1.3; font-weight: 600; letter-spacing: -0.01em; max-width: min(420px, 38cqi); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gst-appPath { min-width: 0; max-width: min(520px, 48cqi); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.gst-appTools { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; }
.gst-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 210px; min-height: 28px; padding: 3px 8px; border: 1px solid var(--gst-border-input); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 11.5px; font-weight: 550; white-space: nowrap; }
.gst-chipText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gst-chipMuted { color: var(--dsw-alias-label-secondary); border-color: var(--gst-border-soft); }
.gst-syncWrap { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.gst-syncGroup { display: inline-flex; align-items: center; gap: 6px; padding: 0; border: 0; background: transparent; }
.gst-syncGroup .gst-syncBtn { flex: 0 0 92px; justify-content: center; width: 92px; height: 28px; min-height: 28px; gap: 5px; padding: 0 8px; border: 1px solid var(--gst-border-input); border-radius: 6px; background: var(--dsw-alias-bg-base); font-size: 11.5px; font-weight: 550; color: var(--dsw-alias-label-secondary); }
.gst-syncGroup .gst-syncBtn:hover:not(:disabled) { background: var(--gst-surface-hover); border-color: var(--dsw-alias-label-secondary); color: var(--dsw-alias-label-primary); }
.gst-syncIcon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; }
.gst-syncIcon svg { display: block; }
.gst-syncGroup .gst-syncBtn .gst-spinnerSmall { width: 16px; height: 16px; border-width: 2px; }
.gst-syncCount { display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 16px; padding: 0 4px; border-radius: 4px; background: var(--gst-accent-soft); font-size: 10px; line-height: 1; font-weight: 700; color: var(--gst-accent); font-variant-numeric: tabular-nums; }
.gst-syncHint { max-width: 230px; font-size: 10.5px; line-height: 1.35; color: var(--dsw-alias-label-secondary); }
.gst-iconBtn { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 1px solid var(--gst-border-input); border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.gst-iconBtn:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-iconBtn:disabled { opacity: 0.45; cursor: default; }
.gst-iconBtn.is-busy svg { animation: gst-spin 1s linear infinite; }
.gst-iconBtnSmall { width: 24px; height: 24px; border-radius: 5px; font-size: 15px; line-height: 1; }

/* ------------------------------ workspace shell ------------------------------ */

.gst-workspace { flex: 1 1 auto; display: grid; grid-template-columns: 228px minmax(0, 1fr); min-height: 0; overflow: hidden; }
.gst-sidebar { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-right: 1px solid var(--gst-border-strong); background: var(--gst-sidebar-bg); }
.gst-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: var(--dsw-alias-bg-base); container-type: inline-size; container-name: gst-main; }
.gst-main > .gst-feedback { flex: none; margin: 10px 14px 0; }
.gst-main > .gst-pendingBar { flex: none; display: flex; align-items: center; gap: 8px; margin: 8px 14px; padding: 7px 9px 7px 11px; border: 1px solid var(--gst-attention-border); border-left: 3px solid var(--gst-attention); border-radius: 6px; background: var(--gst-attention-soft); font-size: 11.5px; line-height: 1.45; }
.gst-main > .gst-pendingBar.is-conflict { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, transparent); border-left-color: var(--gst-text-del); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.gst-pendingDot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--gst-attention); box-shadow: 0 0 0 3px var(--gst-attention-soft); }
.gst-pendingBar.is-conflict .gst-pendingDot { background: var(--gst-text-del); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-error-primary) 15%, transparent); }
.gst-pendingText { flex: 1 1 auto; min-width: 0; font-weight: 600; }
.gst-pendingReview { flex: none; border-color: var(--gst-attention-border); font-weight: 600; }
.gst-pendingBar.is-conflict .gst-pendingReview { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, transparent); }
.gst-viewSlot { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; }
.gst-viewSlot[hidden] { display: none; }
.gst-stateArea { flex: 1 1 auto; min-height: 0; overflow: auto; }
.gst-stateContent { width: 100%; max-width: 780px; margin: 0 auto; padding: 28px 20px 48px; display: flex; flex-direction: column; }
.gst-viewNav { flex: none; display: flex; flex-direction: column; gap: 2px; padding: 10px 8px 8px; }
.gst-viewNavItem { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 32px; padding: 5px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.gst-viewNavItem:hover { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-viewNavItem.is-active { background: var(--gst-surface-selected); color: var(--dsw-alias-label-primary); font-weight: 600; box-shadow: inset 2px 0 0 var(--gst-accent); }
.gst-viewNavItem.has-attention:not(.is-active) { color: var(--dsw-alias-label-primary); font-weight: 600; }
.gst-viewNavItem.has-conflict:not(.is-active) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); box-shadow: inset 2px 0 0 var(--gst-text-del); }
.gst-viewNavLabel { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.gst-viewNavPulse { flex: none; width: 7px; height: 7px; margin-left: 2px; border-radius: 50%; background: var(--gst-attention); box-shadow: 0 0 0 3px var(--gst-attention-soft); }
.gst-viewNavItem.has-conflict .gst-viewNavPulse { background: var(--gst-text-del); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-error-primary) 15%, transparent); }
.gst-viewNavCount { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 16px; padding: 0 4px; border-radius: 4px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gst-viewNavCount.is-attention { min-width: 19px; height: 18px; padding: 0 5px; border: 1px solid var(--gst-attention-border); background: var(--gst-attention-soft); color: var(--gst-attention-text); font-size: 10.5px; font-weight: 700; }
.gst-viewNavCount.is-conflict { min-width: 19px; height: 18px; padding: 0 5px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--gst-text-del); font-size: 10.5px; font-weight: 700; }
.gst-sidebarDivider { flex: none; height: 1px; margin: 2px 8px 0; background: var(--gst-border-soft); }

/* ------------------------------ refs tree ------------------------------ */

.gst-refsPane { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 8px 16px; scrollbar-gutter: stable; }
.gst-sideSectionHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 4px 6px; }
.gst-sideTitle { font-size: 10.5px; line-height: 1.3; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-refNew { display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%; min-height: 28px; margin-bottom: 8px; border: 1px dashed var(--gst-border-input); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; cursor: pointer; }
.gst-refNew:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); border-style: solid; }
.gst-refNew:disabled { opacity: 0.45; cursor: default; }
.gst-refNewPlus { font-size: 14px; line-height: 1; font-weight: 500; }
.gst-refFilter { display: block; margin-bottom: 8px; }
.gst-refGroup { padding-top: 8px; }
.gst-refGroupTitle { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 0 0 4px; padding: 0 4px; font-size: 10.5px; line-height: 1.3; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-refGroupCount { font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gst-refList { display: flex; flex-direction: column; gap: 1px; }
.gst-refRow { display: flex; align-items: stretch; gap: 2px; min-width: 0; }
.gst-refItem { flex: 1 1 auto; display: flex; align-items: center; justify-content: space-between; gap: 5px; min-width: 0; width: auto; min-height: 26px; padding: 4px 5px; border: 0; border-radius: 5px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.gst-refItem:hover { background: var(--gst-surface-hover); }
.gst-refItem.is-active { background: var(--gst-surface-selected); box-shadow: inset 2px 0 0 var(--gst-accent); }
.gst-refName { min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }
.gst-refHead { flex: none; padding: 1px 4px; border-radius: 4px; background: var(--gst-accent-soft); color: var(--gst-accent); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9px; font-weight: 700; }
.gst-refSwitch { flex: none; align-self: center; min-height: 24px; padding: 2px 6px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.gst-refSwitch:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-refSwitch:disabled { opacity: 0.45; cursor: default; }
.gst-refEmpty { margin: 2px 5px 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.gst-refHint { margin: 10px 4px 0; font-size: 10.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.gst-branchForm { margin: 4px 0 8px; padding: 8px; border: 1px solid var(--gst-border-strong); border-radius: 7px; background: var(--dsw-alias-bg-base); }
.gst-branchFormTitle { margin-bottom: 6px; font-size: 11.5px; font-weight: 600; overflow-wrap: anywhere; }
.gst-inlineActions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }

/* ------------------------------ views ------------------------------ */

.gst-view { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
.gst-viewBar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 38px; padding: 0 14px; border-bottom: 1px solid var(--gst-border-soft); }
.gst-viewTitle { margin: 0; font-size: 13.5px; line-height: 1.3; font-weight: 600; letter-spacing: -0.005em; }
.gst-viewTitle:focus { outline: none; }
.gst-viewMeta { min-width: 0; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gst-changeSummary { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 5px; min-width: 0; }
.gst-statusPill { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 2px 8px; border: 1px solid var(--gst-border-soft); border-radius: 999px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.4; font-weight: 600; white-space: nowrap; }
.gst-statusDot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.gst-statusPill.is-attention { border-color: var(--gst-attention-border); background: var(--gst-attention-soft); color: var(--gst-attention-text); }
.gst-statusPill.is-staged { border-color: color-mix(in srgb, var(--gst-accent) 35%, transparent); background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-statusPill.is-conflict { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--gst-text-del); }
.gst-viewBarMain { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.gst-historyFilter { flex: none; width: clamp(130px, 20vw, 210px); }
.gst-historyFilter .gst-input { min-height: 26px; }
.gst-commitEmptyNote { padding: 16px 14px; }
.gst-viewNote { flex: none; margin: 0; padding: 6px 14px; border-top: 1px solid var(--gst-border-soft); font-size: 11px; color: var(--dsw-alias-label-secondary); }

/* ------------------------------ history ------------------------------ */

.gst-historySplit { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(280px, 36cqi, 360px); }
.gst-commitTable { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.gst-commitHead,
.gst-commitRow { display: grid; grid-template-columns: var(--gst-graph-w, 84px) minmax(0, 1fr) 112px 82px 64px; align-items: center; }
.gst-commitHead { position: sticky; top: 0; z-index: 3; height: 29px; padding-right: 10px; border-bottom: 1px solid var(--gst-border-strong); background: var(--gst-sidebar-bg); font-size: 10px; line-height: 1.2; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-commitCol { min-width: 0; padding: 0 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gst-commitCol.gst-colGraph { padding: 0; }
.gst-colGraph { width: var(--gst-graph-w, 84px); min-width: 0; display: flex; align-items: center; justify-content: flex-start; overflow: hidden; }
.gst-colDesc,
.gst-colAuthor,
.gst-colWhen,
.gst-colHash { min-width: 0; padding: 0 8px; }
.gst-colDesc { display: flex; align-items: center; gap: 6px; overflow: hidden; }
.gst-colAuthor { font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gst-colWhen { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.gst-colHash { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gst-commitScroll { flex: 1 1 auto; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
.gst-commitRow { appearance: none; width: 100%; height: 34px; padding: 0 10px 0 0; border: 0; border-radius: 0; background: transparent; box-shadow: inset 0 -1px 0 var(--gst-border-soft); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.gst-commitRow:hover { background: var(--gst-surface-hover); }
.gst-commitRow.is-active { background: var(--gst-surface-selected); box-shadow: inset 2px 0 0 var(--gst-accent), inset 0 -1px 0 var(--gst-border-soft); }
.gst-commitSubject { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.gst-commitRefs { display: inline-flex; flex: none; align-items: center; gap: 3px; max-width: 62%; overflow: hidden; }
.gst-refChip { display: inline-flex; align-items: center; max-width: 112px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 5px; border: 1px solid transparent; border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10px; line-height: 1.5; font-weight: 600; }
.gst-refChip-head { background: var(--gst-accent-soft); color: var(--gst-accent); border-color: color-mix(in srgb, var(--gst-accent) 32%, transparent); }
.gst-refChip-tag { color: var(--gst-text-warn); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, transparent); }
.gst-refChip-ref { background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); border-color: var(--gst-border-soft); }
.gst-refChip-more { color: var(--dsw-alias-label-secondary); }
.gst-graphSvg { display: block; flex: none; }
.gst-commitNote { margin: 0; padding: 10px 12px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
/* ------------------------------ inspector + diff ------------------------------ */

.gst-inspector { min-width: 0; min-height: 0; overflow-y: auto; border-left: 1px solid var(--gst-border-strong); background: var(--dsw-alias-bg-base); scrollbar-gutter: stable; }
.gst-inspectorBody { padding: 14px 16px 22px; }
.gst-inspectorState { padding: 18px 16px; }
.gst-inspectorNotice { margin: 0; padding: 8px 14px; border-bottom: 1px solid var(--gst-border-soft); background: var(--gst-accent-soft); font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.gst-detailTop { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.gst-detailSpacer { flex: 1 1 auto; }
.gst-sha { font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-detailTitle { margin: 10px 0 4px; font-size: 16px; line-height: 1.35; font-weight: 600; overflow-wrap: anywhere; }
.gst-detailMeta { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-detailRefs { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.gst-detailRefs .gst-commitRefs { display: flex; flex-wrap: wrap; max-width: none; gap: 4px; }
.gst-commitMessage { margin: 10px 0 0; padding: 10px 12px; border: 1px solid var(--gst-border-soft); border-radius: 6px; background: var(--gst-surface-subtle); font: inherit; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.gst-stats { margin: 12px 0 8px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gst-add { color: var(--gst-text-add); }
.gst-del { color: var(--gst-text-del); }
.gst-sectionLabel { margin: 16px 0 6px; font-size: 10.5px; line-height: 1.3; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-sectionLabelInline { margin: 0; }
.gst-note { margin: 12px 0 0; padding: 9px 11px; border-radius: 6px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.55; }
.gst-policy { margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--gst-border-soft); }
.gst-policy > summary { cursor: pointer; font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.gst-policyGrid { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; margin: 8px 0 0; font-size: 11.5px; }
.gst-policyGrid dt { min-width: 0; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-policyGrid dd { margin: 0; text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.gst-verification { margin-top: 8px; }
.gst-verificationText { margin: 4px 0 0; padding: 8px 10px; max-height: 200px; overflow: auto; border-radius: 6px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.gst-authLabel { margin: 12px 0 4px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-fileList { margin: 0; padding: 0; border-top: 1px solid var(--gst-border-soft); list-style: none; }
.gst-fileRow { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 32px; padding: 5px 8px; border: 0; border-bottom: 1px solid var(--gst-border-soft); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.gst-fileList > li:last-child .gst-fileRow { border-bottom: 0; }
.gst-fileRow:hover { background: var(--gst-surface-hover); }
.gst-fileRow.is-active { background: var(--gst-surface-selected); box-shadow: inset 2px 0 0 var(--gst-accent); }
.gst-fileBadge { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 19px; height: 18px; padding: 0 4px; border-radius: 4px; background: var(--gst-surface-subtle); border: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10px; font-weight: 700; }
.gst-filePath { flex: 1 1 auto; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; overflow-wrap: anywhere; }
.gst-fileDir { color: var(--dsw-alias-label-secondary); }
.gst-fileName { color: var(--dsw-alias-label-primary); }
.gst-fileStat { flex: none; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; }
.gst-patch { margin-top: 10px; border: 1px solid var(--gst-border-strong); border-radius: 7px; overflow: hidden; background: var(--dsw-alias-bg-base); }
.gst-patchHead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 9px; border-bottom: 1px solid var(--gst-border-soft); font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.gst-patchTag { font-size: 9.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-diff { overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; line-height: 1.6; tab-size: 4; }
.gst-diffLine { min-width: max-content; padding: 0 10px; white-space: pre; color: var(--dsw-alias-label-primary); }
.gst-diffRow { display: grid; grid-template-columns: 40px 40px minmax(max-content, 1fr); width: max-content; min-width: 100%; }
.gst-diffNo { padding: 0 6px; border-right: 1px solid var(--gst-border-soft); text-align: right; color: var(--dsw-alias-label-secondary); opacity: 0.68; user-select: none; font-size: 10.5px; font-variant-numeric: tabular-nums; }
.gst-diffCode { padding: 0 10px; white-space: pre; }
.gst-diff-add { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--gst-text-add); }
.gst-diff-del { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--gst-text-del); }
.gst-diff-hunk { padding: 3px 10px; background: var(--gst-surface-subtle); color: var(--dsw-alias-brand-primary); }
.gst-diff-meta { color: var(--dsw-alias-label-secondary); }
.gst-diff-file { color: var(--dsw-alias-label-secondary); font-weight: 600; }
.gst-diff-ctx { color: var(--dsw-alias-label-primary); }
.gst-diffNotice { margin: 8px 10px; }
.gst-diffBody { padding: 0; }
.gst-patchError { margin-top: 12px; }
.gst-detailError { padding: 6px 2px; }
.gst-errorTitle { margin: 0 0 4px; font-size: 12.5px; font-weight: 600; }
.gst-errorMessage { margin: 0 0 10px; font-size: 12px; }
.gst-errorDetails { max-width: 100%; margin-top: 8px; text-align: left; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.gst-errorDetails summary { cursor: pointer; }
.gst-errorRaw { display: block; margin-top: 6px; padding: 7px 9px; border-radius: 6px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; }

/* ------------------------------ working copy ------------------------------ */

.gst-workingBody { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.gst-workingSplit { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(280px, 330px) minmax(0, 1fr); }
.gst-filePane { min-width: 0; min-height: 0; overflow-y: auto; border-right: 1px solid var(--gst-border-strong); scrollbar-gutter: stable; }
.gst-filePane > .gst-actionError { margin: 8px 10px; }
.gst-fileGroup { border-bottom: 1px solid var(--gst-border-strong); }
.gst-fileGroupHead { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; padding: 5px 8px 5px 12px; background: var(--gst-sidebar-bg); border-bottom: 1px solid var(--gst-border-soft); }
.gst-fileGroupTitle { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 10.5px; line-height: 1.3; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-groupLabel { display: inline-block; }
.gst-miniBtn { flex: none; display: inline-flex; align-items: center; gap: 4px; min-height: 24px; padding: 2px 6px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.gst-miniBtn:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-miniBtn:disabled { opacity: 0.45; cursor: default; }
.gst-changeItem { display: flex; align-items: stretch; border-bottom: 1px solid var(--gst-border-soft); }
.gst-changeItem:last-child { border-bottom: 0; }
.gst-changeItem:hover { background: var(--gst-surface-hover); }
.gst-changeItem.is-active { background: var(--gst-surface-selected); }
.gst-changeItem.is-conflict { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); }
.gst-changeItem.is-conflict.is-active { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 13%, transparent); }
.gst-changeSelect { flex: 1 1 auto; width: auto; min-width: 0; min-height: 32px; padding: 5px 4px 5px 12px; border-bottom: 0; }
.gst-changeSelect:hover { background: transparent; }
.gst-changeSelect.is-active { background: transparent; box-shadow: none; }
.gst-rowAction { flex: none; align-self: center; min-height: 24px; margin: 0 8px 0 2px; padding: 2px 7px; border: 1px solid var(--gst-border-input); border-radius: 5px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.gst-rowAction:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--gst-surface-hover); }
.gst-rowAction:disabled { opacity: 0.45; cursor: default; }
.gst-rowActionResolve { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent); color: var(--gst-text-warn); }
.gst-conflictBanner { display: flex; align-items: flex-start; gap: 8px; margin: 8px 10px; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); font-size: 11px; line-height: 1.5; }
.gst-conflictMark { flex: none; width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; background: var(--dsw-alias-state-warn-primary); }
.gst-cleanState { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100%; padding: 36px 20px; text-align: center; }
.gst-cleanState .gst-emptyIcon { width: 44px; height: 44px; margin-bottom: 12px; border-radius: 12px; }
.gst-cleanState .gst-emptyTitle { font-size: 14px; }
.gst-diffPane { border-left: 0; }
.gst-diffHead { position: sticky; top: 0; z-index: 2; flex: none; padding: 10px 14px; border-bottom: 1px solid var(--gst-border-strong); background: var(--dsw-alias-bg-base); }
.gst-diffFileTop { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; min-width: 0; }
.gst-diffPath { flex: 1 1 auto; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; overflow-wrap: anywhere; }
.gst-stageChips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.gst-stageChip { padding: 1px 5px; border: 1px solid var(--gst-border-soft); border-radius: 4px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 600; line-height: 1.5; }
.gst-stageChip-staged { border-color: color-mix(in srgb, var(--gst-accent) 32%, transparent); background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-stageChip-conflict { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent); color: var(--gst-text-del); }
.gst-stageChip-untracked { color: var(--dsw-alias-brand-primary); }
.gst-diffPane .gst-patch { margin: 0; border: 0; border-bottom: 1px solid var(--gst-border-soft); border-radius: 0; }
.gst-diffPane .gst-patch:last-child { border-bottom: 0; }
.gst-diffPane .gst-diffBody > .gst-muted,
.gst-diffPane .gst-diffBody > .gst-loading,
.gst-diffPane .gst-diffBody > .gst-detailError { margin: 12px 14px; }
.gst-diffPane .gst-diffBody > .gst-diffNotice { padding: 10px 14px; }

/* ------------------------------ commit dock ------------------------------ */

.gst-composer.gst-commitDock { flex: none; display: flex; flex-direction: column; gap: 8px; padding: 10px 14px 12px; border-top: 1px solid var(--gst-border-strong); background: var(--dsw-alias-bg-layer-1); }
.gst-composerHead.gst-dockHead { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 22px; }
.gst-dockTitle { margin: 0; font-size: 12.5px; line-height: 1.35; font-weight: 600; }
.gst-dockTitle:focus { outline: none; }
.gst-dockHeadActions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; }
.gst-btn.gst-aiSuggest { min-height: 24px; gap: 4px; padding: 2px 8px; border-color: color-mix(in srgb, var(--gst-accent) 36%, var(--gst-border-input)); background: var(--gst-accent-soft); color: var(--gst-accent); font-weight: 600; }
.gst-btn.gst-aiSuggest:hover:not(:disabled) { border-color: color-mix(in srgb, var(--gst-accent) 55%, var(--gst-border-input)); background: color-mix(in srgb, var(--gst-accent) 18%, transparent); color: var(--gst-accent); }
.gst-btn.gst-aiSuggest:disabled { opacity: 0.45; }
.gst-aiSuggest .gst-spinnerSmall { width: 12px; height: 12px; border-width: 1.6px; }
.gst-stagedPill { flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 2px 8px; border: 1px solid color-mix(in srgb, var(--gst-accent) 30%, transparent); border-radius: 999px; background: var(--gst-accent-soft); color: var(--gst-accent); font-size: 10.5px; line-height: 1.4; font-weight: 700; white-space: nowrap; }
.gst-stagedDot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.gst-composerFields.gst-dockFields { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 12px; align-items: stretch; }
.gst-dockFields .gst-field { gap: 4px; }
.gst-dockFields .gst-fieldLabel { display: flex; align-items: baseline; gap: 6px; font-size: 12px; line-height: 1.35; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--dsw-alias-label-primary); }
.gst-fieldMeta { font-size: 10.5px; line-height: 1.35; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.gst-dockFields .gst-input { height: 52px; min-height: 52px; padding: 8px 10px; border-radius: 6px; font-size: 12px; line-height: 1.5; }
.gst-dockFields .gst-textarea { height: 52px; max-height: 140px; resize: vertical; }
.gst-composer .gst-actionError { margin: 0; padding: 7px 9px; }
.gst-composer .gst-errorDetails { margin-top: 4px; }
.gst-dockFooter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.gst-dockOptions { flex: 1 1 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; min-height: 28px; }
.gst-dockOptions .gst-checkboxRow { min-height: 28px; gap: 7px; font-size: 11.5px; white-space: nowrap; }
.gst-dockOptions .gst-checkbox { width: 15px; height: 15px; }
.gst-dockOptionHint { font-size: 10.5px; line-height: 1.4; color: var(--dsw-alias-label-secondary); }
.gst-dockSubmitWrap { flex: 0 1 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px 10px; margin-left: auto; min-width: 0; }
.gst-dockMessage { max-width: 300px; font-size: 10.5px; line-height: 1.4; color: var(--dsw-alias-label-secondary); text-align: right; }
.gst-composerSubmit.gst-commitBtn { flex: none; width: auto; min-width: 148px; height: 32px; min-height: 32px; margin: 0; padding: 0 14px; }
.gst-cleanStage { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 36px 24px 48px; text-align: center; }
.gst-cleanStageIcon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; margin-bottom: 14px; border: 1px solid color-mix(in srgb, var(--gst-accent) 30%, transparent); border-radius: 50%; background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-cleanStageTitle { margin: 0; font-size: 16px; line-height: 1.35; font-weight: 600; }
.gst-cleanStageTitle:focus { outline: none; }
.gst-cleanStageHint { max-width: 52ch; margin: 6px 0 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.gst-cleanStage .gst-cleanAmend { flex: none; margin-top: 14px; min-height: 32px; padding: 0 14px; }

/* ------------------------------ auth ------------------------------ */

.gst-authScroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 18px 28px; scrollbar-gutter: stable; }
.gst-lede { max-width: 82ch; margin: 0 0 14px; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.gst-authGrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 12px; align-items: start; }
.gst-authCard { padding: 14px 16px; }
.gst-projectAuthCard { margin-bottom: 14px; }
.gst-projectAuthManage { flex: none; gap: 5px; }
.gst-projectAuthState { margin: 4px 0 8px; }
.gst-projectAuthState .gst-actionError { margin: 0 0 8px; }
.gst-projectAuthList { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 10px; }
.gst-projectAuthRow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(220px, 300px); gap: 8px 16px; align-items: center; min-width: 0; padding: 10px 10px; border: 1px solid var(--gst-border-soft); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.gst-projectAuthInfo { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.gst-projectAuthRealmLine { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
.gst-projectAuthRealm { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.4; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.gst-projectAuthNoCred { font-size: 10.5px; line-height: 1.45; color: var(--gst-text-warn); }
.gst-projectAuthRemotes { font-size: 10.5px; line-height: 1.45; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-projectAuthControl { min-width: 0; }
.gst-projectAuthSelect { width: 100%; min-height: 32px; cursor: pointer; }
.gst-projectAuthSelect:disabled { cursor: default; }
.gst-projectAuthEmpty { margin: 2px 0 10px; }
.gst-projectAuthFooter { margin: 2px 0 0; }
.gst-cardTop { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.gst-cardTitle { margin: 7px 0 4px; font-size: 14px; font-weight: 600; }
.gst-cardBody { margin: 0 0 10px; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.gst-authList { margin: 0; padding: 0; list-style: none; }
.gst-authRow { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 6px 0; border-top: 1px solid var(--gst-border-soft); min-width: 0; font-size: 11.5px; }
.gst-authList > .gst-authRow:first-child { border-top: 0; }
.gst-code { min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; overflow-wrap: anywhere; }
.gst-small { flex: none; max-width: 50%; font-size: 10.5px; text-align: right; overflow-wrap: anywhere; }
.gst-verifyRow { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid var(--gst-border-soft); min-width: 0; }
.gst-authList > .gst-verifyRow:first-child { border-top: 0; }
.gst-verifySha { flex: none; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.gst-verifySubject { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; }
.gst-verifyState { flex: none; font-size: 10.5px; font-weight: 600; }
.gst-callout { margin-top: 12px; padding: 10px 12px; border: 1px dashed var(--gst-border-strong); border-radius: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.6; }

/* ------------------------------ cards, controls, feedback ------------------------------ */

.gst-card { min-width: 0; border: 1px solid var(--gst-border-strong); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.gst-listHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--gst-border-strong); font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-count { display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 16px; padding: 0 4px; border-radius: 4px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums; }
.gst-count.gst-count-attention { background: var(--gst-attention-soft); color: var(--gst-attention-text); font-weight: 700; }
.gst-count.gst-count-staged { background: var(--gst-accent-soft); color: var(--gst-accent); font-weight: 700; }
.gst-count.gst-count-conflict { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--gst-text-del); font-weight: 700; }
.gst-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border: 1px solid currentColor; border-radius: 999px; font-size: 10.5px; font-weight: 600; white-space: nowrap; }
.gst-tone-ok { color: var(--gst-text-add); }
.gst-tone-warn { color: var(--gst-text-warn); }
.gst-tone-bad { color: var(--gst-text-del); }
.gst-tone-muted { color: var(--dsw-alias-label-secondary); border-color: var(--gst-border-strong); }
.gst-tone-info { color: var(--dsw-alias-brand-primary); }
.gst-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 28px; padding: 3px 10px; border: 1px solid var(--gst-border-input); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 11.5px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.gst-btn:hover:not(:disabled) { background: var(--gst-surface-hover); }
.gst-btn:disabled { opacity: 0.45; cursor: default; }
.gst-btnPrimary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-weight: 600; }
.gst-btnPrimary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: 0.88; }
.gst-btnSmall { min-height: 25px; padding: 2px 7px; font-size: 10.5px; }
.gst-btnFull { width: 100%; }
.gst-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.gst-fieldLabel { font-size: 10px; line-height: 1.3; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gst-input { width: 100%; min-height: 29px; padding: 5px 8px; border: 1px solid var(--gst-border-input); border-radius: 5px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 11.5px; line-height: 1.45; }
.gst-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.8; }
.gst-input:hover:not(:disabled) { border-color: var(--dsw-alias-label-secondary); }
.gst-input:focus { border-color: var(--gst-accent); }
.gst-input:disabled { opacity: 0.55; cursor: default; }
.gst-inputSmall { min-height: 26px; padding: 3px 7px; font-size: 11px; }
.gst-textarea { min-height: 48px; resize: vertical; }
.gst-checkboxRow { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.gst-checkbox { width: 13px; height: 13px; margin: 0; accent-color: var(--gst-accent); cursor: pointer; }
.gst-inlineHint { margin: 0; }
.gst-hint { margin: 7px 0 0; font-size: 10.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.gst-feedback { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 8px 10px 8px 11px; border: 1px solid var(--gst-border-strong); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font-size: 11.5px; }
.gst-feedbackOk { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 42%, var(--gst-border-soft)); }
.gst-feedbackError { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, var(--gst-border-soft)); }
.gst-feedbackBody { min-width: 0; }
.gst-feedbackText { display: block; font-weight: 500; overflow-wrap: anywhere; }
.gst-actionError { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin: 0 0 8px; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, var(--gst-border-soft)); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); }
.gst-actionErrorBody { min-width: 0; }
.gst-actionErrorText { margin: 0; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-actionError .gst-errorDetails { margin-top: 4px; }
.gst-loading { display: flex; align-items: center; gap: 8px; padding: 18px 4px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.gst-pageLoading { padding: 20px 0; }
.gst-spinner { flex: none; width: 14px; height: 14px; border: 2px solid var(--gst-border-strong); border-top-color: var(--gst-accent); border-radius: 50%; animation: gst-spin 1s linear infinite; }
.gst-spinnerSmall { width: 11px; height: 11px; border-width: 1.5px; }

/* ------------------------------ empty + error states ------------------------------ */

.gst-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: clamp(260px, 48vh, 520px); padding: 36px 20px 48px; text-align: center; }
.gst-emptyInline { flex: 1 1 auto; min-height: 0; padding: 32px 20px; }
.gst-emptyIcon { display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; margin-bottom: 14px; border: 1px dashed var(--gst-border-strong); border-radius: 13px; color: var(--dsw-alias-label-secondary); }
.gst-emptyTitle { margin: 0; font-size: 15px; font-weight: 600; }
.gst-emptyBody { max-width: 58ch; margin: 7px 0 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gst-emptyHint { max-width: 58ch; margin: 5px 0 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.gst-emptyActions { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; margin-top: 14px; }
.gst-path { display: block; max-width: 100%; margin: 14px auto 0; padding: 8px 10px; border-radius: 6px; background: var(--gst-surface-subtle); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; overflow-wrap: anywhere; text-align: left; }

/* ------------------------------ modal ------------------------------ */

.gst-modalBackdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.45)); }
.gst-modal { width: min(430px, 100%); padding: 16px 18px; border: 1px solid var(--gst-border-strong); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); box-shadow: 0 18px 50px var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.35)); }
.gst-modal:focus { outline: none; }
.gst-modalTitle { margin: 0; font-size: 15px; font-weight: 600; }
.gst-modalBody { margin: 8px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gst-modalActions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 7px; margin-top: 14px; }

/* ------------------------------ focus + motion + scrollbars ------------------------------ */

.gst-page button:focus-visible,
.gst-page summary:focus-visible,
.gst-page .gst-diff:focus-visible,
.gst-page input:focus-visible,
.gst-page textarea:focus-visible { outline: 2px solid var(--gst-accent); outline-offset: 2px; }
.gst-commitScroll button:focus-visible,
.gst-refsPane button:focus-visible,
.gst-filePane button:focus-visible,
.gst-commitRow:focus-visible,
.gst-page .gst-diff:focus-visible { outline-offset: -2px; }
.gst-commitScroll,
.gst-refsPane,
.gst-inspector,
.gst-filePane,
.gst-authScroll,
.gst-stateArea { scrollbar-width: thin; scrollbar-color: var(--gst-border-strong) transparent; }

@keyframes gst-spin { to { transform: rotate(360deg); } }
@keyframes gst-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(0.78); } }
.gst-viewNavPulse.is-pulsing, .gst-pendingDot.is-pulsing { animation: gst-pulse 2.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .gst-spinner, .gst-iconBtn.is-busy svg, .gst-viewNavPulse.is-pulsing, .gst-pendingDot.is-pulsing { animation: none; } }

/* ------------------------------ settings (distinct main panel) ------------------------------ */

.gst-settingsPage {
  --gst-accent: color-mix(in srgb, var(--dsw-alias-brand-primary) 74%, var(--dsw-alias-label-primary));
  --gst-accent-soft: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent);
  background: var(--dsw-alias-bg-base);
}
.gst-settingsPage .gst-input::placeholder { opacity: 1; }

.gst-settingsMasthead { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; min-height: 64px; padding: calc(12px + var(--dsh-frame-top-clearance, 0px)) 30px 12px; border-bottom: 1px solid var(--gst-border-strong); background: var(--dsw-alias-bg-layer-1); }
.gst-settingsBrand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.gst-settingsMark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: 1px solid color-mix(in srgb, var(--gst-accent) 30%, transparent); border-radius: 10px; background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-settingsBrandText { min-width: 0; }
.gst-settingsKicker { font-size: 10px; line-height: 1.25; font-weight: 700; letter-spacing: 0.13em; color: var(--dsw-alias-label-secondary); }
.gst-settingsBrandTitle { margin: 1px 0 0; font-size: 16px; line-height: 1.25; font-weight: 600; letter-spacing: -0.01em; }
.gst-settingsBack { display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 10px 0 8px; border: 1px solid var(--gst-border-soft); border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 550; white-space: nowrap; cursor: pointer; }
.gst-settingsBack:hover { border-color: var(--gst-border-strong); background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }

.gst-settingsBody { flex: 1 1 auto; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--gst-border-strong) transparent; }
.gst-settingsCanvas { width: 100%; max-width: 1100px; margin: 0 auto; padding: 28px 30px 52px; display: flex; flex-direction: column; }

.gst-settingsHero { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px 24px; min-width: 0; }
.gst-settingsHeroText { flex: 1 1 420px; min-width: 0; }
.gst-settingsEyebrow { font-size: 10px; line-height: 1.3; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--gst-accent); }
.gst-settingsTitle { margin: 8px 0 0; font-size: 30px; line-height: 1.15; font-weight: 600; letter-spacing: -0.025em; }
.gst-settingsLede { max-width: 66ch; margin: 9px 0 0; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.gst-settingsHeroMeta { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; padding-top: 20px; }
.gst-settingsMetaChip { display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 3px 9px; border: 1px solid var(--gst-border-soft); border-radius: 999px; background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; font-weight: 550; white-space: nowrap; }
.gst-settingsMetaChip.is-accent { border-color: color-mix(in srgb, var(--gst-accent) 30%, transparent); background: var(--gst-accent-soft); color: var(--dsw-alias-label-primary); }

.gst-settingsTabs { align-self: flex-start; display: inline-flex; gap: 4px; max-width: 100%; margin-top: 24px; padding: 4px; border: 1px solid var(--gst-border-soft); border-radius: 11px; background: var(--gst-surface-subtle); }
.gst-settingsTab { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; font-weight: 600; white-space: nowrap; cursor: pointer; }
.gst-settingsTab:hover { color: var(--dsw-alias-label-primary); }
.gst-settingsTab.is-active { border-color: var(--gst-border-soft); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.gst-settingsTab.is-active svg { color: var(--gst-accent); }

.gst-settingsPanel { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
.gst-settingsPanel[hidden] { display: none; }
.gst-settingsColumns { display: grid; grid-template-columns: minmax(0, 1.18fr) minmax(320px, 0.82fr); gap: 16px; align-items: start; }

.gst-settingsCard { min-width: 0; border: 1px solid var(--gst-border-soft); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.gst-settingsPanelHead { display: flex; align-items: flex-start; gap: 11px; padding: 18px 20px 14px; }
.gst-settingsPanelHeadText { flex: 1 1 auto; min-width: 0; }
.gst-settingsPanelGlyph { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 1px solid color-mix(in srgb, var(--gst-accent) 28%, transparent); border-radius: 9px; background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-settingsPanelGlyph.is-quiet { border-color: var(--gst-border-soft); background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); }
.gst-settingsPanelTitle { margin: 1px 0 0; font-size: 14px; line-height: 1.35; font-weight: 600; }
.gst-settingsPanelTitle:focus { outline: none; }
.gst-settingsPanelTitle:focus-visible { outline: 2px solid var(--gst-accent); outline-offset: 3px; }
.gst-settingsPanelDesc { max-width: 64ch; margin: 4px 0 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }

.gst-credList { display: flex; flex-direction: column; gap: 8px; padding: 0 12px 14px; }
.gst-credDefaultRow { display: flex; flex-direction: column; gap: 5px; margin: 0 20px 14px; padding: 11px 12px; border: 1px solid var(--gst-border-soft); border-radius: 10px; background: var(--gst-surface-subtle); }
.gst-credDefaultLabel { font-size: 11px; line-height: 1.4; font-weight: 600; color: var(--dsw-alias-label-primary); }
.gst-credDefaultSelect { width: 100%; min-height: 32px; cursor: pointer; }
.gst-credDefaultSelect:disabled { cursor: default; }
.gst-realmPreset { cursor: pointer; }
.gst-realmPreset:disabled { cursor: default; }
.gst-credRow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 11px 12px; border: 1px solid var(--gst-border-soft); border-radius: 10px; background: var(--dsw-alias-bg-base); transition: border-color 120ms ease; }
.gst-credRow:hover { border-color: var(--gst-border-strong); }
.gst-credAvatar { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: 1px solid var(--gst-border-soft); border-radius: 9px; background: var(--gst-surface-subtle); color: var(--gst-accent); }
.gst-credMain { flex: 1 1 160px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.gst-credName { font-size: 12.5px; line-height: 1.35; font-weight: 650; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.gst-credRealm { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; line-height: 1.4; font-weight: 550; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.gst-credUser { display: inline-flex; align-items: center; gap: 4px; min-width: 0; font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-secondary); }
.gst-credUserText { min-width: 0; overflow-wrap: anywhere; }
.gst-credMeta { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-left: auto; }
.gst-credDefaultBadge { display: inline-flex; align-items: center; min-height: 22px; padding: 1px 7px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, var(--gst-border-soft)); border-radius: 999px; background: var(--gst-accent-soft); color: var(--dsw-alias-label-primary); font-size: 10px; line-height: 1.4; font-weight: 650; white-space: nowrap; }
.gst-credStored { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 1px 7px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, var(--gst-border-soft)); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 9%, transparent); color: var(--gst-text-add); font-size: 10px; line-height: 1.4; font-weight: 600; white-space: nowrap; }
.gst-credStoredDot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.gst-credActions { display: inline-flex; align-items: center; gap: 2px; }
.gst-credAction { min-height: 26px; padding: 2px 7px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10.5px; font-weight: 550; cursor: pointer; }
.gst-credAction:hover:not(:disabled) { border-color: var(--gst-border-soft); background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-credRemove:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); color: var(--gst-text-del); }
.gst-credAction:disabled { opacity: 0.45; cursor: default; }

.gst-settingsState { padding: 2px 20px 20px; }
.gst-settingsState .gst-actionError { margin: 0 0 8px; }
.gst-credEmpty { display: flex; flex-direction: column; align-items: center; padding: 26px 20px 34px; text-align: center; }
.gst-credEmptyIcon { display: inline-flex; align-items: center; justify-content: center; width: 46px; height: 46px; margin-bottom: 11px; border: 1px solid var(--gst-border-soft); border-radius: 13px; background: var(--gst-accent-soft); color: var(--gst-accent); }
.gst-credEmptyTitle { margin: 0; font-size: 13px; line-height: 1.4; font-weight: 600; color: var(--dsw-alias-label-primary); }
.gst-credEmptyHint { max-width: 52ch; margin: 6px 0 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.gst-credDeleteError { padding: 0 20px 12px; }
.gst-credDeleteError .gst-actionError { margin: 0; }

.gst-credFormCard { position: sticky; top: 16px; }
.gst-credFormHead { display: flex; align-items: flex-start; gap: 11px; padding: 18px 20px 0; }
.gst-credFormHeading { flex: 1 1 auto; min-width: 0; }
.gst-credFormTitleRow { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; }
.gst-credFormTitle { margin: 1px 0 0; font-size: 14px; line-height: 1.35; font-weight: 600; overflow-wrap: anywhere; }
.gst-credFormDesc { margin: 4px 0 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.gst-credCancel { flex: none; min-height: 24px; padding: 2px 6px; border: 1px solid var(--gst-border-soft); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10.5px; font-weight: 550; cursor: pointer; }
.gst-credCancel:hover:not(:disabled) { background: var(--gst-surface-hover); color: var(--dsw-alias-label-primary); }
.gst-credCancel:disabled { opacity: 0.45; cursor: default; }
.gst-credFormHint { margin: 10px 20px 0; padding: 8px 10px; border: 1px solid var(--gst-border-soft); border-radius: 8px; background: var(--gst-surface-subtle); font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.gst-credFormCard > .gst-actionError { margin: 10px 20px 0; }
.gst-credForm { display: flex; flex-direction: column; gap: 12px; padding: 14px 20px 20px; }
.gst-credField { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.gst-credLabel { font-size: 11.5px; line-height: 1.35; font-weight: 600; color: var(--dsw-alias-label-primary); }
.gst-credField .gst-input { min-height: 38px; height: 38px; padding: 7px 10px; font-size: 12.5px; border-radius: 7px; }
.gst-credField .gst-input[readonly] { background: var(--gst-surface-subtle); color: var(--dsw-alias-label-secondary); cursor: default; }
.gst-credSecretRow { display: flex; align-items: center; gap: 6px; min-width: 0; }
.gst-credSecretRow .gst-input { flex: 1 1 auto; min-width: 0; }
.gst-credReveal { flex: none; height: 38px; min-height: 38px; padding: 0 11px; font-size: 11px; border-radius: 7px; }
.gst-credFieldHint { margin: 0; font-size: 10.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.gst-credSave { width: 100%; height: 38px; min-height: 38px; margin-top: 2px; padding: 0 14px; font-size: 12px; border-radius: 7px; }

.gst-settingsFoot { display: flex; align-items: flex-start; gap: 6px; margin: 14px 2px 0; font-size: 10.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.gst-settingsFoot svg { flex: none; margin-top: 1px; }

.gst-placementCard { margin-top: 14px; }
.gst-placementOptions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 0 20px 20px; }
.gst-placementOption { display: flex; align-items: flex-start; gap: 9px; min-width: 0; padding: 11px 12px; border: 1px solid var(--gst-border-soft); border-radius: 10px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font: inherit; text-align: left; cursor: pointer; }
.gst-placementOption:hover:not(:disabled) { border-color: var(--gst-border-strong); }
.gst-placementOption.is-checked { border-color: color-mix(in srgb, var(--gst-accent) 46%, var(--gst-border-strong)); background: var(--gst-accent-soft); color: var(--dsw-alias-label-primary); }
.gst-placementOption:disabled { opacity: 0.6; cursor: default; }
.gst-placementDot { flex: none; width: 14px; height: 14px; margin-top: 1px; border: 1.5px solid var(--gst-border-input); border-radius: 50%; background: transparent; }
.gst-placementOption.is-checked .gst-placementDot { border-color: var(--gst-accent); background: var(--gst-accent); box-shadow: inset 0 0 0 3px var(--dsw-alias-bg-base); }
.gst-placementOptionText { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.gst-placementOptionText strong { font-size: 12px; line-height: 1.4; font-weight: 600; }
.gst-placementOptionText > span { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }

.gst-securityPanel { gap: 14px; }
.gst-securityHeader { display: flex; align-items: flex-start; gap: 11px; padding: 2px 2px 0; }
.gst-securityHeaderText { min-width: 0; }
.gst-securityTitle { margin: 1px 0 0; font-size: 14px; line-height: 1.35; font-weight: 600; }
.gst-securityLede { margin: 4px 0 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.gst-securityFlowCard { padding: 16px 18px 18px; border: 1px solid var(--gst-border-soft); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.gst-securityFlowTitle { margin: 0 0 11px; font-size: 12px; line-height: 1.35; font-weight: 600; }
.gst-securityFlow { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.gst-securityFlowStep { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 6px; min-width: 0; padding: 10px 11px; border: 1px solid var(--gst-border-soft); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.gst-securityFlowNo { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid color-mix(in srgb, var(--gst-accent) 30%, transparent); border-radius: 50%; background: var(--gst-accent-soft); color: var(--gst-accent); font-size: 9.5px; line-height: 1; font-weight: 700; }
.gst-securityFlowText { flex: 1 1 100px; min-width: 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.gst-securityGrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.gst-securityFeature { display: flex; align-items: flex-start; gap: 10px; min-width: 0; padding: 14px 15px; border: 1px solid var(--gst-border-soft); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.gst-securityFeatureGlyph { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border: 1px solid var(--gst-border-soft); border-radius: 8px; background: var(--gst-surface-subtle); color: var(--gst-accent); }
.gst-securityFeatureText { min-width: 0; }
.gst-securityFeatureText h4 { margin: 1px 0 0; font-size: 12.5px; line-height: 1.4; font-weight: 600; }
.gst-securityFeatureText p { margin: 4px 0 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }

/* ------------------------------ responsive (container-driven) ------------------------------ */

@container gst-main (max-width: 900px) {
  .gst-commitHead,
  .gst-commitRow { grid-template-columns: var(--gst-graph-w, 84px) minmax(0, 1fr) 80px 62px; }
  .gst-colAuthor { display: none; }
}

@container gst-main (max-width: 700px) {
  .gst-historyView,
  .gst-workingView { overflow-y: auto; }
  .gst-historySplit,
  .gst-workingSplit { display: flex; flex-direction: column; flex: none; }
  .gst-commitTable { flex: none; max-height: 46vh; }
  .gst-inspector { border-left: 0; border-top: 1px solid var(--gst-border-strong); overflow: visible; }
  .gst-diffHead { position: static; }
  .gst-fileGroupHead { position: static; }
  .gst-filePane { flex: none; max-height: 42vh; border-right: 0; border-bottom: 1px solid var(--gst-border-strong); }
  .gst-diffPane { min-height: 36vh; }
  .gst-workingBody { flex: none; overflow: visible; }
  .gst-composer.gst-commitDock { position: sticky; bottom: 0; z-index: 3; }
  .gst-dockSubmitWrap { flex: 1 1 100%; }
  .gst-dockMessage { flex: 1 1 auto; max-width: none; text-align: left; }
  .gst-composerSubmit.gst-commitBtn { margin-left: auto; }
}

@container gst-main (max-width: 520px) {
  .gst-commitHead,
  .gst-commitRow { grid-template-columns: var(--gst-graph-w, 84px) minmax(0, 1fr) 56px; }
  .gst-colWhen { display: none; }
  .gst-composerFields.gst-dockFields { grid-template-columns: minmax(0, 1fr); }
  .gst-composer.gst-commitDock { position: static; }
  .gst-commitRefs { max-width: 50%; }
}

@container gst-page (max-width: 900px) {
  .gst-settingsMasthead { padding-left: 22px; padding-right: 22px; }
  .gst-settingsCanvas { padding-left: 22px; padding-right: 22px; }
}

@container gst-page (max-width: 840px) {
  .gst-settingsColumns { grid-template-columns: minmax(0, 1fr); }
  .gst-credFormCard { position: static; }
  .gst-securityFlow { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@container gst-page (max-width: 700px) {
  .gst-settingsMasthead { min-height: 56px; padding: calc(10px + var(--dsh-frame-top-clearance, 0px)) 16px 10px; }
  .gst-settingsCanvas { padding: 18px 16px 32px; }
  .gst-settingsTitle { font-size: 25px; }
  .gst-settingsHeroMeta { justify-content: flex-start; padding-top: 0; }
  .gst-settingsColumns { gap: 12px; }
  .gst-settingsTabs { width: 100%; }
  .gst-settingsTab { flex: 1 1 0; }
  .gst-settingsPanelHead { padding-left: 14px; padding-right: 14px; }
  .gst-placementOptions { padding-left: 14px; padding-right: 14px; }
  .gst-credList { padding-left: 8px; padding-right: 8px; }
  .gst-credDefaultRow { margin-left: 14px; margin-right: 14px; }
  .gst-credFormHead { padding-left: 16px; padding-right: 16px; }
  .gst-credForm { padding-left: 16px; padding-right: 16px; padding-bottom: 16px; }
  .gst-credFormHint,
  .gst-credFormCard > .gst-actionError { margin-left: 16px; margin-right: 16px; }
  .gst-settingsState { padding-left: 14px; padding-right: 14px; }
  .gst-credDeleteError { padding-left: 14px; padding-right: 14px; }
  .gst-securityGrid { grid-template-columns: minmax(0, 1fr); }
}

@container gst-page (max-width: 480px) {
  .gst-settingsTitle { font-size: 23px; }
  .gst-settingsTabs { flex-wrap: wrap; }
  .gst-settingsTab { flex: 1 1 140px; padding: 4px 9px; line-height: 1.25; white-space: normal; }
  .gst-placementOptions { grid-template-columns: minmax(0, 1fr); }
  .gst-credMeta { width: 100%; margin-left: 0; justify-content: space-between; }
  .gst-securityFlow { grid-template-columns: minmax(0, 1fr); }
}

@container gst-page (max-width: 900px) {
  .gst-workspace { grid-template-columns: 204px minmax(0, 1fr); }
  .gst-appbar { flex-wrap: wrap; align-items: flex-start; }
  .gst-appTools { width: 100%; justify-content: flex-start; }
  .gst-appTitle { max-width: 50cqi; }
  .gst-appPath { max-width: 70cqi; }
}

@container gst-page (max-width: 700px) {
  .gst-workspace { display: flex; flex-direction: column; overflow-y: auto; }
  .gst-sidebar { flex: none; border-right: 0; border-bottom: 1px solid var(--gst-border-strong); overflow: visible; }
  .gst-viewNav { flex-direction: row; overflow-x: auto; padding: 6px 8px; }
  .gst-viewNavItem { flex: none; width: auto; white-space: nowrap; }
  .gst-sidebarDivider { display: none; }
  .gst-refsPane { flex: none; max-height: 26vh; overflow-y: auto; }
  .gst-main { flex: none; overflow: visible; }
  .gst-view,
  .gst-historyView,
  .gst-workingView { overflow: visible; }
  .gst-historyView,
  .gst-workingView { overflow-y: visible; }
  .gst-commitTable { max-height: none; }
  .gst-commitScroll { max-height: 44vh; }
  .gst-appTitle { max-width: 70cqi; }
  .gst-appPath { max-width: 86cqi; }
  .gst-viewBar { flex-wrap: wrap; padding-top: 6px; padding-bottom: 6px; row-gap: 6px; }
  .gst-historyFilter { flex: 1 1 140px; width: auto; }
  .gst-changeSummary { justify-content: flex-start; }
  .gst-main > .gst-pendingBar { margin-left: 10px; margin-right: 10px; flex-wrap: wrap; }
  .gst-empty { padding-left: 14px; padding-right: 14px; }
  .gst-projectAuthRow { grid-template-columns: minmax(0, 1fr); }
}

@container gst-page (max-width: 480px) {
  .gst-appbar { padding-left: 10px; padding-right: 10px; }
  .gst-viewBar { padding-left: 10px; padding-right: 10px; }
  .gst-commitHead,
  .gst-commitRow { grid-template-columns: var(--gst-graph-w, 84px) minmax(0, 1fr) 56px; }
  .gst-colWhen { display: none; }
  .gst-composerFields.gst-dockFields { grid-template-columns: minmax(0, 1fr); }
  .gst-commitRefs { max-width: 50%; }
  .gst-historySplit { min-height: 0; }
}
`

    /* ------------------------------ plugin export ------------------------------ */

    return {
      name: 'dsh-git-tools',
      inject: ['slots', 'locale', 'layout'],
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
          key: SETTINGS_PANEL_ID,
          locale: NS,
          inject: () => ({
            onBackToChat: () => {
              if (ctx.layout !== null && ctx.layout !== undefined && typeof ctx.layout.selectPanel === 'function') {
                ctx.layout.selectPanel(null)
              }
            },
          }),
        }, MainGitSettingsPage))

        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: PANEL_ID,
          order: 20,
          locale: NS,
          label: () => t('nav.label'),
        }, ConversationGitWorkbenchPage))

        ctx.effect(() => {
          let placement = null
          let placementDisposer = null
          let disposed = false
          let placementInteracted = false

          openSettingsPanel = () => {
            try {
              const layout = (typeof ctx.get === 'function' ? ctx.get('layout') : undefined) ?? ctx.layout
              if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
                layout.selectPanel(SETTINGS_PANEL_ID)
              }
            } catch { /* layout may be unavailable */ }
          }

          const applySidebarPlacement = (next) => {
            if (disposed) return
            const mode = normalizeSidebarPlacement(next)
            if (placement === mode && placementDisposer !== null) return
            if (placementDisposer !== null) {
              try { placementDisposer() } catch { /* already disposed */ }
              placementDisposer = null
            }
            placement = mode
            if (mode === 'sidebar') {
              // The id doubles as the keyed `main` panel, so selecting the row
              // renders the settings screen.
              placementDisposer = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
                name: 'sidebar.panellist',
                id: SETTINGS_PANEL_ID,
                order: 26,
                locale: NS,
                label: () => t('nav.settingsLabel'),
              }, SettingsGlyph))
            } else {
              placementDisposer = ctx.slots.inject('sidebar.panellist.actions', () => ctx.slots.register({
                name: 'sidebar.panellist.actions',
                id: 'git-workbench-settings:entry',
                order: -10,
                locale: NS,
              }, SidebarMoreEntry))
            }
            publishSidebarPlacement(mode)
          }

          const controller = {
            set: (next) => {
              placementInteracted = true
              applySidebarPlacement(next)
            },
          }
          sidebarPlacementController = controller
          // The safe default is the More menu; a persisted preference may move
          // it to its own sidebar row as soon as the Host answers.
          applySidebarPlacement(sidebarPlacement)
          if (typeof window !== 'undefined' && typeof fetch === 'function') {
            void (async () => {
              try {
                const value = await rpcRequest({ op: 'uiSettingsGet' })
                if (!disposed && !placementInteracted) applySidebarPlacement(value?.sidebarPlacement)
              } catch { /* keep the safe More default while the Host is unavailable */ }
            })()
          }

          return () => {
            disposed = true
            if (sidebarPlacementController === controller) sidebarPlacementController = null
            if (placementDisposer !== null) {
              try { placementDisposer() } catch { /* already disposed */ }
              placementDisposer = null
            }
            openSettingsPanel = () => {}
          }
        }, 'dsh-git-tools: sidebar placement')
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
        buildGraphLayout,
        filterCommits,
        splitFilePath,
        refChipOf,
        CommitGraph,
        CommitRefChips,
        PageHeader,
        WorkspaceSidebar,
        PendingChangesBar,
        AuthPanel,
        ActionError,
        ConfirmDialog,
        FeedbackBanner,
        SyncActions,
        ChangesPanel,
        HistoryPanel,
        GitWorkbenchPage,
        GitSettingsPage,
        MainGitSettingsPage,
        SecurityModelPanel,
        ProjectCredentialsCard,
        projectCredentialValue,
        projectCredentialAutoLabel,
        credentialNameOf,
        credentialOptionLabel,
        COMMON_REALMS,
        realmPresetOf,
        RefsPanel,
        PANEL_ID,
        SETTINGS_PANEL_ID,
        SettingsGlyph,
        GitWorkbenchIcon,
        SidebarMoreEntry,
        MORE_ENTRY_CSS,
        CSS,
        normalizeSidebarPlacement,
        publishSidebarPlacement,
        subscribeSidebarPlacement,
        getSidebarPlacement,
        setSidebarPlacement,
        NS,
        RPC_PATH,
      },
    }
  },
})
