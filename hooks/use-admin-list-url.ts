"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

interface UseAdminListUrlOptions {
  filterParam: "status" | "rating" | "tier";
}

const QUERY_DEBOUNCE_MS = 300;
const MAX_QUERY_LENGTH = 100;

function normalizeQuery(value: string) {
  return value.trim().slice(0, MAX_QUERY_LENGTH);
}

/**
 * URL-owned list state (query, filter, page) for admin tables.
 *
 * The URL is the source of truth: the filter and page are read from it, and
 * only the search input keeps a local draft so typing stays responsive while
 * the debounced commit is pending. Navigations run in a transition, so
 * `isPending` stays true until the server has rendered the new page.
 */
export function useAdminListUrl({ filterParam }: UseAdminListUrlOptions) {
  const { replace } = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const debounceTimerRef = useRef<number | null>(null);
  const serializedSearchParams = searchParams.toString();
  const committedQuery = searchParams.get("query") ?? "";
  const filter = searchParams.get(filterParam) ?? "ALL";
  const [query, setQuery] = useState(committedQuery);
  const [syncedQuery, setSyncedQuery] = useState(committedQuery);

  // When the URL query changes (back/forward, links, our own commits), the
  // draft follows it. Adjusting state during render avoids an extra effect pass.
  if (committedQuery !== syncedQuery) {
    setSyncedQuery(committedQuery);
    setQuery(committedQuery);
  }

  const cancelDebounce = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const replaceParams = useCallback(
    (update: (params: URLSearchParams) => void) => {
      const nextParams = new URLSearchParams(serializedSearchParams);
      update(nextParams);
      const serialized = nextParams.toString();
      startTransition(() => {
        replace(serialized ? `${pathname}?${serialized}` : pathname, {
          scroll: false,
        });
      });
    },
    [pathname, replace, serializedSearchParams],
  );

  useEffect(() => {
    if (query === committedQuery) {
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      replaceParams((params) => {
        const nextQuery = normalizeQuery(query);
        if (nextQuery) {
          params.set("query", nextQuery);
        } else {
          params.delete("query");
        }
        params.delete("page");
      });
    }, QUERY_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [committedQuery, query, replaceParams]);

  const withDraftQuery = (params: URLSearchParams) => {
    const currentQuery = normalizeQuery(query);
    if (currentQuery) {
      params.set("query", currentQuery);
    } else {
      params.delete("query");
    }
  };

  const setFilter = (nextFilter: string) => {
    cancelDebounce();
    replaceParams((params) => {
      withDraftQuery(params);
      if (nextFilter === "ALL") {
        params.delete(filterParam);
      } else {
        params.set(filterParam, nextFilter);
      }
      params.delete("page");
    });
  };

  const setPage = (page: number) => {
    cancelDebounce();
    replaceParams((params) => {
      withDraftQuery(params);
      if (page <= 1) {
        params.delete("page");
      } else {
        params.set("page", String(page));
      }
    });
  };

  return {
    query,
    setQuery,
    filter,
    setFilter,
    setPage,
    isPending,
  };
}
