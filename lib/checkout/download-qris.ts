import QRCode from "qrcode";

export function qrisDownloadFilename(orderId: string): string {
  return `qris-${orderId}.png`;
}

export async function getQrisPngDataUrl(instructions: {
  qrString?: string;
  qrImageUrl?: string;
}): Promise<string | null> {
  if (instructions.qrString) {
    return QRCode.toDataURL(instructions.qrString, {
      type: "image/png",
      width: 512,
      margin: 2,
      errorCorrectionLevel: "M",
    });
  }

  const imageUrl = instructions.qrImageUrl;
  if (!imageUrl) {
    return null;
  }

  if (imageUrl.startsWith("data:image/png")) {
    return imageUrl;
  }

  if (imageUrl.startsWith("data:image/")) {
    return rasterizeDataImageToPng(imageUrl);
  }

  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error("Failed to fetch QR image");
  }

  const blob = await response.blob();
  const dataUrl = await blobToDataUrl(blob);
  if (dataUrl.startsWith("data:image/png")) {
    return dataUrl;
  }

  return rasterizeDataImageToPng(dataUrl);
}

export function triggerPngDownload(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read QR image"));
    reader.readAsDataURL(blob);
  });
}

function rasterizeDataImageToPng(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth || 512;
      canvas.height = image.naturalHeight || 512;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("Canvas is not available"));
        return;
      }
      context.drawImage(image, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => reject(new Error("Gagal memuat gambar QR"));
    image.src = dataUrl;
  });
}
