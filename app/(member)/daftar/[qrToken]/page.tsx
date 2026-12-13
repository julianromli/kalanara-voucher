import { SelfSignupForm } from "@/components/member/self-signup-form";
import { SignupQrError, SignupQrInvalid } from "@/components/member/signup-qr-status";
import { loadPublicSignupQr } from "@/lib/actions/members";

interface SignupPageProps {
  params: Promise<{ qrToken: string }>;
}

export default async function SelfSignupPage({ params }: SignupPageProps) {
  const { qrToken } = await params;
  const qrState = await loadPublicSignupQr(qrToken);

  if (qrState === "invalid") return <SignupQrInvalid />;
  if (qrState === "error") return <SignupQrError qrToken={qrToken} />;
  return <SelfSignupForm qrToken={qrToken} />;
}
