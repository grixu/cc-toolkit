# Proof and code story in the Artifacts tab

Read this only when the `pr_artifacts` setting is on. The full proof and the code story are published as pull request artifacts, documents in the PR's **Artifacts** tab, and the body carries a summary with a link to each. Everything this file does not mention stays as SKILL.md says.

Artifact names are fixed: `Proof`, `Proof 2`, `Proof 3`… and `Code story`. Publishing under a name the user already has on this PR adds a new version under the same link and never touches anyone else's artifact.

## Check

Run `gh pr-artifact --help` once. When it fails, the `github/gh-pr-artifact` extension is missing: this run continues as if the setting were off, and the report says so and gives the command `gh extension install github/gh-pr-artifact`. Do not install it yourself.

## Publishing

```sh
gh pr-artifact publish <PR url> --name "<name>" --body-file "<file>" --type <type> --commit '' > "$dir/published.tsv"
```

- `<type>` is `generic` for the proof and `embedded_html` for the code story. An artifact's type can never change, so it is not left to the extension to guess.
- `--commit ''` leaves the artifact unattached to a commit. An attached one drops out of the default list after the next push.
- Success is exit code 0 with one tab-separated line: `created`, `updated` or `restored`, the artifact's number, its name, the source and an empty reason. Its link is `<PR url>/artifacts/<number>`.
- `skipped` means nothing needed saving: the artifact is current, so keep its link. When the line carries no number, take it from `gh pr-artifact list <PR url> --commit all --json number,name`.
- `created` or `updated` with a reason and a non-zero exit is a partial upload: the artifact is saved without some media. Keep it, link it, and name the reason in the report. Do not publish again, because every attempt uploads the files anew.
- Anything else is a failure, and the section below says what takes the artifact's place.

## Proof

Applies when step 2 left manifest entries.

1. **Full proof.** Write what step 4 renders for `## Proof`, without the heading, to `$dir/proof.md`, in the directory step 5 makes. After each claim add `<sub>Taken at <first 7 characters of the entry's head>.</sub>`, before its staleness line. The media are copied into `$dir` under step 5's unique names, and each one goes to `publish` as its own `--attach "$dir/<name>"`, written out in the command.
2. **More than 50 media.** One command takes at most 50. Split the proof between entries, and inside an entry only when it alone holds more than 50, into `Proof`, `Proof 2` and so on. The `more media follow in comments` line and the overflow comments are not used; on an existing PR, step 5.4 still clears the old ones.
3. **Summary.** In the body, `## Proof` keeps its place and holds only this:

   ```markdown
   ## Proof

   <sub>History was rewritten since this proof was taken.</sub>

   - <claim>
   - <claim> <sub>Commits after this proof changed its files: <hash>, <hash>.</sub>

   [Full proof in the Artifacts tab](<link>) <sub>Seeing the tab takes GitHub's Pull Request Artifacts feature preview.</sub>
   ```

   The two notes appear under the same conditions as in step 4. With several proof artifacts, link each one by its name.
4. **Order.**
   - A new PR: create it with the summary but without the link line and without any `--attach`, publish, then add the link line with `gh pr edit <url> --body-file "$dir/body.md"`.
   - An existing PR: publish first, then edit the body once, as step 1 says.
5. **Check the upload**, in place of step 5's check: `gh pr-artifact view <PR url> <number> --json body --jq .body` holds `user-attachments` URLs and no `./` reference outside its transcript code blocks.
6. **Leftovers.** After a successful publish, list the names with `gh pr-artifact list <PR url> --commit all --json name --jq '.[].name'` and delete each `Proof <k>` this run did not publish with `gh pr-artifact delete <PR url> "Proof <k>" --yes`. An empty manifest list deletes `Proof` too, along with the body's section. Always delete by name, which reaches only the user's own artifact; a "not found" answer means it is someone else's, so leave it. With no manifest, the artifacts stay as they are.
7. **Failure.** Put the full `## Proof` section of step 4 in the body after all, with its `--attach` flags on `gh pr edit` and step 5's overflow comments, and give the reason in the report.

The proof label follows the summary by the same rule as the full section.

## Code story

- **Start.** Add `pr-artifact` to the arguments in the subagent's prompt. A `claude.ai` link from an earlier run still goes in as `story <that link>`.
- **Finish.** The subagent ends with `status=local` and the `path` of a page made for the tab. Any other status comes from a code-story release without `pr-artifact`: its page needs JavaScript, so do not publish it here, and follow SKILL.md's **Finish** instead. Once the PR exists, publish that file as `Code story` and make sure the body has SKILL.md's `## Code story` section with the artifact's link, replacing a `claude.ai` link. Add `<sub>Seeing the tab takes GitHub's Pull Request Artifacts feature preview.</sub>` after the link.
- **Report.** The story is visible to everyone who can read the repository, which for a public repository is everyone. Say so for a `created` one, in place of the note about a private page. After a `claude.ai` link was replaced, say that the old page still exists.
- **Failure.** When publishing fails, or the subagent returns no path, leave the body as it is and report the reason and the story's path. Do not delete the file.
