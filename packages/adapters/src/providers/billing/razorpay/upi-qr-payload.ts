const MAX_QR_IMAGE_BYTES = 5 * 1024 * 1024;
const QR_IMAGE_TIMEOUT_MS = 5_000;

/**
 * Razorpay's `image_url` is a branded poster with the QR inside. Reads the `upi://` text out of it
 * so the page can draw the QR alone.
 */
export async function readUpiQrPayload(
  imageUrl: string,
  fetchImpl: typeof fetch,
): Promise<string | undefined> {
  const response = await fetchImpl(imageUrl, { signal: AbortSignal.timeout(QR_IMAGE_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`QR image request failed with ${response.status}`);
  const image = Buffer.from(await response.arrayBuffer());
  if (image.byteLength > MAX_QR_IMAGE_BYTES) throw new Error("QR image is too large");
  const [{ default: sharp }, { default: jsqr }] = await Promise.all([
    import("sharp"),
    import("jsqr"),
  ]);
  const jsQR = jsqr.default;
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const found = jsQR(new Uint8ClampedArray(data), info.width, info.height, {
    inversionAttempts: "dontInvert",
  });
  const text = found?.data.trim();
  return text && /^upi:\/\//i.test(text) ? text : undefined;
}
