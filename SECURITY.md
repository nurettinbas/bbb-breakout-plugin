# Security Policy

If you find a vulnerability in this plugin or the optional analytics script, please **do not** open a public issue.

## How to report

1. Use [GitHub Private Vulnerability Reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) on this repository, or
2. Open a Security Advisory from the repository's **Security** tab.

Include the affected version (see `package.json` / `manifest.json`), a short description, and steps to reproduce. We will try to respond quickly.

## Please do not include

- Live production tokens, meeting IDs from real sessions, or full `.env` files
- Personal data of meeting attendees

## Scope

In scope: the plugin client (`src/`), the Webpack build, and `server/post_events_breakout_analytics.rb`.

Out of scope: your own LMS/API, a misconfigured BigBlueButton server, or issues that require a leaked `BBB_SECRET` / signing key.
