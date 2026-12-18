# Security policy

## Reporting

Open the official [Harnessvet security advisories](https://github.com/xnwlk12-collab/harnessvet/security/advisories) page. If private vulnerability reporting is enabled, choose **Report a vulnerability**.
See the [GitHub private vulnerability reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately).

If that button is unavailable, ask a maintainer for a private reporting channel
without including the vulnerability details in the request.
Do not post vulnerability details, credentials, or private configuration in public issues.
Include the
affected version or commit, the impact, and a safe, non-executing example when
possible. Do not run target hooks or MCP commands.

## Coverage

Treat an incomplete scan as a coverage failure. Use --allow-incomplete only
after reviewing the warnings. Baselines are inventories, not signatures; generate
and review them in a trusted environment. References are bounded and source
analysis does not expand arbitrary runtime shell or application expressions.
Report output is not a substitute for a secret manager.
