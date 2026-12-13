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

export async function uploadResumeObject(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
}): Promise<void> {
  const bucket = await getBucket();
  await bucket.file(params.key).save(params.buffer, {
    resumable: false,
    contentType: params.contentType,
    metadata: {
      cacheControl: "private, max-age=3600",
    },
  });
}

export async function downloadResumeObject(key: string): Promise<Buffer> {
  const bucket = await getBucket();
  const [buffer] = await bucket.file(key).download();
  return buffer;
}

export async function deleteResumeObject(key: string): Promise<void> {
  const bucket = await getBucket();
  await bucket.file(key).delete({ ignoreNotFound: true });
}
