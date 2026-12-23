import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { AppError } from "@/server/errors";
import { jsonData, requireUser } from "@/server/http";
import { checkRateLimit } from "@/lib/rate-limit";
import type { RouteContext } from "@/server/route-types";

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

const ALLOWED = new Set(Object.keys(MIME_EXT));

/**
 * Multipart upload endpoint. Uses Cloudinary when credentials are configured;
 * otherwise writes to public/uploads for local development.
 */
export async function handleUpload(ctx: RouteContext) {
  const user = await requireUser();
  if (!checkRateLimit(`upload:${user.id}`, 40, 60_000)) throw new AppError(429, "Too many uploads. Wait a minute and try again.");
  if (ctx.method !== "POST") throw new AppError(405, "Method not allowed");

  let form: FormData;
  try {
    form = await ctx.req.formData();
  } catch {
    throw new AppError(400, "Upload must be sent as multipart form data");
  }
  const entry = form.get("file");
  if (!entry || typeof entry === "string") throw new AppError(400, "Select a file to upload");
  const file = entry as File;
  if (file.size <= 0) throw new AppError(400, "The selected file is empty");
  if (file.size > 5 * 1024 * 1024) throw new AppError(413, "File is too large. Maximum size is 5 MB.");
  if (!ALLOWED.has(file.type)) throw new AppError(415, "Only JPG, PNG, WebP, GIF images and PDF documents are allowed");
  const kind = String(form.get("kind") ?? "general").replace(/[^a-z0-9_-]/gi, "").slice(0, 30) || "general";
  const buffer = Buffer.from(await file.arrayBuffer());

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (cloudName && apiKey && apiSecret) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: `himalaya-cold-erp/${kind}`, resource_type: "auto", use_filename: false, unique_filename: true },
        (err, uploaded) => {
          if (err || !uploaded) reject(new AppError(502, "Cloudinary upload failed. Try again."));
          else resolve({ secure_url: uploaded.secure_url, public_id: uploaded.public_id });
        },
      );
      stream.end(buffer);
    });
    return jsonData({ url: result.secure_url, provider: "cloudinary", publicId: result.public_id }, 201);
  }

  // Local fallback (development / local database mode)
  const ext = MIME_EXT[file.type] ?? "bin";
  const filename = `${kind}-${randomUUID()}.${ext}`;
  try {
    const dir = path.join(process.cwd(), "public", "uploads");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, filename), buffer);
    return jsonData({ url: `/uploads/${filename}`, provider: "local" }, 201);
  } catch {
    throw new AppError(500, "File storage is not configured. Add Cloudinary credentials to enable uploads.");
  }
}
