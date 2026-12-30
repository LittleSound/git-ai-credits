# Git AI Credits

Explore who contributed to a Git repository and which AI tools and models they credited. The CLI reads local commits and builds one interactive HTML file. The report UI is in Simplified Chinese.

## Run

Use Node.js 20.11 or later, npm, and Git. In a local repository, run

```sh
npx --yes github:LittleSound/git-ai-credits
```

In an interactive terminal the command opens your browser. It prints the file path in all HTML modes. No server runs in the background.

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
| `--json` | Write a machine-readable summary instead of an HTML report. It excludes commit subjects and author names. |
| `-o, --output <file>` | Write a new file at this path. An existing file is never overwritten. |
| `--no-open`, `--open` | Suppress or request browser launch. Specifying an output path suppresses launch by default. |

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

By default, HTML goes into the system temporary directory. Delete old reports when you no longer need them. Use `--json` for batch runs that need no HTML. HTML embeds names, subjects, excerpts and, with blame, example file paths. Inspect it before sharing. Only the report needs a browser. No report data goes to a hosted service.

## Development

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run typecheck
pnpm test
npm pack
```

The CLI runs directly from source. TypeScript checks the CLI and parser via JSDoc. Reports embed D3 and its copyright notice.
