# Glossary

- **Lab data**: repeatable synthetic browser measurements, not real-user telemetry.
- **Measured**: captured directly by a supported browser API or protocol.
- **Unavailable**: the browser or run cannot provide the metric.
- **Not measured**: the metric could be collected, but the required event or interaction did not occur.
- **Cold cache**: a fresh browser context for the run.
- **Warm cache**: an explicitly primed context, excluded from cold comparisons.
- **Critical chain**: resources that participate in the path toward rendering.
- **Baseline**: a previously captured result or approved DOM expectation used for comparison.
- **Storage state**: Playwright's serialized browser state for an authenticated session.
