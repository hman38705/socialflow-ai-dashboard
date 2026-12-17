# Data Retention and Pruning Policy

This document describes retention behavior in the backend. The authoritative definition of every retention variable, its default and its allowed values is the Zod schema in [`backend/src/config/config.ts`](../src/config/config.ts); if this document and the schema ever disagree, the schema wins and this document should be corrected.

## Scope and ownership

- Runtime config source (authoritative): `backend/src/config/config.ts`
- Retention config assembly: `backend/src/config/runtime.ts`
- Pruning engine: `backend/src/retention/dataPruningService.ts`
- Scheduler job: `backend/src/jobs/dataPruningJob.ts`
- Manual runner entrypoint: `backend/src/scripts/data-pruning.ts`

## Retention targets and default windows

The pruning engine handles two categories.

| Category        | Default path targets | Default retention window | Config keys                                                       |
| --------------- | -------------------- | ------------------------ | ----------------------------------------------------------------- |
| Logs            | `logs`               | `30` days                | `DATA_RETENTION_LOG_DAYS`, `DATA_RETENTION_LOG_PATHS`             |
| Analytics files | `data/analytics`     | `90` days                | `DATA_RETENTION_ANALYTICS_DAYS`, `DATA_RETENTION_ANALYTICS_PATHS` |

Notes:

- Paths are comma-separated lists; each path is resolved relative to backend process `cwd` when not absolute.
- Eligibility is based on file `mtime` (last modified time), not filename date or creation time.
- Missing target paths are handled according to `DATA_RETENTION_MISSING_PATH_POLICY` (see [Missing path policy](#missing-path-policy) below).

## Missing path policy

When a configured retention path does not exist, the pruning run consults `DATA_RETENTION_MISSING_PATH_POLICY`. The variable names, defaults and allowed values below are taken from the schema in `backend/src/config/config.ts`; keep this table in sync with that file when changing either.

| Variable                                      | Default | Allowed values           |
| --------------------------------------------- | ------- | ------------------------ |
| `DATA_RETENTION_MISSING_PATH_POLICY`          | `warn`  | `warn`, `fail`, `ignore` |
| `DATA_RETENTION_MISSING_PATH_ALERT_THRESHOLD` | `3`     | positive integer         |

The modes documented here (`warn`, `fail`, `ignore`) are the values accepted by the schema. The Kubernetes CronJob manifest at [`k8s/base/data-pruning-cronjob.yaml`](../../k8s/base/data-pruning-cronjob.yaml) is the deployment reference for the scheduled job; note that it currently lists `skip`/`prune` values that differ from the documented modes. Treat `backend/src/config/config.ts` as authoritative, and do not infer behavior from the manifest's values.

### Mode semantics

`DATA_RETENTION_MISSING_PATH_POLICY` supports `warn`, `fail`, and `ignore`.

#### `warn` mode (default)

- Each missing path is logged as a warning and counted toward the run's missing-path total.
- Pruning continues for all remaining paths.
- If the missing-path count reaches `DATA_RETENTION_MISSING_PATH_ALERT_THRESHOLD`, an alert is emitted for the run.
- When to use: the recommended default for most deployments. It keeps pruning running while surfacing missing paths so operators can investigate before data loss is masked.

#### `fail` mode

- The first missing path aborts the pruning run with an error.
- No further paths are processed after the failure.
- When to use: environments where a missing path indicates a serious misconfiguration (for example, an unmounted volume) and pruning must not proceed silently. Use with care in production: a path that is temporarily absent will stop pruning entirely.

#### `ignore` mode

- Missing paths are silently skipped; no warning is logged and they are not counted toward the alert threshold.
- Pruning continues for all remaining paths.
- When to use: only when missing paths are expected and benign (for example, optional category directories that are intentionally absent). Avoid in production, as it can mask data loss.

### Alert threshold

`DATA_RETENTION_MISSING_PATH_ALERT_THRESHOLD` (default `3`) controls when a `warn`-mode run raises an alert.

- Counting is per run: the missing-path total is reset at the start of each pruning run and is not carried across runs.
- The alert fires when the number of missing paths encountered during the run is greater than or equal to the threshold (default: 3 or more missing paths in a single run).
- The threshold has no effect in `fail` mode (the run aborts on the first missing path) or `ignore` mode (missing paths are not counted).

## Emitted metrics

When running via the BullMQ worker in [`backend/src/jobs/dataPruningJob.ts`](../src/jobs/dataPruningJob.ts), each pruning execution updates the following Prometheus counters (defined in [`backend/src/lib/metrics.ts`](../src/lib/metrics.ts)) and OpenTelemetry span attributes on the `data-pruning.run` span:

| Symbol (`dataPruningJob.ts`) | Prometheus metric | When incremented |
|---|---|---|
| `filesPrunedTotal` | `files_pruned_total` | Incremented by `summary.deletedFiles` on completed run |
| `filesArchivedTotal` | `files_archived_total` | Incremented by `summary.archivedFiles` on completed run |
| `dataPruningErrorsTotal` | `data_pruning_errors_total` | Incremented by `1` when a worker run fails (`failed` event) |

Span attributes recorded on `data-pruning.run`: `pruning.deleted_files`, `pruning.archived_files`, `pruning.scanned_files`, and `pruning.error_count`.

## Operational behavior

The scheduler and mode variables below are defined in `backend/src/config/config.ts`; the defaults and allowed values listed here mirror that schema.

| Variable                    | Default        | Allowed values / notes                                        |
| --------------------------- | -------------- | ------------------------------------------------------------- |
| `DATA_PRUNING_ENABLED`      | `true`         | boolean; when `false` the scheduler is not started            |
| `DATA_PRUNING_CRON`         | `0 2 * * *`    | cron expression (daily at 02:00 in server local timezone)     |
| `DATA_PRUNING_QUEUE`        | `data-pruning` | non-empty string; BullMQ queue name                           |
| `DATA_RETENTION_MODE`       | `archive`      | `archive`, `delete`                                           |
| `DATA_RETENTION_ARCHIVE_DIR`| `archive`      | non-empty string; archive root used in `archive` mode         |

- Scheduler start: automatic when backend boots (`startDataPruningJob()` in server bootstrap).
- Scheduler gating: if `DATA_PRUNING_ENABLED=false`, scheduler is not started.

## Mode semantics

`DATA_RETENTION_MODE` supports `archive` and `delete` (the only values accepted by the schema).

### `archive` mode (default)

- Eligible files are moved (`fs.rename`) from target paths to `DATA_RETENTION_ARCHIVE_DIR`.
- Category subfolders are added under archive root:
  - `<archive-dir>/logs/...`
  - `<archive-dir>/analytics/...`
- Relative path from the original target root is preserved.

Example:

- Source: `logs/api/2026-01-01.log`
- Archive root: `cold-storage`
- Archived location: `cold-storage/logs/api/2026-01-01.log`

### `delete` mode

- Eligible files are permanently removed (`fs.unlink`).
- No in-app recovery path exists after successful deletion.

## Safe dry-run workflow

There is currently no built-in `--dry-run` flag. Use the following safe simulation sequence.

### 1) Disable scheduler for testing window

Set:

```bash
DATA_PRUNING_ENABLED=false
```

This prevents automatic cron execution while you validate settings.

### 2) Test with `archive` mode and isolated paths

Use a non-production sandbox copy of your data and a temporary archive directory:

```bash
DATA_RETENTION_MODE=archive
DATA_RETENTION_ARCHIVE_DIR=tmp/pruning-dryrun-archive
DATA_RETENTION_LOG_PATHS=tmp/pruning-dryrun/logs
DATA_RETENTION_ANALYTICS_PATHS=tmp/pruning-dryrun/analytics
```

### 3) Run pruning manually

From repo root:

```bash
npm run data-pruning
```

Or from `backend/` directly:

```bash
npm run build
npm run data-pruning:run
```

### 4) Validate result summary and moved files

Expect logs containing summary fields:

- `scannedFiles`
- `eligibleFiles`
- `archivedFiles`
- `deletedFiles`
- `skippedFiles`
- `errors`

Confirm moved files are only under your temporary archive root before enabling scheduled pruning.

## Rollback and recovery guidance

### If mode is `archive`

Rollback is file restore from archive location back to source root.

Recommended steps:

1. Keep scheduler disabled (`DATA_PRUNING_ENABLED=false`).
2. Restore archived files from `<archive-dir>/logs` and `<archive-dir>/analytics` to their original target roots.
3. Spot-check restored paths and counts.
4. Re-enable scheduler after verification.

### If mode is `delete`

Recovery depends on external backups only.

Recommended steps:

1. Immediately disable scheduler (`DATA_PRUNING_ENABLED=false`).
2. Restore deleted files from snapshots/backups.
3. Switch to `archive` mode for subsequent validation runs.
4. Re-enable schedule only after restore validation is complete.

## Production rollout checklist

1. Verify explicit path lists (`DATA_RETENTION_LOG_PATHS`, `DATA_RETENTION_ANALYTICS_PATHS`).
2. Verify windows (`DATA_RETENTION_LOG_DAYS`, `DATA_RETENTION_ANALYTICS_DAYS`).
3. Start in `archive` mode.
4. Run one manual pruning cycle and inspect summary.
5. Confirm archive storage capacity and lifecycle policy.
6. Enable scheduler and monitor first scheduled execution logs.

## Configuration reference

The table below lists every retention and pruning variable with the default and allowed values defined in `backend/src/config/config.ts`. Update this table whenever the schema changes.

| Variable                                      | Default          | Allowed values / notes                                  |
| --------------------------------------------- | ---------------- | ------------------------------------------------------- |
| `DATA_RETENTION_MODE`                         | `archive`        | `archive`, `delete`                                     |
| `DATA_RETENTION_ARCHIVE_DIR`                  | `archive`        | non-empty string                                        |
| `DATA_RETENTION_LOG_DAYS`                     | `30`             | positive integer (days)                                 |
| `DATA_RETENTION_LOG_PATHS`                    | `logs`           | comma-separated path list                               |
| `DATA_RETENTION_ANALYTICS_DAYS`               | `90`             | positive integer (days)                                 |
| `DATA_RETENTION_ANALYTICS_PATHS`              | `data/analytics` | comma-separated path list                               |
| `DATA_RETENTION_MISSING_PATH_POLICY`          | `warn`           | `warn`, `fail`, `ignore`                                |
| `DATA_RETENTION_MISSING_PATH_ALERT_THRESHOLD` | `3`              | positive integer                                        |
| `DATA_PRUNING_ENABLED`                        | `true`           | boolean                                                 |
| `DATA_PRUNING_CRON`                           | `0 2 * * *`      | cron expression                                         |
| `DATA_PRUNING_QUEUE`                          | `data-pruning`   | non-empty string                                        |
