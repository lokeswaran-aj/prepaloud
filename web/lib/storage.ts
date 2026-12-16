import { Storage } from "@google-cloud/storage";
import { getStorageEnv } from "@/lib/env";

const globalForStorage = globalThis as unknown as {
  __prepaloudStorage?: Storage;
  __prepaloudEnsuredBucket?: string;
};

function getStorageClient(): Storage {
  if (globalForStorage.__prepaloudStorage) {
    return globalForStorage.__prepaloudStorage;
  }

  const { STORAGE_EMULATOR_HOST } = getStorageEnv();
  const client = STORAGE_EMULATOR_HOST
    ? new Storage({
        apiEndpoint: STORAGE_EMULATOR_HOST,
        projectId: process.env.GOOGLE_CLOUD_PROJECT || "prepaloud-local",
      })
    : new Storage();

  globalForStorage.__prepaloudStorage = client;
  return client;
}

async function getBucket() {
  const { GCS_BUCKET_NAME, STORAGE_EMULATOR_HOST } = getStorageEnv();
  const storage = getStorageClient();
  const bucket = storage.bucket(GCS_BUCKET_NAME);

  // Auto-create the local emulator bucket once when running against fake-gcs-server
  if (
    STORAGE_EMULATOR_HOST &&
    globalForStorage.__prepaloudEnsuredBucket !== GCS_BUCKET_NAME
  ) {
    const [exists] = await bucket.exists();
    if (!exists) {
      try {
        await storage.createBucket(GCS_BUCKET_NAME);
      } catch (err) {
        const status = (err as { code?: number }).code;
        if (status !== 409) {
          throw err;
        }
      }
    }
    globalForStorage.__prepaloudEnsuredBucket = GCS_BUCKET_NAME;
  }

  return bucket;
}

export async function uploadStorageObject(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
  cacheControl?: string;
}): Promise<void> {
  const bucket = await getBucket();
  await bucket.file(params.key).save(params.buffer, {
    resumable: false,
    contentType: params.contentType,
    metadata: {
      cacheControl: params.cacheControl ?? "private, max-age=3600",
    },
  });
}

export async function downloadStorageObject(key: string): Promise<Buffer> {
  const bucket = await getBucket();
  const [buffer] = await bucket.file(key).download();
  return buffer;
}

export async function getStorageObjectMetadata(key: string): Promise<{
  size: number;
  contentType: string | null;
} | null> {
  const bucket = await getBucket();
  const file = bucket.file(key);
  try {
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size ?? 0);
    return {
      size: Number.isFinite(size) ? size : 0,
      contentType:
        typeof metadata.contentType === "string" ? metadata.contentType : null,
    };
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code === 404) {
      return null;
    }
    throw err;
  }
}

export async function downloadStorageObjectRange(
  key: string,
  start: number,
  end: number,
): Promise<Buffer> {
  const bucket = await getBucket();
  const [buffer] = await bucket.file(key).download({ start, end });
  return buffer;
}

export async function deleteStorageObject(key: string): Promise<void> {
  const bucket = await getBucket();
  await bucket.file(key).delete({ ignoreNotFound: true });
}

export const uploadResumeObject = uploadStorageObject;
export const downloadResumeObject = downloadStorageObject;
export const deleteResumeObject = deleteStorageObject;
