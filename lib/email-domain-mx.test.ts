import { beforeEach, describe, expect, test, vi } from "vitest";

const { resolveMx, resolve4, resolve6, cancel } = vi.hoisted(() => ({
  resolveMx: vi.fn(),
  resolve4: vi.fn(),
  resolve6: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("node:dns/promises", () => {
  class Resolver {
    resolveMx = resolveMx;
    resolve4 = resolve4;
    resolve6 = resolve6;
    cancel = cancel;
  }
  return { Resolver, default: { Resolver } };
});

import { clearEmailDomainCache, getEmailDomainStatus } from "@/lib/email-domain-mx";

function dnsError(code: string) {
  return Object.assign(new Error(code), { code });
}

const GMAIL_MX = [{ priority: 5, exchange: "gmail-smtp-in.l.google.com" }];
const noData = () => Promise.reject(dnsError("ENODATA"));

interface Answers {
  mx?: () => Promise<unknown>;
  a?: () => Promise<unknown>;
  aaaa?: () => Promise<unknown>;
  /** The gmail.com control lookup; healthy unless set. */
  control?: () => Promise<unknown>;
}

/** DNS answers for the looked-up domain; anything unset answers "no data". */
function dns({ mx = noData, a = noData, aaaa = noData, control }: Answers) {
  resolveMx.mockImplementation((domain: string) =>
    domain === "gmail.com" ? (control ?? (() => Promise.resolve(GMAIL_MX)))() : mx()
  );
  resolve4.mockImplementation(() => a());
  resolve6.mockImplementation(() => aaaa());
}

describe("getEmailDomainStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    clearEmailDomainCache();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  test("a domain with mail servers is ok", async () => {
    dns({ mx: () => Promise.resolve([{ priority: 10, exchange: "mx00.mail.com" }]) });
    await expect(getEmailDomainStatus("tri@mail.com")).resolves.toBe("ok");
    expect(resolveMx).toHaveBeenCalledWith("mail.com");
    expect(resolve4).not.toHaveBeenCalled();
  });

  test("big inboxes skip the lookup", async () => {
    await expect(getEmailDomainStatus("Tri@Gmail.com")).resolves.toBe("ok");
    expect(resolveMx).not.toHaveBeenCalled();
  });

  test("refuses a domain with no MX and no A/AAAA to fall back on (test.com)", async () => {
    dns({});
    await expect(getEmailDomainStatus("mail@test.com")).resolves.toBe("no-mail");
    expect(resolve4).toHaveBeenCalledWith("test.com");
    expect(resolve6).toHaveBeenCalledWith("test.com");
  });

  test("refuses a domain that does not exist", async () => {
    dns({ mx: () => Promise.reject(dnsError("ENOTFOUND")) });
    await expect(getEmailDomainStatus("a@asdfqwer123.com")).resolves.toBe("no-mail");
  });

  test.each([[{ priority: 0, exchange: "" }], [{ priority: 0, exchange: "." }]])(
    "refuses a null MX even when the domain has an A record (%#)",
    async (record) => {
      dns({ mx: () => Promise.resolve([record]), a: () => Promise.resolve(["93.184.215.14"]) });
      await expect(getEmailDomainStatus("a@example.com")).resolves.toBe("no-mail");
    }
  );

  test.each([
    ["an A record", { a: () => Promise.resolve(["203.0.113.10"]) }],
    ["an AAAA record", { aaaa: () => Promise.resolve(["2001:db8::1"]) }],
    ["an A record after an empty MX answer", { mx: () => Promise.resolve([]), a: () => Promise.resolve(["203.0.113.10"]) }],
  ])("accepts a domain without MX that has %s (implicit MX)", async (_label, answers) => {
    dns(answers);
    await expect(getEmailDomainStatus("owner@self-hosted.id")).resolves.toBe("ok");
  });

  test.each(["ETIMEOUT", "ESERVFAIL", "ECONNREFUSED", "EREFUSED"])(
    "lets the address through when the MX lookup fails with %s",
    async (code) => {
      dns({ mx: () => Promise.reject(dnsError(code)) });
      await expect(getEmailDomainStatus("tri@kalanaraspa.com")).resolves.toBe("unknown");
      expect(resolve4).not.toHaveBeenCalled();
    }
  );

  test("lets the address through when the A/AAAA lookups are unclear", async () => {
    dns({ a: () => Promise.reject(dnsError("ESERVFAIL")) });
    await expect(getEmailDomainStatus("tri@flaky.id")).resolves.toBe("unknown");
  });

  test("lets the address through when the lookup hangs", async () => {
    vi.useFakeTimers();
    dns({ mx: () => new Promise(() => {}) });
    const pending = getEmailDomainStatus("tri@slow-dns.id");
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(pending).resolves.toBe("unknown");
    expect(cancel).toHaveBeenCalled();
  });

  test("never holds a checkout longer than the total deadline", async () => {
    vi.useFakeTimers();
    // MX says "no data" at once; A and AAAA hang, then the control would too.
    dns({ a: () => new Promise(() => {}), aaaa: () => new Promise(() => {}) });
    const pending = getEmailDomainStatus("tri@slow-dns.id");
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(pending).resolves.toBe("unknown");
  });

  test("does not refuse when the resolver also fails the control domain", async () => {
    dns({ control: noData });

    await expect(getEmailDomainStatus("mail@test.com")).resolves.toBe("unknown");
    expect(resolveMx).toHaveBeenCalledWith("gmail.com");
    // A broken resolver is not cached as proof against the domain.
    await getEmailDomainStatus("mail@test.com");
    expect(resolveMx.mock.calls.filter(([d]) => d === "test.com")).toHaveLength(2);
  });

  test("checks the control again for each refusal, so a later outage cannot refuse", async () => {
    dns({});
    await expect(getEmailDomainStatus("a@test.com")).resolves.toBe("no-mail");

    // The resolver breaks: everything, gmail.com included, answers "no data".
    dns({ control: noData });
    await expect(getEmailDomainStatus("a@other-domain.id")).resolves.toBe("unknown");
    expect(resolveMx.mock.calls.filter(([d]) => d === "gmail.com")).toHaveLength(2);
  });

  test("caches definite answers but not failures", async () => {
    resolveMx.mockRejectedValueOnce(dnsError("ESERVFAIL"));
    resolveMx.mockResolvedValue([{ priority: 1, exchange: "smtp.google.com" }]);

    await expect(getEmailDomainStatus("a@kalanaraspa.com")).resolves.toBe("unknown");
    await expect(getEmailDomainStatus("a@kalanaraspa.com")).resolves.toBe("ok");
    await expect(getEmailDomainStatus("b@KALANARASPA.com")).resolves.toBe("ok");
    expect(resolveMx).toHaveBeenCalledTimes(2);
  });
});
