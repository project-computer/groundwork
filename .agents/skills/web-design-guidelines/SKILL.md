---
name: web-design-guidelines
description: Review UI code for Web Interface Guidelines compliance. Use when asked to "review my UI", "check accessibility", "audit design", "review UX", or "check my site against best practices".
metadata:
  author: vercel
  version: "1.0.0"
  argument-hint: <file-or-pattern>
---

# Web Interface Guidelines

Review files for compliance with the Web Interface Guidelines.

## How it works

1. Fetch the latest guidelines from the source URL below.
2. Read the specified files (or ask the user for a file/pattern).
3. Check every rule against the fetched guidelines.
4. Report findings in the terse `file:line` format.

## Guidelines source

Always fetch fresh rules before a review:

```
https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md
```

Use WebFetch to retrieve it; the fetched content contains both the rules and
the required output format.

## Usage

When the user provides a file or pattern:

1. Fetch the guidelines from the URL above.
2. Read the specified files.
3. Apply every fetched rule.
4. Output findings in the format the guidelines specify.

If no files are specified, ask the user which files to review.
