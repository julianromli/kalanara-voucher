import { CopyCardLinkButton } from "@/components/member/copy-card-link-button";
import { MemberQr } from "@/components/member/member-qr";
import { TierPill } from "@/components/member/tier-pill";

interface MemberHeroProps {
  name: string;
  memberCode: string;
  tier: number;
  tierName?: string;
  cardUrl: string;
  welcome?: boolean;
}

export function MemberHero({ name, memberCode, tier, tierName, cardUrl, welcome = false }: MemberHeroProps) {
  return (
    <section className="rounded-xl bg-background p-4 text-center shadow-sm">
      {welcome ? (
        <div className="mb-3 rounded-lg bg-success/10 px-3 py-3 text-left text-sm">
          <p className="font-medium">Kamu udah jadi member</p>
          <p className="mt-1 text-muted-foreground">
            Simpan link kartu ini. Ini satu-satunya cara buka kartu kamu. Nggak perlu login.
          </p>
          {cardUrl ? (
            <CopyCardLinkButton cardUrl={cardUrl} />
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">Link kartu belum tersedia.</p>
          )}
        </div>
      ) : null}
      {cardUrl ? (
        <MemberQr value={cardUrl} />
      ) : (
        <p className="py-8 text-sm text-muted-foreground">QR kartu belum tersedia. Coba buka link ini lagi.</p>
      )}
      <p className="mt-3 flex flex-wrap items-center justify-center gap-2 font-medium">
        {name}
        <TierPill tier={tier} label={tierName} />
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        ID member {memberCode} · tunjukin QR ini ke kasir
      </p>
    </section>
  );
}
