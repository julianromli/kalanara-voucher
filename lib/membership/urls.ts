import { appUrl } from "@/lib/app-url";

export { appUrl as appBaseUrl, tryAppUrl as tryAppBaseUrl } from "@/lib/app-url";

export function memberCardUrl(token: string): string {
  return `${appUrl()}/m/${token}`;
}

export function signupPageUrl(token: string): string {
  return `${appUrl()}/daftar/${token}`;
}

export function tokenTail(token: string): string {
  return token.slice(-4);
}
