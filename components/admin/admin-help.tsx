import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import {
  ADMIN_SURFACE_CLASS,
  AdminPageBody,
  AdminPageIntro,
} from "@/components/admin/admin-page";
import { cn } from "@/lib/utils";

interface HelpItem {
  question: string;
  answer: string;
}

interface HelpSection {
  title: string;
  href: string;
  linkLabel: string;
  items: HelpItem[];
}

// Keep this in step with the admin pages: only describe what exists.
const HELP_SECTIONS: HelpSection[] = [
  {
    title: "Akses dan peran",
    href: "/admin/users",
    linkLabel: "Buka Pengguna",
    items: [
      {
        question: "Apa beda Super Admin, Manager, dan Staff?",
        answer:
          "Super Admin bisa membuka semua menu, termasuk Pengguna, Pengaturan, mengarsipkan dan menghapus penjualan, serta menambah layanan dan gambar layanan. Manager mengelola penjualan, voucher, layanan, kode promo, ulasan, CRM, dan member. Staff melihat dashboard operasional dan penjualan, mengirim ulang voucher, mengelola voucher, dan melayani member. Menu yang tidak sesuai peran tidak tampil di sidebar.",
      },
      {
        question: "Bagaimana menambah admin baru?",
        answer:
          "Super Admin membuka Pengguna lalu mengirim undangan ke email admin baru. Admin baru membuka link di email untuk membuat password, lalu masuk lewat halaman login admin. Jika link sudah kedaluwarsa, kirim ulang undangan.",
      },
    ],
  },
  {
    title: "Voucher",
    href: "/admin/vouchers",
    linkLabel: "Buka Voucher",
    items: [
      {
        question: "Bagaimana menukarkan voucher tamu?",
        answer:
          "Gunakan tombol Scan QR di kanan atas untuk memindai kode di voucher tamu, atau cari kodenya di halaman Voucher lalu pilih Tukarkan dari menu aksi. Voucher yang sudah ditukar, kedaluwarsa, atau dibatalkan tidak bisa ditukarkan lagi.",
      },
      {
        question: "Bagaimana menukarkan voucher paket?",
        answer:
          "Voucher paket berisi beberapa sesi, misalnya 1/3 sesi. Pilih Tukarkan, lalu pilih sesi yang dipakai tamu. Sesi lain tetap bisa dipakai nanti. Buka Detail untuk melihat semua sesi dan riwayat voucher.",
      },
      {
        question: "Bisakah masa berlaku voucher diperpanjang?",
        answer:
          "Bisa. Pada voucher aktif pilih Perpanjang, lalu tambah 7 sampai 90 hari. Masa berlaku bawaan untuk voucher baru diatur Super Admin di Pengaturan.",
      },
      {
        question: "Apa beda Batalkan dan Arsipkan?",
        answer:
          "Batalkan membuat voucher tidak berlaku dan tidak bisa dipakai lagi. Alasannya boleh diisi. Arsipkan menyembunyikan voucher yang sudah selesai dari daftar dan hitungan dasbor. Voucher tidak bisa dihapus permanen. Voucher arsip ada di filter Arsip dan bisa dikeluarkan lagi.",
      },
    ],
  },
  {
    title: "Penjualan dan pembeli",
    href: "/admin/purchases",
    linkLabel: "Buka Penjualan",
    items: [
      {
        question: "Kapan memakai Tandai lunas?",
        answer:
          "Status pembayaran diperbarui otomatis oleh payment gateway. Pakai Tandai lunas pada penjualan berstatus Menunggu atau Kedaluwarsa hanya jika pembayaran sudah benar-benar diterima. Voucher lalu diterbitkan dan dikirim.",
      },
      {
        question: "Apa yang terjadi saat Tandai refund?",
        answer:
          "Penjualan dicatat sebagai Dikembalikan dan voucher yang belum dipakai otomatis dibatalkan. Uang tidak dikirim dari sini, jadi kembalikan dana lewat jalur pembayaran. Riwayat setiap perubahan status ada di Detail penjualan.",
      },
      {
        question: "Bisakah penjualan dihapus?",
        answer:
          "Hanya penjualan yang belum dibayar yang bisa dihapus Super Admin. Penjualan lunas atau dikembalikan hanya bisa diarsipkan, lalu dilihat lagi lewat filter Arsip.",
      },
      {
        question: "Tamu belum menerima vouchernya. Apa yang harus dilakukan?",
        answer:
          "Buka Detail pada penjualan yang sudah lunas. Status pengiriman setiap voucher tampil di sana, dan voucher bisa dikirim ulang lewat email atau WhatsApp.",
      },
      {
        question: "Di mana riwayat pembelian satu orang?",
        answer:
          "Halaman Pembeli mengelompokkan pembelian per nomor WhatsApp. Pilih nama pembeli untuk melihat semua pesanan dan kode vouchernya.",
      },
    ],
  },
  {
    title: "Layanan dan kode promo",
    href: "/admin/services",
    linkLabel: "Buka Layanan",
    items: [
      {
        question: "Bagaimana menyembunyikan layanan dari halaman utama?",
        answer:
          "Pilih Nonaktifkan pada kartu layanan. Layanan nonaktif tidak tampil untuk pembeli dan bisa diaktifkan lagi kapan saja. Layanan baru hanya bisa ditambahkan Super Admin dan wajib memiliki gambar.",
      },
      {
        question: "Bagaimana membuat kode promo?",
        answer:
          "Di Kode Promo pilih Tambah Promo, isi kode, nominal atau persen diskon, periode aktif, dan batas penggunaan bila perlu. Kode bisa dinonaktifkan tanpa dihapus.",
      },
    ],
  },
  {
    title: "Member dan follow up",
    href: "/admin/members",
    linkLabel: "Buka Member",
    items: [
      {
        question: "Bagaimana mencatat kunjungan member?",
        answer:
          "Cari member di halaman Member, lalu tambahkan stamp untuk treatment yang baru dilayani. Hadiah yang sudah tercapai bisa diklaim dari kartu member.",
      },
      {
        question: "Apa isi halaman Follow up?",
        answer:
          "Daftar member yang perlu dihubungi hari ini, misalnya yang berulang tahun. Kirim pesan lewat WhatsApp lalu tandai sudah di-follow up. Template pesan dan hadiah diatur di Pengaturan member.",
      },
    ],
  },
  {
    title: "Ulasan dan halaman utama",
    href: "/admin/crm",
    linkLabel: "Buka CRM",
    items: [
      {
        question: "Bagaimana mengubah teks atau gambar halaman utama?",
        answer:
          "Buka CRM, pilih bagian yang ingin diubah (pengumuman, hero, paket voucher, testimoni, dan lainnya), lalu simpan. Setiap bagian disimpan terpisah dan bisa dikembalikan ke teks awal.",
      },
      {
        question: "Bisakah ulasan tamu dihapus?",
        answer:
          "Bisa. Di halaman Ulasan, cari atau saring berdasarkan rating, lalu pilih Hapus pada ulasan yang tidak pantas.",
      },
    ],
  },
];

export function AdminHelp() {
  return (
    <>
      <DashboardHeader title="Bantuan" showActions={false} />
      <AdminPageBody>
        <div className="mx-auto w-full max-w-3xl space-y-6">
          <AdminPageIntro description="Panduan singkat untuk pekerjaan sehari-hari di dashboard admin. Jika masih ada kendala, hubungi Super Admin." />

          {HELP_SECTIONS.map((section, index) => (
            <section
              key={section.title}
              aria-labelledby={`help-section-${index}`}
              className={cn(ADMIN_SURFACE_CLASS, "p-4 md:p-5")}
            >
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2
                  id={`help-section-${index}`}
                  className="text-base font-semibold text-foreground"
                >
                  {section.title}
                </h2>
                <Link
                  href={section.href}
                  className="shrink-0 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {section.linkLabel}
                </Link>
              </div>
              <div className="divide-y divide-border">
                {section.items.map((item) => (
                  <details key={item.question} className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
                      {item.question}
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-[var(--ease-out)] group-open:rotate-180 motion-reduce:transition-none"
                      />
                    </summary>
                    <p className="pb-4 text-sm text-pretty text-muted-foreground">
                      {item.answer}
                    </p>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </AdminPageBody>
    </>
  );
}
