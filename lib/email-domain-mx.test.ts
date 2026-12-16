import { beforeEach, describe, expect, test, vi } from "vitest";

const { resolveMx, cancel } = vi.hoisted(() => ({
  resolveMx: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("node:dns/promises", () => {
  class Resolver {
    resolveMx = resolveMx;
    cancel = cancel;
  }
  return { Resolver, default: { Resolver } };
});

import { clearEmailDomainCache, getEmailDomainStatus } from "@/lib/email-domain-mx";

function dnsError(code: string) {
  return Object.assign(new Error(code), { code });
}

describe("getEmailDomainStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    clearEmailDomainCache();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  /** Answers for the looked-up domain; gmail.com (the control) stays healthy. */
  function answerFor(answer: () => Promise<unknown>) {
    resolveMx.mockImplementation((domain: string) =>
      domain === "gmail.com"
        ? Promise.resolve([{ priority: 5, exchange: "gmail-smtp-in.l.google.com" }])
        : answer()
    );
  }

  test("a domain with mail servers is ok", async () => {
    resolveMx.mockResolvedValue([{ priority: 10, exchange: "mx00.mail.com" }]);
    await expect(getEmailDomainStatus("tri@mail.com")).resolves.toBe("ok");
    expect(resolveMx).toHaveBeenCalledWith("mail.com");
  });

  test("big inboxes skip the lookup", async () => {
    await expect(getEmailDomainStatus("Tri@Gmail.com")).resolves.toBe("ok");
    expect(resolveMx).not.toHaveBeenCalled();
  });

  test.each([
    ["no MX record (test.com)", dnsError("ENODATA")],
    ["a domain that does not exist", dnsError("ENOTFOUND")],
  ])("refuses %s", async (_label, error) => {
    answerFor(() => Promise.reject(error));
    await expect(getEmailDomainStatus("mail@test.com")).resolves.toBe("no-mail");
  });

  test.each([[[{ priority: 0, exchange: "" }]], [[{ priority: 0, exchange: "." }]], [[]]])(
    "refuses a null or empty MX answer (%#)",
    async (records) => {
      answerFor(() => Promise.resolve(records));
      await expect(getEmailDomainStatus("a@example.com")).resolves.toBe("no-mail");
    }
  );

  test("does not refuse when the resolver also fails the control domain", async () => {
    resolveMx.mockRejectedValue(dnsError("ENODATA"));

    await expect(getEmailDomainStatus("mail@test.com")).resolves.toBe("unknown");
    expect(resolveMx).toHaveBeenCalledWith("gmail.com");
    // A broken resolver is not cached as proof against the domain.
    await getEmailDomainStatus("mail@test.com");
    expect(resolveMx.mock.calls.filter(([d]) => d === "test.com")).toHaveLength(2);
  });

  test.each(["ETIMEOUT", "ESERVFAIL", "ECONNREFUSED", "EREFUSED"])(
    "lets the address through when DNS fails with %s",
    async (code) => {
      resolveMx.mockRejectedValue(dnsError(code));
      await expect(getEmailDomainStatus("tri@kalanaraspa.com")).resolves.toBe("unknown");
    }
  );

  test("lets the address through when the lookup hangs", async () => {
    vi.useFakeTimers();
    resolveMx.mockReturnValue(new Promise(() => {}));
    const pending = getEmailDomainStatus("tri@slow-dns.id");
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(pending).resolves.toBe("unknown");
    expect(cancel).toHaveBeenCalled();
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
