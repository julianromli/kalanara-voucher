import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Clock, ChevronLeft, Gift, Star, Calendar } from "lucide-react";
import { formatCurrency, APP_CONFIG } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { getServiceById } from "@/lib/actions/services";
import type { Service } from "@/lib/types";
import type { ServiceWithCategory } from "@/lib/actions/services";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";
import { splitServiceDescription } from "@/lib/utils/serviceDisplay";

interface PageProps {
  params: Promise<{ id: string }>;
}

function toServiceModel(service: ServiceWithCategory | null): Service | null {
  if (!service || !service.is_active) {
    return null;
  }

  return {
    id: service.id,
    name: service.name,
    description: service.description ?? "",
    duration: service.duration,
    price: service.price,
    category: service.category_relation
      ? {
          id: service.category_relation.id,
          slug: service.category_relation.slug,
          name: service.category_relation.name,
          isActive: service.category_relation.is_active,
        }
      : {
          id: service.category_id ?? "",
          slug: "",
          name: "Layanan",
          isActive: true,
        },
    image: resolveServiceImageUrl(service.image_url),
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const service = toServiceModel(await getServiceById(id));

  if (!service) {
    return {
      title: "Paket Tidak Ditemukan | Kalanara Spa",
    };
  }

  const { body } = splitServiceDescription(service.description, service.price);

  return {
    title: `${service.name} | Voucher Kalanara Spa`,
    description: body,
    openGraph: {
      title: `${service.name} | Voucher Kalanara Spa`,
      description: body,
      images: service.image ? [service.image] : undefined,
    },
  };
}

export default async function VoucherDetailPage({ params }: PageProps) {
  const { id } = await params;
  const service = toServiceModel(await getServiceById(id));

  if (!service) {
    notFound();
  }

  // Admins type "Harga Normal : Rp ..." into the description; show it as a
  // struck price (only when it is a real discount), never as raw text.
  const { listPrice, body: description } = splitServiceDescription(
    service.description,
    service.price
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 pt-8 animate-slide-in-left">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors group"
        >
          <ChevronLeft
            size={20}
            className="group-hover:-translate-x-1 transition-transform"
          />
          <span>Kembali</span>
        </Link>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
          <div className="animate-scale-in relative rounded-2xl overflow-hidden shadow-spa-lg h-[400px] lg:h-[500px]">
            <Image
              src={
                service.image ||
                "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800&q=80"
              }
              alt={service.name}
              fill
              sizes="(max-width: 768px) 100vw, 50vw"
              priority
              className="object-cover"
            />
            <div className="absolute top-4 right-4 bg-card/90 backdrop-blur px-4 py-2 rounded-full flex items-center gap-2 shadow-sm">
              <Clock size={16} className="text-muted-foreground" />
              <span className="font-medium text-foreground">
                {service.duration} menit
              </span>
            </div>
          </div>

          <div className="flex flex-col">
            <span className="animate-fade-slide-up text-muted-foreground uppercase tracking-wider text-sm mb-2">
              {service.category.name}
            </span>
            <h1 className="animate-fade-slide-up animate-stagger-1 font-sans font-semibold text-3xl sm:text-4xl lg:text-5xl text-foreground mb-6 text-balance break-words">
              {service.name}
            </h1>
            {description ? (
              <p className="animate-fade-slide-up animate-stagger-2 text-muted-foreground text-lg leading-relaxed mb-8 text-pretty">
                {description}
              </p>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 mb-8">
              <div className="animate-scale-in animate-stagger-3 bg-card p-4 rounded-xl border border-border card-hover-lift">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
                    <Clock size={20} className="text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Durasi</p>
                    <p className="font-semibold text-foreground">
                      {service.duration} menit
                    </p>
                  </div>
                </div>
              </div>
              <div className="animate-scale-in animate-stagger-4 bg-card p-4 rounded-xl border border-border card-hover-lift">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
                    <Calendar size={20} className="text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Masa Berlaku</p>
                    <p className="font-semibold text-foreground">
                      {APP_CONFIG.voucherValidityMonths} bulan
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="animate-fade-slide-up animate-stagger-5 mt-auto bg-card p-5 sm:p-6 rounded-2xl border border-border shadow-spa">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground mb-1">
                    Harga Voucher
                  </p>
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-sans font-semibold text-3xl tabular-nums text-foreground">
                      {formatCurrency(service.price)}
                    </span>
                    {listPrice ? (
                      <s className="text-base tabular-nums text-muted-foreground">
                        <span className="sr-only">Harga normal </span>
                        {formatCurrency(listPrice)}
                      </s>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-accent">
                  {[...Array(5)].map((_, index) => (
                    <Star key={index} size={16} className="fill-current" />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <AddToCartButton service={service} layout="featured" />

                <Button
                  asChild
                  variant="outline"
                  className="h-auto min-h-11 w-full gap-2 whitespace-normal px-4 py-3 text-base font-medium leading-none has-[>svg]:px-4"
                >
                  <Link href={`/checkout/${service.id}`}>
                    <Gift size={20} className="shrink-0" />
                    Beli 1 Voucher Sekarang
                  </Link>
                </Button>
              </div>

              <p className="text-center text-muted-foreground text-sm mt-4">
                Langsung dikirim via Email dan WhatsApp
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
