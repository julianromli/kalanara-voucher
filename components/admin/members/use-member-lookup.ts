"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { MemberNameHit } from "@/components/admin/members/member-scan-panel";
import { findMember, getMember, searchMembers } from "@/lib/actions/members";
import { createLatestRequestGate, type LatestRequestGate } from "@/lib/membership/latest-request";
import { isMemberNameQuery, parseMemberScan } from "@/lib/membership/scan";
import type { MemberSummary } from "@/lib/membership/summary";
import { tryAppBaseUrl } from "@/lib/membership/urls";

export type MemberScanStatus = "idle" | "found" | "rejected" | "not_found" | "loading";
export type MemberNameStatus = "idle" | "searching" | "empty";

const NAME_SEARCH_DEBOUNCE_MS = 250;
const SEARCH_FAILED = "Pencarian gagal. Coba lagi.";
const OPEN_FAILED = "Kartu member gagal dibuka. Coba lagi.";

interface UseMemberLookupOptions {
  /** Shared with every action that writes the open member; a lookup takes a ticket too. */
  summaryGate: LatestRequestGate;
  initialStatus?: MemberScanStatus;
  /** A member was found: show the card. */
  onOpen: (summary: MemberSummary) => void;
  /** A new scan started: close the card that is open. */
  onClear: () => void;
  onError: (message: string) => void;
}

/**
 * Scan, phone/code lookup and name search for the cashier panel. Typing a
 * name searches after a short pause; submitting searches right away and opens
 * a single match. Only the newest search may write results.
 */
export function useMemberLookup({
  summaryGate,
  initialStatus = "idle",
  onOpen,
  onClear,
  onError,
}: UseMemberLookupOptions) {
  const [scanStatus, setScanStatus] = useState<MemberScanStatus>(initialStatus);
  const [manual, setManual] = useState("");
  const [nameResults, setNameResults] = useState<MemberNameHit[]>([]);
  const [nameStatus, setNameStatus] = useState<MemberNameStatus>("idle");
  const [searchGate] = useState(createLatestRequestGate);
  // The pending typing search, so a submit can cancel it and search once.
  const nameSearchTimer = useRef<number | null>(null);

  function cancelTypingSearch() {
    if (nameSearchTimer.current != null) {
      window.clearTimeout(nameSearchTimer.current);
      nameSearchTimer.current = null;
    }
  }

  function clearNameResults() {
    setNameResults([]);
    setNameStatus("idle");
  }

  /** Card is showing (found by this hook, or opened from elsewhere). */
  function markFound() {
    setScanStatus("found");
    clearNameResults();
  }

  /** Back to an empty panel, for example after "Kembali ke daftar". */
  function reset() {
    setScanStatus("idle");
  }

  function changeManual(value: string) {
    // Invalidate in-flight results for the previous text on this keystroke,
    // before a submit of the new text starts.
    searchGate.begin();
    setManual(value);
  }

  async function runNameSearch(query: string, openIfSingle: boolean) {
    const ticket = searchGate.begin();
    setNameStatus("searching");
    setNameResults([]);
    let settled = false;
    try {
      const result = await searchMembers({ q: query });
      if (!searchGate.isLatest(ticket)) return;
      if (result.status !== "ok") {
        onError(SEARCH_FAILED);
        return;
      }
      settled = true;
      if (result.members.length === 0) {
        setNameStatus("empty");
        setScanStatus("idle");
        return;
      }
      if (openIfSingle && result.members.length === 1) {
        setNameStatus("idle");
        await selectMember(result.members[0].id);
        return;
      }
      setNameStatus("idle");
      setNameResults(result.members);
      setScanStatus("idle");
    } catch {
      if (!searchGate.isLatest(ticket)) return;
      onError(SEARCH_FAILED);
    } finally {
      if (!settled && searchGate.isLatest(ticket)) {
        setNameStatus("idle");
        setScanStatus("idle");
      }
    }
  }

  // Typing a name searches after a pause. The text is the only trigger; the
  // search itself reads the latest callbacks through an effect event.
  const searchWhileTyping = useEffectEvent((query: string) => {
    void runNameSearch(query, false);
  });

  useEffect(() => {
    const query = manual.trim();
    if (!isMemberNameQuery(query)) {
      setNameResults([]);
      setNameStatus("idle");
      return;
    }
    const timeout = window.setTimeout(() => {
      nameSearchTimer.current = null;
      searchWhileTyping(query);
    }, NAME_SEARCH_DEBOUNCE_MS);
    nameSearchTimer.current = timeout;
    return () => window.clearTimeout(timeout);
  }, [manual]);

  async function selectMember(memberId: string) {
    // A new selection drops an in-flight name search, but not the
    // getMember ticket taken just below.
    searchGate.begin();
    const ticket = summaryGate.begin();
    setScanStatus("loading");
    clearNameResults();
    let opened = false;
    try {
      const result = await getMember(memberId);
      if (!summaryGate.isLatest(ticket)) return;
      if (result.status === "ok") {
        opened = true;
        markFound();
        onOpen(result.summary);
        return;
      }
      onError(OPEN_FAILED);
    } catch {
      if (!summaryGate.isLatest(ticket)) return;
      onError(OPEN_FAILED);
    } finally {
      if (!opened && summaryGate.isLatest(ticket)) {
        setScanStatus((current) => (current === "loading" ? "idle" : current));
      }
    }
  }

  async function lookup(value: string) {
    cancelTypingSearch();
    const ticket = searchGate.begin();
    onClear();
    clearNameResults();
    const parsed = parseMemberScan(value, {
      appUrl: tryAppBaseUrl() || undefined,
      origin: window.location.origin,
    });
    if (parsed.kind === "empty") {
      setScanStatus("idle");
      return;
    }
    const exactLookup = parsed.kind === "token" || parsed.kind === "phone" || parsed.kind === "code";
    if (!exactLookup) {
      if (isMemberNameQuery(value)) {
        setScanStatus("loading");
        await runNameSearch(value, true);
        return;
      }
      setScanStatus("rejected");
      return;
    }
    setScanStatus("loading");
    try {
      const result = await findMember({ scan: value, origin: window.location.origin });
      if (!searchGate.isLatest(ticket)) return;
      if (result.status === "ok") {
        markFound();
        onOpen(result.summary);
        return;
      }
      if (result.status === "rejected") {
        setScanStatus("rejected");
        return;
      }
      if (result.status === "not_found") {
        if (isMemberNameQuery(value)) {
          await runNameSearch(value, true);
          return;
        }
        setScanStatus("not_found");
        return;
      }
      setScanStatus("idle");
      if (result.status !== "empty") onError(SEARCH_FAILED);
    } catch {
      if (!searchGate.isLatest(ticket)) return;
      setScanStatus("idle");
      onError(SEARCH_FAILED);
    }
  }

  return {
    scanStatus,
    manual,
    changeManual,
    nameResults,
    nameStatus,
    lookup,
    selectMember,
    markFound,
    reset,
  };
}
