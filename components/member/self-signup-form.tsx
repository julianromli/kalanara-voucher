"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { formatLocalISODate, parseLocalISODate } from "@/lib/local-date";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { selfSignup } from "@/lib/actions/members";
import {
  DEFAULT_MEMBER_MIN_AGE,
  isBelowMinAge,
  minAgeMessage,
} from "@/lib/membership/birth-date";
import { jakartaDateISO, maskMemberPhone } from "@/lib/membership/format";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import { MemberShell } from "@/components/member/member-shell";
import { SignupQrInvalid } from "@/components/member/signup-qr-status";
import { APP_CONFIG } from "@/lib/constants";
import { cn } from "@/lib/utils";

function retryCopy(minutes: number): string {
  if (minutes === 60) return "Coba lagi 1 jam lagi.";
  if (minutes === 15) return "Coba lagi 15 menit lagi.";
  if (minutes > 0) return `Coba lagi ${minutes} menit lagi.`;
  return "Coba lagi nanti.";
}

const CONNECTION_ERROR = "Belum kedaftar. Koneksi putus. Isian kamu masih ada.";

interface SignupValues {
  name: string;
  phone: string;
  birthDate: string;
  waConsent: boolean;
  /** Honeypot: people never see it, bots fill it. */
  website: string;
}

function validateBirthDate(value: string, minAge: number): true | string {
  const today = jakartaDateISO();
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(value) && value <= today && Number(value.slice(0, 4)) >= 1900;
  if (!valid) return "Pilih tanggal lahir kamu.";
  return !isBelowMinAge(value, minAge, today) || minAgeMessage(minAge);
}

interface SelfSignupFormProps {
  qrToken: string;
  minAge?: number;
}

/** Signup for an active QR. The page renders the invalid/error QR screens. */
export function SelfSignupForm({ qrToken, minAge = DEFAULT_MEMBER_MIN_AGE }: SelfSignupFormProps) {
  const router = useRouter();
  const {
    register,
    control,
    handleSubmit,
    trigger,
    setError,
    clearErrors,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    defaultValues: { name: "", phone: "", birthDate: "", waConsent: false, website: "" },
  });
  const [duplicatePhone, setDuplicatePhone] = useState<string | null>(null);
  const [retryAfterMinutes, setRetryAfterMinutes] = useState<number | null>(null);
  const [qrRevoked, setQrRevoked] = useState(false);
  // Stays true after a successful signup while the card page loads.
  const [redirecting, setRedirecting] = useState(false);

  // Lift the rate-limit block once its window has passed.
  useEffect(() => {
    if (retryAfterMinutes === null) return;
    const timeout = window.setTimeout(
      () => setRetryAfterMinutes(null),
      retryAfterMinutes * 60 * 1000
    );
    return () => window.clearTimeout(timeout);
  }, [retryAfterMinutes]);

  if (qrRevoked) {
    return <SignupQrInvalid />;
  }

  if (duplicatePhone) {
    return (
      <MemberShell
        title="Daftar member"
        subtitle="Satu nomor, satu kartu member."
        footer={
          <Button asChild className="h-11 w-full text-base">
            <a href={APP_CONFIG.social.whatsapp}>Chat Kalanara</a>
          </Button>
        }
      >
        <section className="rounded-xl bg-background px-6 py-10 text-center shadow-sm">
          <Smartphone className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-4 text-lg font-semibold">Nomor ini udah terdaftar</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {duplicatePhone} udah jadi member Kalanara. Demi keamanan, link kartunya nggak kami tampilin di sini.
          </p>
          <div className="mt-4 rounded-lg bg-muted/50 p-4 text-left text-sm">
            <p className="font-medium">Biar dapat link kartu kamu:</p>
            <p className="mt-1 text-muted-foreground">
              Bilang ke kasir pas datang. Kasir kirim ulang link-nya ke WhatsApp kamu.
            </p>
          </div>
          <Button type="button" variant="outline" className="mt-4 h-11 w-full text-base" onClick={() => setDuplicatePhone(null)}>
            Pakai nomor lain
          </Button>
        </section>
      </MemberShell>
    );
  }

  const onSubmit = async (values: SignupValues) => {
    clearErrors("root");
    setRetryAfterMinutes(null);
    let result: Awaited<ReturnType<typeof selfSignup>>;
    try {
      result = await selfSignup({ qrToken, ...values });
    } catch {
      setError("root", { message: CONNECTION_ERROR });
      return;
    }

    if (result.status === "ok") {
      if (result.cardPath) {
        setRedirecting(true);
        router.push(result.cardPath);
      }
      return;
    }
    if (result.status === "duplicate") {
      const normalized = normalizeMemberPhone(values.phone);
      setDuplicatePhone(normalized ? maskMemberPhone(normalized) : values.phone);
      return;
    }
    if (result.status === "rate_limited") {
      setRetryAfterMinutes(result.retryAfterMinutes);
      return;
    }
    if (result.status === "invalid_qr") {
      setQrRevoked(true);
      return;
    }
    if (result.status === "member_too_young" || result.status === "invalid_birth_date") {
      setError("birthDate", { message: result.message });
      return;
    }
    if (result.status === "invalid") {
      // Show field errors when the client rules catch it; else a general hint.
      if (await trigger()) setError("root", { message: "Cek nama, nomor, dan tanggal lahir." });
      return;
    }
    setError("root", { message: CONNECTION_ERROR });
  };

  const pending = isSubmitting || redirecting;
  const blocked = retryAfterMinutes !== null;

  return (
    <MemberShell title="Daftar member" subtitle="Isi 3 data. Langsung jadi member, gratis.">
      <form
        noValidate
        className="rounded-xl bg-background p-4 shadow-sm"
        onSubmit={handleSubmit(onSubmit)}
      >
        <div className="space-y-1.5">
          <Label htmlFor="signup-name">Nama panggilan</Label>
          <Input
            id="signup-name"
            {...register("name", {
              validate: (value) => value.trim().length > 0 || "Isi nama panggilan kamu.",
            })}
            required
            maxLength={40}
            autoComplete="nickname"
            className={cn("h-11 text-base md:text-base", errors.name && "border-destructive")}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "signup-name-error" : undefined}
          />
          {errors.name ? <p id="signup-name-error" className="text-sm text-destructive">{errors.name.message}</p> : null}
        </div>
        <div className="mt-4 space-y-1.5">
          <Label htmlFor="signup-phone">Nomor WhatsApp</Label>
          <div className={cn("flex h-11 items-center rounded-md border border-input bg-background shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", errors.phone && "border-destructive")}>
            <span className="pl-3 text-base text-muted-foreground" aria-hidden="true">+62</span>
            <Input
              id="signup-phone"
              {...register("phone", {
                validate: (value) =>
                  Boolean(normalizeMemberPhone(value)) ||
                  "Nomor WhatsApp-nya kurang panjang. Contoh: 812 3456 7890.",
                // Check the number as soon as they leave the field (if typed).
                onBlur: () => {
                  if (getValues("phone")) void trigger("phone");
                },
              })}
              inputMode="numeric"
              autoComplete="tel-national"
              className="h-11 border-0 text-base shadow-none focus-visible:ring-0 md:text-base"
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? "signup-phone-error" : undefined}
              required
            />
          </div>
          {errors.phone ? <p id="signup-phone-error" className="text-sm text-destructive">{errors.phone.message}</p> : null}
        </div>
        <div className="mt-4 space-y-1.5">
          <Label htmlFor="signup-birth">Tanggal lahir</Label>
          <Controller
            control={control}
            name="birthDate"
            rules={{ validate: (value) => validateBirthDate(value, minAge) }}
            render={({ field }) => (
              <DatePicker
                id="signup-birth"
                value={parseLocalISODate(field.value)}
                onChange={(date) => {
                  field.onChange(date ? formatLocalISODate(date) : "");
                  if (errors.birthDate) clearErrors("birthDate");
                }}
                min={new Date(1900, 0, 1)}
                max={parseLocalISODate(jakartaDateISO())}
                placeholder="Pilih tanggal lahir"
                required
                aria-invalid={Boolean(errors.birthDate)}
                aria-describedby="signup-birth-hint"
                className={errors.birthDate ? "[&_button]:border-destructive" : undefined}
              />
            )}
          />
          {errors.birthDate ? (
            <p id="signup-birth-hint" className="text-sm text-destructive">{errors.birthDate.message}</p>
          ) : (
            <p id="signup-birth-hint" className="text-sm text-muted-foreground">
              Buat diskon ulang tahun 25%.{minAge > 0 ? ` Usia minimal ${minAge} tahun.` : ""}
            </p>
          )}
        </div>
        <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 border-t pt-4 text-sm">
          <Controller
            control={control}
            name="waConsent"
            render={({ field }) => (
              <Checkbox
                checked={field.value}
                onCheckedChange={(value) => field.onChange(value === true)}
                className="mt-0.5"
              />
            )}
          />
          <span>
            Boleh dihubungi lewat WhatsApp
            <span className="mt-1 block text-sm text-muted-foreground">
              Buat pengingat treatment dan ucapan ulang tahun. Bisa berhenti kapan aja.
            </span>
          </span>
        </label>
        <input
          tabIndex={-1}
          autoComplete="off"
          {...register("website")}
          className="hidden"
          aria-hidden="true"
        />
        {errors.root ? <p className="mt-3 text-sm text-destructive" role="alert">{errors.root.message}</p> : null}
        {blocked ? (
          <p className="mt-3 text-sm text-muted-foreground" role="status">
            Terlalu banyak percobaan dari HP ini. {retryCopy(retryAfterMinutes)}
          </p>
        ) : null}
        <Button type="submit" disabled={pending || blocked} className="mt-4 h-11 w-full text-base">
          {pending ? "Mendaftarkan…" : "Daftar jadi member"}
        </Button>
      </form>
      <p className="px-2 text-sm text-muted-foreground">
        Data kamu cuma dipakai Kalanara. Nggak dibagi ke pihak lain.
      </p>
    </MemberShell>
  );
}
