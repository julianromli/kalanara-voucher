import { MemberShell } from "@/components/member/member-shell";
import { Skeleton } from "@/components/ui/skeleton";

// Member routes keep their own phone-width shell while loading, instead of
// falling back to the root (landing page) skeleton.
export default function MemberLoading() {
  return (
    <MemberShell title="Sebentar ya" subtitle="Memuat halaman member">
      <section className="rounded-xl bg-background p-4 shadow-sm" aria-busy="true">
        <Skeleton className="mx-auto aspect-square w-full max-w-[220px] rounded-xl" />
        <Skeleton className="mx-auto mt-4 h-5 w-40" />
        <Skeleton className="mx-auto mt-2 h-4 w-56" />
      </section>
      <section className="space-y-3 rounded-xl bg-background p-4 shadow-sm">
        <Skeleton className="h-5 w-32" />
        <div className="grid grid-cols-5 gap-3">
          {Array.from({ length: 10 }).map((_, index) => (
            <Skeleton key={index} className="aspect-square rounded-full" />
          ))}
        </div>
      </section>
    </MemberShell>
  );
}
