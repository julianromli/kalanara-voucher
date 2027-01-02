import { AdminPageBody, AdminSurface } from "@/components/admin/admin-page";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminPromotionsLoading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-admin-skeleton="promotions">
      <span className="sr-only">Memuat promosi</span>
      <div className="flex w-full items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4 sm:py-3 md:px-6">
        <Skeleton className="size-8 shrink-0 rounded-lg" />
        <Skeleton className="h-6 w-40 sm:h-7 sm:w-56" />
      </div>
      <AdminPageBody>
        <div className="space-y-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
        <AdminSurface className="space-y-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </AdminSurface>
      </AdminPageBody>
    </div>
  );
}
