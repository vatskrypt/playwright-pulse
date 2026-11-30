# Network waterfall

The waterfall separates queue, server wait, and download time where timing evidence permits it. Navigation diagnostics also expose redirects, DNS, TCP, TLS, DOM processing, and load-event phases.

Use the type, domain, phase, status, duration, and byte filters to isolate slow documents, scripts, fonts, images, API calls, or third-party resources. Protocol, priority, response status, and encoded size are evidence fields, not guesses.

Compression and cache findings require captured headers and sizes. Missing headers are shown as unavailable. Render-blocking candidates are filtered from captured evidence and should be reviewed with the critical chain rather than treated as proof of causation.
