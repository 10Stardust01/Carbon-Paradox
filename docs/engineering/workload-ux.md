# Workload creation reconciliation
- Preserve local release/deadline input; preview mapped historical dates. Record wall-clock creation and submitted dates separately from replay dates for new jobs. Existing records without metadata remain as stored.
- Workflow and task names are human-readable; stable internal IDs and dependency references are separate. Require unique workflow names and distinct task names inside each workflow. Existing duplicate labels remain unchanged but can be distinguished by workflow.
- Compact modal with presets, direct duration and energy fields, optional advanced identifiers, dependency check, inline validation, and automatic close on submission. Workspace policy remains queue-wide.
- Queue and inspector use higher-contrast statuses. No physical execution or fabricated attempt information.

Validation checkpoint: commit 02578ca passed 64 unit tests, production build, and Chromium integration including duplicate-name rejection, two named tasks, direct energy input, automatic dialog close, cancellation and persistence (Actions run 48976962341). Apply display-name fallback to all scheduling, chart and decision drill-downs, not just the queue. Original judge site unchanged.
