---
name: prepare-release
description: The checklist to go through before a new version of option-pricer is published. Use when the maintainer says they want to prepare, check or publish a release (also "准备发布" or "发布前检查"), or asks whether a change is ready to go out.
---

# Prepare a release

Look at everything that changed since the last published version, and at the older
parts that belong with it:

```bash
git diff "$(git describe --tags --abbrev=0)"
```

Read the changed files whole, not only the lines that changed. Go through every point
below, also those that seem not to apply. The examples are things that were really
missed here.

## 1. The code that changed

1. **Files and folders.** Is each in the right place, and does its name say what is in
   it? Join what is too small to stand alone, split what is too long. No two names
   that are easily mixed up (`check.ts` and `checks.ts`).
2. **Names of functions, variables, types and fields, and where they are.** One word
   for one thing, in the style of the older code (a binary option was also called
   "cash-or-nothing" in one file).
3. **Doubles and leftovers.** Is a rule written down in two places (which volatility a
   leg takes)? Is there code that nothing uses, or a simpler way to say the same?
4. **Comments.** Do they still fit the code? Those of public functions and types show
   up in the user's editor one at a time, so each has to make sense by itself.
5. **Errors.** Does a mistake in what is filled in give a message that says which field
   is wrong, and how to put it right?

## 2. The older parts that belong with it

6. **Older names and structure.** Do they still fit now that something was added
   (`option-pricer.ts` became `pricer.ts` when it held two functions)?
7. **README.** The list at the top, the table of functions and its heading ("The four
   functions" had become five), what to fill in, the TypeScript paragraph, examples
   and numbers, how it works, how it is checked, what is planned, the table of files.
   Measure again how long things take, on more than one case ("less than a tenth of a
   second" held for a short strategy, not for a long one).
8. **Tests.** Is what is new tested, also with wrong input? Do the names of the files
   and tests fit? Does `tests/reference/README.md` still say what is there?
9. **Descriptions.** `description` and `keywords` in `package.json`, and the
   description and topics on GitHub (binary options were missing there in 0.2.0).

## 3. Whether it is right

10. **What is new** agrees with answers from elsewhere or with a second method. Break
    it on purpose: a test has to fail.
11. **What is old** gives the same numbers as the last version on npm, and takes no
    longer. Install that version in an empty folder outside the project and compare
    the two on random inputs.

## 4. The release

12. **Changelog.** Everything that users notice is in it. Where their code has to
    change, it says how.
13. **Version and package.** The number follows the rule at the top of the changelog,
    and the date is filled in. `npm run check` passes. The packed package works in an
    empty project, in JavaScript and in TypeScript.
14. **Afterwards.** Install the new version from npm and try it, then make the release
    page on GitHub. Say whether the maintainer's own projects that use the package have
    to change.

## What to do with what you find

- Put small things right, and then say what they were.
- Ask first about anything that users see, such as the name of a public function.
- Report point by point, also what was looked at and is fine. Say what was not checked.
- Commit, push, merge, tag and publish only when the maintainer says so. A pushed tag
  starts `.github/workflows/publish.yml`; after that the maintainer approves the
  version on npmjs.com.
