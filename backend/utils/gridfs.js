'use strict';

const mongoose         = require('mongoose');
const { GridFSBucket } = require('mongodb');
const { Readable }     = require('stream');

// ── Bucket cache (one per bucket name) ───────────────────
const _buckets = new Map();

function getBucket(bucketName = 'datasetFiles') {
  if (_buckets.has(bucketName)) return _buckets.get(bucketName);

  if (mongoose.connection.readyState !== 1) {
    throw new Error('MongoDB not connected — cannot create GridFS bucket');
  }

  const bucket = new GridFSBucket(mongoose.connection.db, { bucketName });
  _buckets.set(bucketName, bucket);
  return bucket;
}

// Reset all buckets on reconnect / disconnect
mongoose.connection.on('disconnected', () => { _buckets.clear(); });
mongoose.connection.on('reconnected',  () => { _buckets.clear(); });

// ── Convert to ObjectId ───────────────────────────────────
function toObjectId(id) {
  if (id instanceof mongoose.Types.ObjectId) return id;
  if (!mongoose.Types.ObjectId.isValid(String(id))) {
    throw new Error(`Invalid ObjectId: ${id}`);
  }
  return new mongoose.Types.ObjectId(String(id));
}

function uploadBuffer(
  buffer,
  filename,
  contentType,
  metadata    = {},
  bucketName  = 'datasetFiles'
) {
  return new Promise((resolve, reject) => {
    try {
      const b = getBucket(bucketName);

      const readable     = new Readable();
      readable._read     = () => {};
      readable.push(buffer);
      readable.push(null);

      const uploadStream = b.openUploadStream(filename, {
        contentType,
        metadata: { ...metadata, uploadedAt: new Date().toISOString() },
      });

      readable.pipe(uploadStream);
      uploadStream.on('finish', () => resolve(uploadStream.id));
      uploadStream.on('error',  (err) => reject(err));
      readable.on('error',      (err) => reject(err));
    } catch (err) {
      reject(err);
    }
  });
}


function downloadBuffer(fileId, bucketName = 'datasetFiles') {
  return new Promise((resolve, reject) => {
    try {
      const b      = getBucket(bucketName);
      const oid    = toObjectId(fileId);
      const chunks = [];
      const stream = b.openDownloadStream(oid);

      stream.on('data', (chunk) =>
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      );
      stream.on('end',   () => resolve(Buffer.concat(chunks)));
      stream.on('error', (err) => {
        if (
          err.code === 'ENOENT' ||
          err.message?.includes('FileNotFound')
        ) {
          reject(new Error(`GridFS file not found: ${fileId}`));
        } else {
          reject(err);
        }
      });
    } catch (err) {
      reject(err);
    }
  });
}


async function getFileMeta(fileId, bucketName = 'datasetFiles') {
  try {
    const b     = getBucket(bucketName);
    const oid   = toObjectId(fileId);
    const files = await b.find({ _id: oid }).toArray();
    return files[0] || null;
  } catch (err) {
    console.error('getFileMeta error:', err.message);
    return null;
  }
}


async function deleteFile(fileId, bucketName = 'datasetFiles') {
  try {
    const b   = getBucket(bucketName);
    const oid = toObjectId(fileId);
    await b.delete(oid);
  } catch (err) {
    if (
      !err.message?.includes('FileNotFound') &&
      err.code !== 'ENOENT'
    ) {
      console.error('deleteFile error:', err.message);
    }
  }
}


async function deleteFiles(fileIds = [], bucketName = 'datasetFiles') {
  if (!fileIds.length) return;
  await Promise.allSettled(
    fileIds.map((id) => deleteFile(id, bucketName))
  );
}


function streamToResponse(fileId, res, bucketName = 'datasetFiles') {
  try {
    const b      = getBucket(bucketName);
    const oid    = toObjectId(fileId);
    const stream = b.openDownloadStream(oid);

    stream.on('error', (err) => {
      console.error('streamToResponse error:', err.message);
      if (!res.headersSent) {
        res.status(404).json({ success: false, message: 'فایل یافت نشد' });
      } else {
        res.destroy();
      }
    });

    stream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res
        .status(500)
        .json({ success: false, message: 'خطای سرور در دانلود فایل' });
    }
  }
}

module.exports = {
  getBucket,
  uploadBuffer,
  downloadBuffer,
  getFileMeta,
  deleteFile,
  deleteFiles,
  streamToResponse,
  toObjectId,
};