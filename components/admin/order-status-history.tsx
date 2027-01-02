"use client";

import { useEffect, useState } from "react";
import { getOrderStatusHistory } from "@/lib/actions/orders";
import {
  orderSourceLabel,
  PAYMENT_STATUS_LABELS,
  type OrderStatusEvent,
} from "@/lib/admin/order-lifecycle";
import { formatJakartaOrderDateTime } from "@/lib/format-date";

interface OrderStatusHistoryProps {
  orderId: string;
}

/** Payment status history of one order. Mount with a key per order and status. */
export function OrderStatusHistory({ orderId }: OrderStatusHistoryProps) {
  const [events, setEvents] = useState<OrderStatusEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getOrderStatusHistory(orderId)
      .then((rows) => {
        if (!cancelled) setEvents(rows);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  return (
    <section className="rounded-xl bg-muted/50 p-4">
      <h4 className="mb-3 text-sm font-medium text-muted-foreground">Riwayat status</h4>
      {failed ? (
        <p className="text-sm text-muted-foreground">Riwayat status gagal dimuat.</p>
      ) : events === null ? (
        <p className="text-sm text-muted-foreground">Memuat riwayat status…</p>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Belum ada riwayat status untuk pembelian ini.
        </p>
      ) : (
        <ol className="space-y-3">
          {events.map((event) => (
            <li key={event.id} className="border-l-2 border-border pl-3 text-sm">
              <p className="font-medium">
                {event.fromStatus
                  ? `${PAYMENT_STATUS_LABELS[event.fromStatus]} → ${PAYMENT_STATUS_LABELS[event.toStatus]}`
                  : `Dibuat · ${PAYMENT_STATUS_LABELS[event.toStatus]}`}
              </p>
              {event.reason ? <p className="break-words">{event.reason}</p> : null}
              <p className="text-xs text-muted-foreground">
                {[
                  event.actorName,
                  orderSourceLabel(event.source),
                  formatJakartaOrderDateTime(event.createdAt),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
