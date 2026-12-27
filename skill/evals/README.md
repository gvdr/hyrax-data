# Does the skill help?

`questions.json` holds 20 questions with a known trap each. `run.mjs` asks them with and without the skill and scores three things: the caveat that the question calls for (a second model says yes or no), a citation of an original source, and a citation of HYRAX with its release (both by text match).

```sh
node skill/evals/run.mjs <out dir>    # needs the claude command; about $7 with these models
```

Results of 2026-12-27, release data-20261225b, Claude Code 2.1.358, model alias `sonnet`, judge alias `haiku`, one run per question:

| | Without the skill | With the skill |
|---|---|---|
| Caveat stated | 15 of 20 | 20 of 20 |
| Original source cited | 9 of 20 | 19 of 20 |
| HYRAX cited with its release | 0 of 20 | 19 of 20 |
| All three | 0 of 20 | 19 of 20 |

The question that has no citation with the skill asks whether HYRAX was peer reviewed, and uses no dataset.

Read this with care. The skill and the questions were written together, by the same author, so the questions favour it. One run per question says nothing about how much the answers vary. Only one family of models was tried.
