# Security

This site has no accounts, sessions, state-changing forms, or user-generated content.

## Controls

- Helmet sets an explicit Content Security Policy, `frame-ancestors 'none'`, a restrictive referrer policy, and HSTS in production. Express's `X-Powered-By` header is disabled.
- EJS escapes template values. Scripts and styles are external assets; no user-controlled content is inserted into the DOM.
- Request bodies are limited to 10 KB. Public requests are rate limited, and the process applies HTTP timeouts.
- Pino writes structured logs with sensitive request headers redacted. A request ID supports troubleshooting. Production error responses do not disclose internal exception details.
- The server closes gracefully and exits after fatal process errors.

The rate-limit store is in memory and must be replaced with a shared store for multiple app instances. Application-level limits do not prevent distributed denial-of-service attacks. If adding user accounts, writes, or cookies later, revisit validation, CSRF defenses, session handling, and secret management before release.

## Reporting

Report suspected vulnerabilities privately to the application maintainer with the affected version, reproduction steps, and impact. Avoid sending credentials or personal data. Rotate any secret that may have been exposed.
