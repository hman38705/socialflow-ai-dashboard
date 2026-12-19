import { Registry, Histogram, Counter, Gauge, collectDefaultMetrics } from 'prom-client';
import { createLogger } from './logger';

const logger = createLogger('metrics');

export const register = new Registry();

collectDefaultMetrics({ register });

export const sseConnections = new Gauge({
  name: 'sse_connections',
  help: 'Currently open SSE (/realtime/stream) connections',
  registers: [register],
});

export const sseTicketsActive = new Gauge({
  name: 'sse_tickets_active',
  help: 'Current number of live SSE tickets',
  registers: [register],
});

/**
 * Event loop lag gauge — sampled every 500 ms.
 * Measures the delta between when a setTimeout(fn, 0) was scheduled and when it fired.
 * High values (>100 ms) indicate the event loop is blocked.
 */
export const eventLoopLag = new Gauge({
  name: 'nodejs_event_loop_lag_ms',
  help: 'Current event loop lag in milliseconds',
  registers: [register],
});

(function sampleEventLoopLag() {
  const interval = setInterval(() => {
    const start = Date.now();
    setImmediate(() => eventLoopLag.set(Date.now() - start));
  }, 500);
  // Allow the process to exit cleanly even if this timer is still running
  interval.unref();
})();

/**
 * SLI buckets (ms) covering health (<200ms p95), general (<500ms p95), AI (<2s p95).
 */
const buckets = [10, 25, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000];

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_ms',
  help: 'HTTP request duration in milliseconds (2xx/3xx only)',
  labelNames: ['method', 'route', 'status_code', 'category'] as const,
  buckets,
  registers: [register],
});

export const errorRequestDuration = new Histogram({
  name: 'http_error_request_duration_ms',
  help: 'HTTP request duration in milliseconds for 5xx error responses',
  labelNames: ['method', 'route', 'status_code', 'category'] as const,
  buckets,
  registers: [register],
});

export const sliBreachTotal = new Counter({
  name: 'sli_breach_total',
  help: 'Total number of SLI budget breaches',
  labelNames: ['category', 'percentile'] as const,
  registers: [register],
});

/**
 * Tracks degraded optional capabilities.
 * Label `capability` matches the integration/component name.
 * Value 1 = degraded (disabled/missing), 0 = fully operational.
 */
export const degradedCapabilities = new Gauge({
  name: 'app_degraded_capabilities',
  help: 'Optional capabilities running in degraded mode (1 = degraded, 0 = ok)',
  labelNames: ['capability'] as const,
  registers: [register],
});

/**
 * SLI budgets per endpoint category (milliseconds).
 * p95 / p99 targets per issue requirements.
 */
export const SLI_BUDGETS: Record<string, { p95: number; p99: number }> = {
  health: { p95: 200, p99: 500 },
  auth:   { p95: 500, p99: 1000 },
  ai:     { p95: 2000, p99: 3000 },
  general: { p95: 500, p99: 1000 },
};

/**
 * BullMQ queue depth gauge — waiting job count per queue.
 * Scraped by Prometheus via /metrics and mapped to the custom metric
 * `bullmq_queue_waiting` by the Prometheus Adapter for HPA scaling.
 */
export const bullmqQueueWaiting = new Gauge({
  name: 'bullmq_queue_waiting',
  help: 'Number of waiting jobs in each BullMQ queue',
  labelNames: ['queue'] as const,
  registers: [register],
});

/**
 * Data pruning job counters — incremented after each pruning run.
 * Used for alerting and compliance tracking.
 */
export const filesPrunedTotal = new Counter({
  name: 'files_pruned_total',
  help: 'Total number of files deleted by the data pruning job',
  registers: [register],
});

export const filesArchivedTotal = new Counter({
  name: 'files_archived_total',
  help: 'Total number of files archived by the data pruning job',
  registers: [register],
});

export const dataPruningErrorsTotal = new Counter({
  name: 'data_pruning_errors_total',
  help: 'Total number of data pruning job runs that failed with an error',
  registers: [register],
});

export const moderationBypassTotal = new Counter({
  name: 'moderation_bypass_total',
  help: 'Total number of content moderation bypasses',
  labelNames: ['mode', 'reason'] as const,
  registers: [register],
});

/**
 * JWT blacklist service counters — incremented by AuthBlacklistService.
 * `authBlacklistRedisErrorsTotal` tracks Redis failures (which trigger the
 * in-process fallback cache); `authBlacklistFallbackHitsTotal` tracks checks
 * served from that fallback cache while Redis is unavailable.
 */
export const authBlacklistRedisErrorsTotal = new Counter({
  name: 'auth_blacklist_redis_errors_total',
  help: 'Total Redis errors encountered by the JWT blacklist service',
  registers: [register],
});

export const authBlacklistFallbackHitsTotal = new Counter({
  name: 'auth_blacklist_fallback_hits_total',
  help: 'Total blacklist checks served from the in-process fallback cache',
  registers: [register],
});

/**
 * Total webhook dispatch attempts (success or failure).
 * Serves as the denominator for the webhook delivery failure-rate SLI:
 * `webhookDispatchFailed / webhookDispatchTotal`.
 */
export const webhookDispatchTotal = new Counter({
  name: 'webhook_dispatch_total',
  help: 'Total number of webhook delivery attempts (success or failure)',
  labelNames: ['subscription_id'] as const,
  registers: [register],
});

export const webhookDispatchFailed = new Counter({
  name: 'webhook_dispatch_failed_total',
  help: 'Total number of webhook delivery attempts that failed with an unexpected dispatcher error',
  labelNames: ['subscription_id'] as const,
  registers: [register],
});

/**
 * Video transcode job counters/histogram — incremented/observed by the video
 * transcode job processor on each attempt, success, and failure.
 * Follows the same per-job-type pattern as filesPrunedTotal/webhookDispatchFailed.
 */
export const videoTranscodeAttemptedTotal = new Counter({
  name: 'video_transcode_attempted_total',
  help: 'Total number of video transcode job attempts started',
  registers: [register],
});

export const videoTranscodeSucceededTotal = new Counter({
  name: 'video_transcode_succeeded_total',
  help: 'Total number of video transcode jobs that completed successfully',
  registers: [register],
});

export const videoTranscodeFailedTotal = new Counter({
  name: 'video_transcode_failed_total',
  help: 'Total number of video transcode jobs that failed with an error',
  registers: [register],
});

export const videoTranscodeDuration = new Histogram({
  name: 'video_transcode_duration_ms',
  help: 'Video transcode job duration in milliseconds',
  buckets,
  registers: [register],
});

/**
 * TTS job counters — incremented by the TTS job processor on each outcome.
 * `ttsJobTotal` is the denominator for the TTS failure-rate SLI:
 * `ttsJobFailedTotal / ttsJobTotal`.
 */
export const ttsJobTotal = new Counter({
  name: 'tts_job_total',
  help: 'Total number of TTS job processing attempts (success or failure)',
  labelNames: ['status'] as const,
  registers: [register],
});

export const ttsJobFailedTotal = new Counter({
  name: 'tts_job_failed_total',
  help: 'Total number of TTS job processing attempts that failed with an error',
  registers: [register],
});
  registers: [register],
});

/**
 * TTS job processing duration histogram (ms).
 * Observed once per TTS job run, labelled by outcome status.
 */
export const ttsJobDuration = new Histogram({
  name: 'tts_job_duration_ms',
  help: 'TTS job processing duration in milliseconds',
  labelNames: ['status'] as const,
  buckets,
  registers: [register],
});

/**
 * Payout job counters/histogram — incremented/observed by the payout job
 * processor on each attempt, success, and failure.
 * Follows the same per-job-type pattern as filesPrunedTotal/webhookDispatchFailed.
 */
export const payoutJobAttemptedTotal = new Counter({
  name: 'payout_job_attempted_total',
  help: 'Total number of payout job attempts started',
  registers: [register],
});

export const payoutJobSucceededTotal = new Counter({
  name: 'payout_job_succeeded_total',
  help: 'Total number of payout jobs that completed successfully',
  registers: [register],
});

export const payoutJobFailedTotal = new Counter({
  name: 'payout_job_failed_total',
  help: 'Total number of payout jobs that failed with an error',
  registers: [register],
});

export const payoutJobDuration = new Histogram({
  name: 'payout_job_duration_ms',
  help: 'Payout job duration in milliseconds',
  buckets,
  registers: [register],
});

export const payoutJobDurationSeconds = new Histogram({
  name: 'payout_job_duration_seconds',
  help: 'Payout job duration in seconds',
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
  registers: [register],
});

/**
 * Blockchain-sync job counters/histogram — incremented/observed by the
 * blockchain-sync (sync-queue) job processor on each attempt, success, and
 * failure. Follows the same per-job-type pattern as
 * filesPrunedTotal/webhookDispatchFailed.
 */
export const blockchainSyncAttemptedTotal = new Counter({
  name: 'blockchain_sync_attempted_total',
  help: 'Total number of blockchain-sync job attempts started',
  registers: [register],
});

export const blockchainSyncSucceededTotal = new Counter({
  name: 'blockchain_sync_succeeded_total',
  help: 'Total number of blockchain-sync jobs that completed successfully',
  registers: [register],
});

export const blockchainSyncFailedTotal = new Counter({
  name: 'blockchain_sync_failed_total',
  help: 'Total number of blockchain-sync jobs that failed with an error',
  registers: [register],
});
export const blockchainSyncDuration = new Histogram({
  name: 'blockchain_sync_duration_ms',
  help: 'Blockchain-sync job duration in milliseconds',
  buckets,
  registers: [register],
});

/**

  buckets,
  registers: [register],
});

/** Map a request path to an SLI category. */
export function resolveCategory(path: string): string {
  if (/^\/(health|status)/.test(path) || /\/health/.test(path)) return 'health';
  if (/\/auth/.test(path)) return 'auth';
  if (/\/(ai|tts|translation)/.test(path)) return 'ai';
  logger.warn(`resolveCategory: unmapped route prefix — falling back to "general"`, { path });
  return 'general';
}
