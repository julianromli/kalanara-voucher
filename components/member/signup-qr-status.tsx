import { QrCode } from "lucide-react";
import { MemberShell } from "@/components/member/member-shell";
import { Button } from "@/components/ui/button";

/** The signup QR was revoked or never existed. */
export function SignupQrInvalid() {
  return (
    <MemberShell title="Daftar member" subtitle="QR ini udah nggak dipakai">
      <section className="rounded-xl bg-background px-6 py-12 text-center shadow-sm">
        <QrCode className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
        <h2 className="mt-4 text-lg font-semibold">QR ini udah nggak dipakai</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Minta QR baru ke kasir Kalanara, atau scan poster di meja depan.
        </p>
      </section>
    </MemberShell>
  );
}

/** The QR could not be checked (database or network failure). */
export function SignupQrError({ qrToken }: { qrToken: string }) {
  return (
    <MemberShell title="Daftar member" subtitle="Pendaftaran belum bisa dibuka">
      <section className="rounded-xl bg-background px-6 py-12 text-center shadow-sm">
        <p className="text-lg font-semibold">Belum bisa memuat QR</p>
        <p className="mt-2 text-sm text-muted-foreground">Koneksi putus. Coba lagi.</p>
        <Button variant="outline" className="mt-4 h-11 px-6 text-base" asChild>
          <a href={`/daftar/${encodeURIComponent(qrToken)}`}>Coba lagi</a>
        </Button>
      </section>
    </MemberShell>
  );
}
