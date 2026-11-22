# Stage 3 DevTools validation guide

This is a procedure, not a claim that DevTools comparison has been performed. Use the same URL, authenticated/public mode, browser project, throttle profile, batch, and run conditions as the Pulse evidence.

## LCP

Open Chrome DevTools Performance, record a page load, and inspect the LCP marker and highlighted node. Compare the node selector/tag, frame, timestamp, and attribution breakdown with Pulse's web-vitals evidence. A missing LCP element in Pulse remains unavailable; do not substitute the DevTools node retrospectively.

## INP and interactions

Record the exact approved/scripted interaction in the Performance panel. Compare Event Timing interaction ID/target, input delay, processing, presentation delay, and frame. Playwright duration is automation overhead, not INP. LoAF/script overlap is supporting evidence, not proof of causation.

## CLS

Enable layout-shift regions and inspect each shift's timestamp, value, source node, and rectangles. Compare source selectors and frame identity. Treat a shifted node as an observed source, not automatically the root cause.

## Network and server timing

Use the Network panel's timing breakdown, status, transfer size, cache/compression headers, and Server-Timing entries. Compare exact request URL/host and phase timings. Without Server-Timing, do not label response wait as backend processing.

## CSS, fonts, and payload

Use Coverage for stylesheet used/unused bytes and the Network panel for transfer/download timing. Compare render-blocking context and measurement window. Coverage after idle is not proof of first-paint unused CSS. Inspect font-display and image intrinsic dimensions where available.

## DOM and frames

Use the Elements and Performance panels to inspect node count, deep/large subtrees, and embedded frames. Keep parent and child metrics separate; note frame URL/origin and browser limitations. Record the Pulse batch/run/profile references alongside any manual comparison.
