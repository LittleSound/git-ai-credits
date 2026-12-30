# Git AI Credits for VS Code

Open a tracked file in a trusted Git workspace. The extension uses the Git executable on your PATH.
The active line shows the author, date, named agents, harnesses, models and roles.
Hover over a line to see the change and its disclosure. Gray text marks uncommitted lines.

- Click the status bar or run **Git AI Credits: Inspect Line or Selection** to group a range by commit.
- Use **Toggle File Annotations** in the editor title bar to show credits on all visible lines.
- Use **Show Line History** to trace a line or selection. Pick a revision to compare it with its parent.
- Use **Compare with Previous Revision** to open the native diff editor. Changes in the current buffer compare against HEAD.
- Use **Copy Commit ID** to copy the last change on the current line.

The default follows the first parent. Configure `gitAiCredits.currentLine`, `gitAiCredits.fileAnnotations` and `gitAiCredits.allParents` in Settings.
Git AI Credits reads local Git history and passes unsaved editor contents to local Git through stdin.
It never sends code to a hosted service. The view supports tracked text files up to 2 MiB and 50,000 lines.
A disclosure records participation in a commit. It cannot prove authorship of an individual line.
See the [disclosure draft](https://github.com/LittleSound/git-ai-credits/blob/main/SPEC.md) for the format.
