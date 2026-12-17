import Link from "next/link";
import AppMark from "@/components/AppMark";
import { LedgerPage, Wordmark } from "@/components/ui";
import { appTitle } from "@/lib/brand";

export const metadata = {
  title: appTitle("Terms of service"),
  description:
    "Terms for using Hearth Home, the household app from Rodor Technologies.",
};

const CONTACT_EMAIL = "info@rodortech.com";
const LAST_UPDATED = "13 December 2026";

export default function TermsPage() {
  return (
    <div className="min-h-dvh bg-paper">
      <LedgerPage size="reading">
        <header className="mb-8 flex flex-col gap-3 border-b border-rule pb-6">
          <div className="flex items-center gap-2.5">
            <AppMark size="sm" />
            <Wordmark className="text-lg" />
          </div>
          <h1 className="font-display text-2xl text-ink">Terms of service</h1>
          <p className="text-sm text-ink-soft">
            Last updated {LAST_UPDATED}. These terms apply to{" "}
            <span className="font-display italic">Hearth</span> (also called{" "}
            <strong>Hearth Home</strong> in the App Store) for households in
            the United Kingdom. By creating an account or using the service, you
            agree to them.
          </p>
        </header>

        <article className="flex flex-col gap-8 text-sm leading-relaxed text-ink-soft [&_h2]:font-display [&_h2]:text-base [&_h2]:text-ink [&_li+li]:mt-2 [&_p+p]:mt-3 [&_strong]:font-medium [&_strong]:text-ink [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
          <section>
            <h2>Who we are</h2>
            <p>
              Hearth is operated by <strong>Rodor Technologies</strong> (“we”,
              “us”, “Rodor”). Hearth Home is our household app for calendars,
              lists, family dates, and shared home life. We provide the website
              and the APIs that keep your household in sync; bills and documents
              you file in the iPhone app stay on your device and in your
              iCloud — they are not uploaded to Rodor&apos;s servers.
            </p>
            <p>
              If you are a consumer in the UK, these terms are between you and
              Rodor Technologies. Nothing here limits your statutory rights,
              including under the Consumer Rights Act 2015 and the Consumer
              Contracts (Information, Cancellation and Additional Charges)
              Regulations 2013 where they apply.
            </p>
          </section>

          <section>
            <h2>The service</h2>
            <p>
              Hearth lets adults in a household share dates, shopping lists,
              routines, and related information. One person is the{" "}
              <strong>household owner</strong>; other adults join as members.
              Teen accounts have a more limited role. Children may appear in the
              household without their own sign-in, or via a read-only kid-view
              link an adult creates.
            </p>
            <p>
              We may change features, correct mistakes, or pause the service for
              maintenance. We will try to give reasonable notice of changes that
              materially reduce what you have paid for.
            </p>
          </section>

          <section>
            <h2>Accounts and households</h2>
            <ul>
              <li>
                You must provide accurate account details and keep your sign-in
                secure. You are responsible for activity on your account unless
                you tell us promptly that it has been compromised.
              </li>
              <li>
                The household owner controls billing on the web and can invite
                or remove adults subject to the app&apos;s rules. Other members
                can use paid features when the household is on a paid plan but
                cannot start or change web subscriptions on the owner&apos;s
                behalf.
              </li>
              <li>
                You must be old enough to enter a binding contract in your
                jurisdiction, or use Hearth only with a parent or guardian who
                agrees to these terms for you.
              </li>
            </ul>
          </section>

          <section>
            <h2>Subscriptions and billing</h2>
            <p>
              Hearth offers a free tier and a paid <strong>Hearth Household</strong>{" "}
              plan with sharing, unlimited renewals in the iPhone app, and the
              private document vault. Prices and what is included are shown in
              Settings and in the App Store before you pay.
            </p>
            <ul>
              <li>
                <strong>Web (Stripe)</strong> — if you subscribe on the website,
                only the <strong>household owner</strong> can start checkout or
                open the Stripe Customer Portal (manage card, invoices, cancel).
                Payments are processed by Stripe; we do not store your full card
                number. Subscriptions renew automatically each month or year
                until you cancel. The first month is free the first time your
                household subscribes, on either plan: you are not charged until
                a month after you subscribe, then the plan renews at the price
                shown at checkout until you cancel.
              </li>
              <li>
                <strong>iPhone app (Apple App Store)</strong> — if you subscribe
                in the Hearth Home app, Apple charges you under your Apple ID.
                Subscriptions renew automatically unless you turn off renewal in
                your Apple Account at least 24 hours before the end of the
                current period. Apple may offer an introductory price (such as a
                free trial) depending on your Apple Account; the exact offer is
                shown before you pay. Apple&apos;s terms and refund rules apply
                to App Store purchases.
              </li>
              <li>
                A household may be entitled through Stripe <em>or</em> the App
                Store. You do not need both.
              </li>
            </ul>
            <p>
              Where the law gives you a right to cancel a distance contract
              within 14 days, you may lose that right once you start using the
              paid service during the cancellation period — we will tell you
              that at checkout where required. After that, cancelling stops
              future charges; you keep access until the end of the period you
              have already paid for unless we say otherwise.
            </p>
          </section>

          <section>
            <h2>Cancellation</h2>
            <ul>
              <li>
                <strong>Stripe</strong> — the household owner opens{" "}
                <strong>Settings → Plan → Manage billing</strong> and cancels
                in the Stripe portal. Cancellation takes effect at the end of
                the current billing period unless stated otherwise there.
              </li>
              <li>
                <strong>App Store</strong> — cancel in{" "}
                <strong>Settings → [your name] → Subscriptions</strong> on your
                iPhone, or in the App Store app under your Apple ID.
              </li>
              <li>
                Deleting your account may cancel a subscription when you are
                the only member of a household; see{" "}
                <Link href="/account-deletion" className="text-action">
                  Delete your account
                </Link>
                . Shared households may keep an active subscription when one
                member leaves.
              </li>
            </ul>
          </section>

          <section>
            <h2>Acceptable use</h2>
            <p>You agree not to:</p>
            <ul>
              <li>
                use Hearth unlawfully, to harass others, or to upload or share
                content you do not have the right to share;
              </li>
              <li>
                probe or attack our systems, scrape the service at scale, or
                attempt to access another household&apos;s data;
              </li>
              <li>
                resell the service or use it to build a competing product
                without our permission;
              </li>
              <li>
                misuse kid-view or join links — treat secret URLs like passwords
                and share them only with the intended person.
              </li>
            </ul>
            <p>
              We may suspend or end access if you seriously or repeatedly break
              these rules, after warning you where reasonable.
            </p>
          </section>

          <section>
            <h2>Privacy</h2>
            <p>
              Our{" "}
              <Link href="/privacy" className="text-action">
                Privacy policy
              </Link>{" "}
              explains what personal data we process and your rights under UK
              law. It forms part of your agreement with us.
            </p>
          </section>

          <section>
            <h2>Liability</h2>
            <p>
              Hearth is provided “as is”. We do not guarantee uninterrupted or
              error-free operation. To the fullest extent permitted by law, we are
              not liable for indirect or consequential loss, or for events
              outside our reasonable control. Our total liability to you for
              losses arising from these terms or the service is limited to the
              fees you paid us in the twelve months before the claim (or £100 if
              you have not paid fees), except where liability cannot be limited
              by law (including death or personal injury caused by negligence, or
              fraud).
            </p>
          </section>

          <section>
            <h2>Changes and contact</h2>
            <p>
              We may update these terms. We will post the new date at the top of
              this page and, for material changes, take reasonable steps to tell
              you (for example in the app or by email). If you continue to use
              Hearth after changes take effect, you accept the updated terms.
            </p>
            <p>
              Questions:{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-action">
                {CONTACT_EMAIL}
              </a>
              . Postal address: Suite 861, 80A Ruskin Ave, Welling DA16 3QQ.
            </p>
            <p>
              These terms are governed by the laws of England and Wales. Courts
              in England and Wales have exclusive jurisdiction, except that if
              you live in Scotland or Northern Ireland you may also bring
              proceedings there.
            </p>
          </section>
        </article>

        <footer className="mt-10 border-t border-rule pt-6 text-center text-sm text-ink-faint">
          <Link href="/privacy" className="text-action">
            Privacy policy
          </Link>
          <span className="mx-2">·</span>
          <Link href="/sign-in" className="text-action">
            Back to sign in
          </Link>
          <span className="mx-2">·</span>
          <Link href="/" className="text-action">
            Hearth
          </Link>
        </footer>
      </LedgerPage>
    </div>
  );
}