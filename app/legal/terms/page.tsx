import { permanentRedirect } from "next/navigation";

/** Legacy App Store / footer URL → canonical terms page. */
export default function LegalTermsRedirect() {
  permanentRedirect("/terms");
}