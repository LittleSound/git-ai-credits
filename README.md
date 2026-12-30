# Git AI Credits

Explore Git authors, AI agents, tools and models in an interactive report or directly in [VS Code](extension/README.md).
Inspect a file, select lines and compare changes. The report UI is in Simplified Chinese.

## Run

Use Node.js 20.11 or later, npm, and Git. In a local repository, run

```sh
npx --yes github:LittleSound/git-ai-credits
```

In an interactive terminal the command opens a local viewer. Press Ctrl+C to stop it.
To export one offline HTML file instead, use `--output report.html`.

To install once and run offline, use

```sh
npm install -g github:LittleSound/git-ai-credits
git-ai-credits
```

You can also run from a subdirectory, pass another local repository, or select a branch without switching to it.

```sh
git-ai-credits ../another-project --ref origin/main
git-ai-credits --since 2026-01-01 --limit 1000 --output credits.html
git-ai-credits --all-parents --json
git-ai-credits --blame --no-open
```

| Option | Behavior |
| --- | --- |
| `--ref <ref>` | Start at a local branch, remote-tracking ref, tag, or commit. Defaults to HEAD. |
| `--remote <name>` | Select a remote for commit links. By default the CLI checks the ref, its tracked upstream, and origin. |
| `--all-parents` | Walk all reachable commits. The default follows only the first parent of each merge. |
| `--since <date>`, `--limit <n>` | Restrict the history with Git date and count filters. |
| `--blame` | Trace surviving source lines. This can be slow. It requires local trees and file contents. |
| `--file <path>` | Open a tracked file at the selected revision. Prefer a repository-relative path. |
| `--lines <range>` | Select one line or an inclusive range in that file, starting at 1. |
| `--serve` | Start the interactive viewer even when stdout is redirected. Use `--no-open` to print the URL without launching a browser. |
| `--json` | Print aggregate counts. With `--file`, include the selected source lines, original paths and commit details instead. |
| `-o, --output <file>` | Write a new file at this path. An existing file is never overwritten. |
| `--no-open`, `--open` | Suppress or request browser launch. Specifying an output path suppresses launch by default. |

## Inspect code

```sh
npx --yes github:LittleSound/git-ai-credits --file src/index.ts --lines 12-35
git-ai-credits --ref origin/main --file src/index.ts --lines 12 --json
git-ai-credits --file src/index.ts --lines 12-35 -o selection.html
```

1. Open **代码** and search by path. Use Ctrl+P or Cmd+P to switch files.
2. Hover over a line to see its last change. Click it, then Shift-click another line to select a range.
3. Enter a range in the toolbar or use Shift with the arrow keys. Ctrl+F or Cmd+F searches file contents.
4. Read the line counts by commit. Expand a change to see the patch for that range.
5. From a commit in the overview, choose **查看改动文件** to browse its paths that still exist at this revision.

The browser reads tracked blobs at a fixed revision. Restart the viewer after pulling changes.
It uses [Git blame](https://git-scm.com/docs/git-blame) with whitespace ignored. Range history uses Git log -L and shows up to 40 changes.
History can include changes outside the overview filters. Such commits have no attribution details in the filtered report.
Text previews support up to 2 MiB and 50,000 lines.

An offline file report contains the entire named file and the initial selection's patch history.
Select other lines offline to inspect attribution. Use the live viewer for other files and new patches.

## VS Code

Open a trusted repository and run **Git AI Credits: Toggle File Annotations** from the Command Palette.
Hover over a tracked line, select code and click the status bar, or open the **Git AI Credits** editor context menu.
Compare revisions in the native diff editor. The extension accounts for unsaved edits and marks new lines as uncommitted.
See the [extension guide](extension/README.md) for commands and settings.

To build and install a VSIX from this checkout, run the following commands from the root.

```sh
pnpm run package:vscode
code --install-extension git-ai-credits-0.3.0.vsix
```

## Read the report

- **Sankey diagram**. Each path links a Git author, a harness and a model. When the history includes named agents, switch the first column to agent names. Node heights and ribbon widths use one linear scale. Select either to inspect the source commits.
- **Rankings**. Each author, agent, harness or model gets one count per commit. A commit can credit more than one entry. The percentages can sum to more than 100%.
- **All authors**. Each bar counts commits by Git author display name, including bots. The green segment counts commits with AI disclosures. Names can collide or change.
- **Evidence**. Filter by month or role. Search by author, tool, model, subject or SHA. Open a commit to inspect its attribution excerpts. Links support GitHub, GitLab and Bitbucket Cloud.
- **Surviving lines**. With `--blame`, Git traces selected source files at the chosen revision with `-w` and the same parent policy. The count includes comments and blank lines. The report excludes common generated files, build directories and dependency trees. It counts only lines last changed by commits in the selected history. The implementation metric includes only commits with an explicit implementation or fix credit. A review or unspecified role alone contributes no lines.

An AI disclosure describes participation in a commit. It cannot establish who wrote each line. Missing disclosures, shallow history and squash merges can hide contributions. The CLI does not infer authorship from code style or read external PR reviews.

## Record credits

Read the [AI contribution disclosure draft](SPEC.md) and [try a squash merge locally](examples/squash/).
The draft pairs each agent name with a harness, model and role. It covers reviews that produce no commits.

```text
Assisted-by: editor:model-a
AI-Credit: {"role":"implementation","harness":"editor","model":"model-a","agent":"Mochi"}
```

The report reads Draft 1 records and ignores matching summary duplicates. Keep both lines for tools that read only `Assisted-by`.
Use the agent selector in either chart, search for a name, or filter by role.
The JSON summary includes `agents` and `namedAgent`, the number of commits with a named agent.
The report uses a unique matching Draft 1 spelling for older model labels. Ambiguous IDs remain separate.
The CLI reads disclosures already in Git. It does not fetch PRs or modify merge messages.

To add missing credits to published work, use [`AI-Credit-for`](SPEC.md#add-missing-credits-to-published-work).
The report links the original commit to the later disclosure. The JSON field `backfilled` counts original commits with additional records.
Both commits must appear in the selected history.

### Formats the report reads today

The report can read roles from these existing trailers.

```text
AI-Assisted-by: implementation:editor:model-a
AI-Assisted-by: validation:editor:model-b
AI-Assisted-by: review:reviewer:model-c
```

The parser also reads combined disclosures in existing histories.

```text
Assisted-by: editor:model-a
Co-authored-by-agent: editor
Co-authored-by-model: model-a
```

Matching fields above count as one participation. The parser also reads Agent sections, Markdown tables, recognized AI co-authors and tool signatures. A separate field identifies commit message assistance. A provisional `Assume-` field alone does not count.

## Privacy and disk use

npm downloads the package and dependencies on first use. The analyzer reads local history without a fetch or checkout. Refresh remote-tracking refs yourself before analysis if needed. A normal scan also works with bare, commit-only repositories.

The interactive viewer listens on loopback at a random private URL. Keep that URL private and stop the viewer with Ctrl+C.
No report data goes to a hosted service. Fetch dependencies first if you need to work offline.
Without an output path, static exports go into the system temporary directory. Delete old reports when you no longer need them.
HTML embeds names, subjects and excerpts. File reports and file JSON contain source code. Inspect exports before sharing.

## Development

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run typecheck
pnpm test
npm pack
```

The CLI runs directly from source. TypeScript checks the CLI and parser via JSDoc. Reports embed D3 and its copyright notice.
