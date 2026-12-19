# Video Upload Limits and MIME Allowlist

This section documents the constraints enforced by `POST /video/upload`. The
authoritative OpenAPI block lives in
[`backend/src/modules/content/routes.video.ts`](../src/modules/content/routes.video.ts).

## Size limit

Uploads are capped at **500 MB** (`500 * 1024 * 1024` bytes), enforced by the
multer `limits.fileSize` option. Requests exceeding the cap are rejected before
a transcoding job is created.

## Allowed MIME types

Only the following five MIME types are accepted by the multer `fileFilter`:

| MIME type | Typical extension |
| --- | --- |
| `video/mp4` | `.mp4` |
| `video/mpeg` | `.mpeg` |
| `video/quicktime` | `.mov` |
| `video/x-msvideo` | `.avi` |
| `video/webm` | `.webm` |

Any other MIME type is rejected by the file filter with
`Invalid file type. Only video files are allowed.`

## Responses

- **400 Bad Request** — returned when no video file is provided, or when the
  uploaded file's MIME type is not in the allowlist above (unsupported file
  type).
- **202 Accepted** — returned when the upload is accepted and a transcoding job
  has been queued. The body contains `jobId` and `status`.
- **500 Internal Server Error** — returned when the upload fails for any other
  reason.

## Related

- OpenAPI specification: [`routes.video.ts`](../src/modules/content/routes.video.ts)
- [Backend documentation index](README.md)
