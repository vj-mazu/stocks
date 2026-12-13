/**
 * Permanent photo storage (any S3-compatible service: Cloudflare R2, AWS S3,
 * Supabase Storage ...). Hosts like Render wipe the local disk on every deploy.
 *
 * Switched ON only when STORAGE_BUCKET is set. Otherwise photos stay on disk.
 *
 *   STORAGE_BUCKET              bucket name
 *   STORAGE_ENDPOINT            e.g. https://<account>.r2.cloudflarestorage.com (not needed for AWS)
 *   STORAGE_REGION              default "auto" (AWS: e.g. ap-south-1)
 *   STORAGE_ACCESS_KEY_ID
 *   STORAGE_SECRET_ACCESS_KEY
 *
 * The database keeps the same "/uploads/..." paths either way.
 */
const fs = require('fs').promises;

let client = null;

const isEnabled = () => Boolean(process.env.STORAGE_BUCKET);

function getClient() {
  if (!client) {
    const { S3Client } = require('@aws-sdk/client-s3');
    client = new S3Client({
      region: process.env.STORAGE_REGION || 'auto',
      ...(process.env.STORAGE_ENDPOINT ? { endpoint: process.env.STORAGE_ENDPOINT, forcePathStyle: true } : {}),
      credentials: {
        accessKeyId: process.env.STORAGE_ACCESS_KEY_ID,
        secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED'
    });
  }
  return client;
}

const target = (key) => ({ Bucket: process.env.STORAGE_BUCKET, Key: key });

async function putFile(key, filePath, contentType) {
  const { PutObjectCommand } = require('@aws-sdk/client-s3');
  const body = await fs.readFile(filePath);
  await getClient().send(new PutObjectCommand({ ...target(key), Body: body, ContentType: contentType }));
}

async function removeFile(key) {
  const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
  await getClient().send(new DeleteObjectCommand(target(key)));
}

/** Express handler for /uploads/* when the file is not on the local disk. */
async function serveFromStorage(req, res, next) {
  if (!isEnabled() || !['GET', 'HEAD'].includes(req.method)) return next();
  const match = /^\/(sample-entries\/[A-Za-z0-9._-]+)$/.exec(req.path);
  if (!match || match[1].includes('..')) return next();
  try {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    const object = await getClient().send(new GetObjectCommand(target(match[1])));
    res.set('Content-Type', object.ContentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=604800');
    object.Body.on('error', () => res.destroy());
    object.Body.pipe(res);
  } catch (error) {
    if (error.name !== 'NoSuchKey') console.error('Photo storage read failed:', error.message);
    next();
  }
}

module.exports = { isEnabled, putFile, removeFile, serveFromStorage };
