# AI contribution disclosure for Git

**Draft 1 · Open for feedback**

A reader with only the target branch must be able to recover every disclosed agent, harness, model and role for a change.
A reviewer can contribute without making a commit.
This proposal covers disclosure, merging and reporting. It defines no approval or signature mechanism.

## A commit you can copy

```text
fix: keep the cursor stable after a retry

Restore the saved position before the next read.

Assisted-by: editor:model-a
Assisted-by: inspector:model-b
AI-Credit: {"role":"implementation","harness":"editor","model":"model-a","agent":"Mochi"}
AI-Credit: {"role":"review","harness":"inspector","model":"model-b","agent":"Orbit"}
```

Write one `AI-Credit` per distinct contribution and derive the short `Assisted-by` list from those records.
Existing tools can read the summary. The full record binds the four fields even when several agents share a model.

For squash merges, [prepare the final message and verify the landed commit](#preserve-credits-through-a-squash).
The [local exercise](examples/squash/) includes a model switch, a repeated credit and a review without a commit.

## Write the records

Use the final [Git trailer block](https://git-scm.com/docs/git-interpret-trailers) after a blank line.
Put each trailer on one physical line. Keep all trailers together, including human credits.
Write the shown key spelling. Readers must match trailer keys without regard to ASCII case.

Each `AI-Credit` value is a UTF-8 JSON object with exactly four unique keys.

| Field | Meaning | Example |
| --- | --- | --- |
| `agent` | Public name of the particular assistant or bot that did the work | `"Mochi"` |
| `harness` | Product or framework running the agent, in lowercase kebab case | `"editor-cli"` |
| `model` | Exact model ID or version the runtime reported | `"provider/model-a:2"` |
| `role` | One kind of work that contributed to this change | `"review"` |

Use nonempty strings without outer whitespace or control characters.
Use JSON `null` for an unavailable, unnamed or private agent, harness or model.
Keep each key present. Use `unspecified` for an unknown role.
When nobody reports AI use, omit both trailers. An empty result leaves participation unknown.
Never infer a model from a product name or an agent name from a Git account.
Use public aliases. Omit private handles, prompts, session IDs and credentials.

| Role | Work to record |
| --- | --- |
| `implementation` | Write or change code, tests or configuration, including fixes |
| `review` | Inspect a change and give feedback |
| `validation` | Run checks, reproduce a problem or verify a fix |
| `design` | Plan the solution or design an interface |
| `orchestration` | Coordinate other agents |
| `documentation` | Write or edit documentation |
| `pr` | Prepare the pull request |
| `commit-message` | Write the commit message |
| `unspecified` | The evidence gives no role |

Record each participating subagent separately. If an agent reviews and then writes a fix, record both roles.
When an agent changes models, keep both records. When two named agents share a model, keep both names.
A name has local meaning. It cannot prove a stable identity across repositories.

Compare decoded four-field tuples exactly, including case and `null`. Ignore JSON key order, spacing and trailer order.
Collapse identical tuples within one change. Never join separate lists of names, models and roles by position.
Treat the role list as closed for Draft 1. Flag malformed or unsupported records for review. Preserve the original evidence when importing history.

### Keep Assisted-by readable

Use the [Linux 7.1 Assisted-by convention](https://docs.kernel.org/7.1/process/coding-assistants.html#attribution) for the summary.
Its first component identifies the tool or framework. This draft calls that component the harness.

Write one `Assisted-by: <harness>:<model>` for each distinct pair across all roles.
Use `unknown` for a missing component. If the model contains whitespace, use `unknown` there and retain its exact ID in JSON.
Split the pair at the first colon. Omit optional tool names in new summaries.
Deduplicate after rendering. A matching summary contributes no extra credit.
If the two sets disagree, resolve the discrepancy before merging.

Keep `Co-authored-by` for human contributions. Never invent an email, sign-off or approval for an agent.
Git authors, committers and bot accounts describe a separate part of the history.

## Preserve credits through a squash

**Acceptance test.** The reviewed records and summaries must match the ones on the actual target commit.
A check on the pull request alone cannot establish this.

For an existing merge checklist, add these steps.

- [ ] Gather disclosures from the exact PR range and any work outside that range.
- [ ] Review the full records and derived summaries. Save them with the reviewed revisions.
- [ ] Compare the outgoing squash body against the saved records. Stop on differences.
- [ ] Verify the actual target commit and compare again. Report any lost or changed fields.

### 1. Gather the work

1. Record the target branch, base commit and reviewed head commit. Inspect the final diff.
2. Collect all PR commits, including side branches. With complete Git history, use [`git rev-list "$base..$head"`](https://git-scm.com/docs/git-rev-list).
3. Collect explicit disclosures from the PR author, reviewers and other participating agents. Include reviews without commits.
4. Resolve ambiguous imports with the contributors. Deduplicate records and regenerate the summary.
5. Check the result against the final scope. Document any exclusions or corrections in the review.

The [GitHub PR commits endpoint](https://docs.github.com/en/rest/pulls/pulls#list-commits-on-a-pull-request) returns at most 250 commits.
If history is incomplete, obtain the full range before claiming coverage.
Do not interpret missing branch trailers as proof that the PR had no AI review.
For stacked PRs, finish and verify each parent first. Recheck the child diff and exclude work already credited upstream.
A squash can leave the original parent commits in the child branch.

### 2. Review the exact message

Put the reviewed trailer block at the end of the raw PR description, outside Markdown fences.
Keep the reviewed block separately with the base and head IDs until verification succeeds.
Prepare the complete squash body with its prose, human trailers and the same disclosure block.
Check the actual outgoing message against that saved block.

If the head, base, scope, reviews or disclosures change, refresh the affected records and repeat the comparison.
A head check cannot detect an edited PR description or a new review.

### 3. Send the reviewed block

- **Web UI.** [GitHub squash settings](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/configuring-commit-squashing-for-pull-requests) can prefill the title and PR description. Inspect the [editable merge message](https://docs.github.com/en/pull-requests/reference/pull-request-merges#merge-message-for-a-squash-merge) before confirming. Restore missing trailers.
- **Direct merge.** Give the merge tool the reviewed head ID and complete body. The following [GitHub CLI command](https://cli.github.com/manual/gh_pr_merge) performs a real merge. Use it only for an authorized PR.
- **Queue or auto-merge.** Verify that the integration preserves the body. Treat an enqueued request as pending. If the integration cannot enforce the message, report that limitation.

```sh
gh pr merge "$pr" --squash --match-head-commit "$head" --body-file "$body"
```

A repository that requires preservation must control the final message on every allowed merge path.
A PR template or a passing check alone leaves room for a last-minute edit.

### 4. Read back the result

Obtain the actual squash commit ID from the merged PR. Confirm the target branch and fetch its latest history.
The branch tip can move. A temporary test merge can have a different message.

```sh
git fetch origin main
git merge-base --is-ancestor "$landed" origin/main
git log -1 --format=%B "$landed" | git interpret-trailers --parse --no-divider
```

Stop if the commit is unreachable. Compare both sets with the saved block, including names, roles and unknowns.
Equal counts can hide a changed model or a missing reviewer.
Check raw lines for wrapping before parsing because Git unfolds continuation lines.

On failure, report the commit ID and exact differences. Keep the reviewed block and pause dependent merges.
If the commit already landed, publish a reviewed correction linked to its full ID under the repository's contribution policy.
Label recovered evidence separately in reports. Never rewrite shared history automatically.

### Other ways to land changes

- **Direct commits.** Include the block before committing. Read back the published commit.
- **Merge commits.** Put the aggregate block on the merge commit so first-parent readers can recover the full change.
- **Rebase merges.** Preserve each commit's own records. Attach PR-only work once to the final rewritten commit. Verify the union across all landed commits.
- **Mirrors and exports.** Check the destination commit after any message rewrite. If policy removes details, report the loss of coverage.

## Add missing credits to published work

To disclose previously omitted participation, add a trailer to a later commit on the same branch.
Use `AI-Credit-for: <full-commit-id> <record>` with the original commit's full object ID and one Draft 1 JSON record.
Repeat the trailer for each missing record. Replace the example ID with the actual ID.

```text
AI-Credit-for: 0123456789abcdef0123456789abcdef01234567 {"role":"review","harness":"inspector","model":"model-b","agent":"Orbit"}
```

Confirm the evidence with the contributor first. The later commit keeps its own `Assisted-by` and `AI-Credit` records separately.
Exclude historical additions from its summary. When squashing, preserve the reviewed `AI-Credit-for` lines too.

Readers must verify that the target is a strict ancestor of the reporting commit.
Apply the record to the target only when both commits appear in the selected history.
Retain a link to the reporting commit and mark the credit as a later disclosure.
Deduplicate identical records. A matching short summary on the target gains detail without adding another participation.
Preserve every existing full record. This mechanism only adds missing information. It cannot revoke a disputed claim.

## Read existing histories

Use the strongest explicit evidence available. Match historical trailer keys case-insensitively. Keep its source and distinguish historical imports from reviewed records.

| Input | Safe interpretation |
| --- | --- |
| `Assisted-By: editor:model-a` | Harness and model only. Use `agent: null` and role `unspecified`. |
| `AI-Assisted-by: review:editor:model-a` | One review with a known pair and no reported name. |
| `Co-authored-by-agent` and `Co-authored-by-model` | Import only unambiguous pairs. The old agent field can mean a harness. |
| `Commit-Message-Assisted-by` | Credit message preparation only. |
| Agent tables, tool signatures or known AI co-author aliases | Retain explicit fields and mark the source. Confirm ambiguous mappings before publication. |
| Tool mentions, quoted examples, speculative labels or an unknown bot account | Insufficient evidence for an AI credit. |

When a summary or older pair matches a full record, count the full record once.
Preserve unmatched evidence for review. Never expand two lists into every possible combination.
Only enrich partial records when a contributor confirms the mapping.

For example, four commits can use two models under one harness. If only the pairs survive, preserve that uncertainty.

```text
Assisted-by: editor:model-a
Assisted-by: editor:model-b
AI-Credit: {"role":"unspecified","harness":"editor","model":"model-a","agent":null}
AI-Credit: {"role":"unspecified","harness":"editor","model":"model-b","agent":null}
```

## Report what the evidence supports

- State the revision, history policy, unit and denominator. Separate target-branch records from PR-only recovery.
- Count each participating agent, model or harness once per change in its own ranking. Shares can overlap.
- For merged PR totals, count the aggregate or the source commits once. Keep those two views separate.
- Separate implementation, review and other roles. Only explicit implementation qualifies for an implementation metric.
- Label missing disclosures as unknown. A disclosure rate measures recorded participation. It cannot measure the fraction of code written by AI.
- Git blame identifies the last recorded change to a line. Never assign its lines to individual models from these records alone.
