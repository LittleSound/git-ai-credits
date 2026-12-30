# Check a squash merge locally

This exercise uses Git and Node.js 20.11 or later. It creates a small, disposable repository and never contacts a remote.

## What the reviewer sees

| Source | Agent | Harness | Model | Role |
| --- | --- | --- | --- | --- |
| First commit | Mochi | editor | model-a | implementation |
| Second commit | Mochi | editor | model-a | implementation |
| Second commit | Mochi | editor | model-b | implementation |
| PR review only | Orbit | editor | model-b | review |

The first two rows describe the same contribution in the squash.
The last two share a tool and model but have different names and roles.
The [reviewed body](reviewed.txt) therefore contains **three records and two summaries**.
The human co-author remains in a separate trailer.

## Try it

Run the following commands from the root of this repository in one shell.

```sh
example="$PWD/examples/squash"
demo=$(mktemp -d)
git init -q -b main "$demo"
cd "$demo"
git config user.name Example
git config user.email user@example.com
git config commit.gpgSign false
git commit -q --allow-empty -m "chore: start the demo"
git switch -qc retry

printf 'save\n' > cursor.txt
git add cursor.txt
git commit -q -F - <<'EOF'
feat: save the cursor

Assisted-by: editor:model-a
AI-Credit: {"role":"implementation","harness":"editor","model":"model-a","agent":"Mochi"}
EOF

printf 'restore\n' >> cursor.txt
git commit -qa -F - <<'EOF'
fix: restore the cursor after a retry

Assisted-by: editor:model-a
Assisted-by: editor:model-b
AI-Credit: {"role":"implementation","harness":"editor","model":"model-a","agent":"Mochi"}
AI-Credit: {"role":"implementation","harness":"editor","model":"model-b","agent":"Mochi"}
EOF
```

Inspect the branch. Orbit has no commit. Add the confirmed review when preparing the PR summary.
This exercise supplies that step in `reviewed.txt`.

```sh
git log --format=%B main..retry
git switch -q main
git merge --squash retry
git commit -q -m "fix: restore the cursor after a retry" -m "$(cat "$example/reviewed.txt")"
landed=$(git rev-parse HEAD)
git merge-base --is-ancestor "$landed" main
git log -1 --format=%B "$landed" > actual.txt
node "$example/compare.mjs" "$example/reviewed.txt" actual.txt
```

Expect `Matched 3 credits and their summaries.`

## Catch a missing reviewer

Remove Orbit from a copy of the landed message. Both `Assisted-by` lines still match.

```sh
grep -v '"Orbit"' actual.txt > missing-review.txt
node "$example/compare.mjs" "$example/reviewed.txt" missing-review.txt
```

Expect exit status 1 and `Missing ["review","editor","model-b","Orbit"]`.

## Use the comparison in another workflow

Keep a copy of the reviewed body outside the editable merge form.
Pass the outgoing message as the second file before merging. After merging, pass the message from the verified target commit.
See the [merge procedure](../../SPEC.md#preserve-credits-through-a-squash) for the scope and revision checks.

[compare.mjs](compare.mjs) compares nonempty sets of valid Draft 1 records and checks each message's summaries.
It also compares `AI-Credit-for` records by target ID and all four fields. Verify ancestry separately.
It ignores JSON field order, duplicate records, unrelated trailers and prose.
It assumes you already checked field values, duplicate JSON keys, human credits and the completeness of the source list.
