# Security policy

## Supported versions

The `main` branch is the supported line. There are no maintained release
branches yet.

## Reporting a vulnerability

Do not open a public issue, pull request or discussion for a security problem.

1. Use GitHub private vulnerability reporting: open the repository **Security**
   tab and choose **Report a vulnerability**. This keeps the report private
   between you and the maintainers.
2. If that form is not available, contact the repository owner
   ([@NyaPuma](https://github.com/NyaPuma)) through GitHub and ask for a private
   channel before sharing details.

Include the affected service or package, the commit, a reproduction, the
observed impact, and whether a tenant boundary may be crossed. Do not include
real personal data or live credentials.

Reports are acknowledged and triaged on a best-effort basis; no response SLA is
offered. Please allow time for a fix before any public disclosure.

## Scope

Examples of in-scope issues: authentication and session handling, tenant
resolution or isolation, Row-Level Security bypass, authorization errors,
signed-URL scope or expiry, realtime subscription authorization, secret
exposure, and injection or unsafe deserialization.

Development fixtures, default passwords in `.env.example`, and infrastructure
that is only reachable on a developer machine are not vulnerabilities by
themselves. A finding that lets one tenant read or change another tenant's data
is always in scope.
