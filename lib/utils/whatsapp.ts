/**
 * WhatsApp utility functions for Kalanara Spa Voucher delivery
 * @description Generates WhatsApp Web URLs for sending voucher messages
 */

import { APP_CONFIG, formatCurrency } from "@/lib/constants";
import { formatVoucherExpiryDate } from "@/lib/format-date";
import { normalizeIndonesianPhone } from "@/lib/phone";

export interface WhatsAppVoucherData {
  recipientPhone: string;
  recipientName: string;
  senderName: string;
  senderMessage?: string;
  voucherCode: string;
  serviceName: string;
  serviceDuration: number;
  amount: number;
  expiryDate: string;
  verifyUrl: string;
}

/**
 * Generates the voucher message for WhatsApp
 */
export function generateVoucherMessage(data: WhatsAppVoucherData): string {
  const formattedAmount = formatCurrency(data.amount);
  const formattedExpiry = formatVoucherExpiryDate(data.expiryDate);

  const message = `🎁 *Kado Spesial nih!* 

Halo ${data.recipientName}! 💕

${data.senderName} memberikanmu pengalaman spa yang menenangkan di Kalanara Spa Galaxy, Bekasi. Selamat ya!
${data.senderMessage ? `\n💌 *"${data.senderMessage}"*\nDari ${data.senderName} ✨\n` : ""}

━━━ ✨ Voucher Anda ✨ ━━━

Kode Voucher: \`${data.voucherCode}\`
Perawatan: ${data.serviceName}
Durasi: ${data.serviceDuration} menit
Nilai: ${formattedAmount}
Berlaku sampai: ${formattedExpiry}

━━━ *Siap untuk relaksasi?* ━━━

📞 Reservasi: ${APP_CONFIG.contact.phone}
📍 Tunjukkan kode saat tiba
🔗 Verifikasi: ${data.verifyUrl}

• • •

_Kalanara Spa Galaxy, Bekasi_
💆‍♀️ *Khusus Wanita* • Terapis Profesional
📧 hello@kalanaraspa.com

Terima kasih sudah mempercayakan waktu berkualitas Anda bersama kami! 🌸`;

  return message;
}

/**
 * Generates a WhatsApp Web URL with pre-filled message
 */
export function generateWhatsAppUrl(data: WhatsAppVoucherData): string {
  const formattedPhone = normalizeIndonesianPhone(data.recipientPhone);
  const message = generateVoucherMessage(data);
  const encodedMessage = encodeURIComponent(message);

  return `https://wa.me/${formattedPhone}?text=${encodedMessage}`;
}
