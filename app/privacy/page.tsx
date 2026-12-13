import Link from "next/link";
import AppMark from "@/components/AppMark";
import {
  BillingDataCopy,
  PaymentSubprocessors,
} from "@/components/PrivacyBillingCopy";
import { LedgerPage, Wordmark } from "@/components/ui";
import { appTitle } from "@/lib/brand";

export const metadata = {
  title: appTitle("Privacy policy"),
  description:
    "How Hearth collects, uses and protects your household data.",
};

const CONTACT_EMAIL = "info@rodortech.com";
const LAST_UPDATED = "13 December 2026";

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-paper">
      <LedgerPage size="reading">
        <header className="mb-8 flex flex-col gap-3 border-b border-rule pb-6">
          <div className="flex items-center gap-2.5">
            <AppMark size="sm" />
            <Wordmark className="text-lg" />
          </div>
          <h1 className="font-display text-2xl text-ink">Privacy policy</h1>
          <p className="text-sm text-ink-soft">
            Last updated {LAST_UPDATED}. This policy explains how{" "}
            <span className="font-display italic">Hearth</span>
            handles personal data for households in the United Kingdom.
          </p>
        </header>

        <article className="flex flex-col gap-8 text-sm leading-relaxed text-ink-soft [&_h2]:font-display [&_h2]:text-base [&_h2]:text-ink [&_li+li]:mt-2 [&_p+p]:mt-3 [&_strong]:font-medium [&_strong]:text-ink [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
          <section>
            <h2>Who we are</h2>
            <p>
              Hearth is a household app operated by Rodor. It helps you
              track dates, manage shopping lists, ask adults in your home for
              permission, and share a home with the people who live there. Bills
              and household documents live on your iPhone, encrypted on-device
              and synced through your own iCloud — Rodor&apos;s servers never
              receive document bytes or extracted text. For data protection
              purposes, Rodor is the controller of the personal data described
              in this policy.
            </p>
          </section>

          <section>
            <h2>What we collect</h2>
            <ul>
              <li>
                <strong>Account details</strong> — your email address and, if
                you provide one, your name when you sign up or sign in (email
                and password, magic link, Continue with Google, or Sign in with
                Apple in the iPhone app).
              </li>
              <li>
                <strong>Household membership</strong> — which household you
                belong to, your role (owner, adult member, or teen), invitations
                sent or received (including single-use join links), and the
                household name and locale you choose.
              </li>
              <li>
                <strong>Property and family information</strong> — address and
                property details, people who live in the home (including
                children&apos;s names, birthdays and year groups), schools, key
                dates you add, weekly school timetables you type in, household
                routines, meal plans, and today&apos;s &quot;who&apos;s
                where&quot; status per person when you use that feature.
              </li>
              <li>
                <strong>Guest pack</strong> — optional notes you store for
                guests (for example wifi name and password, spare key, bin day,
                school-run notes). These are visible to household members who
                can open Settings.
              </li>
              <li>
                <strong>Ask Home</strong> — permission requests a household
                person sends to adults (going out, a lift, or money), including
                a short summary, optional where-to and back-by times, optional
                amount and notes, and any adult decision notes when a request is
                approved or declined; a simple household IOU ledger tied to those
                people; and house facts — question-and-answer rows you maintain
                so everyone can see how your home works.
              </li>
              <li>
                <strong>Kid view links</strong> — if an adult creates a secret
                read-only link for a child, we store the link token on our
                servers. Anyone with the link can see that child&apos;s own
                upcoming schedule (and limited Ask Home status for that child)
                without signing in. Teens in a household can also create their
                own Ask Home requests when an adult has set them up with that
                role.
              </li>
              <li>
                <strong>Calendars</strong> — ICS or web calendar URLs you paste
                for a school or household feed, and the term dates and events we
                cache from those feeds; plus an optional outbound subscribe
                token if you turn on Hearth&apos;s calendar feed for your phone.
              </li>
              <li>
                <strong>Shopping lists</strong> — list names and item text you
                and your household add.
              </li>
              <li>
                <strong>Push notifications (iPhone)</strong> — if you turn
                notifications on, we store your Apple Push Notification service
                (APNs) device token, linked to your signed-in account (and
                household, when known), so we can deliver alerts such as Ask Home
                updates. You can turn notifications off in iOS Settings; we
                mark tokens inactive when Apple tells us they are invalid.
              </li>
              <li>
                <strong>Billing</strong> — <BillingDataCopy />
              </li>
              <li>
                <strong>Technical data</strong> — session cookies that keep you
                signed in; standard server and hosting logs (which may include
                IP address and browser type); and privacy-focused{" "}
                <strong>Vercel Web Analytics</strong> on the website — page views
                and performance metrics with no advertising or third-party
                tracking cookies. Before analytics events leave your browser,
                we redact secret URL segments (kid-view links, join links, and
                calendar-feed tokens) so those secrets are not sent to Vercel.
                We do not run separate crash analytics that collect persistent
                device advertising identifiers.
              </li>
            </ul>
            <p className="mt-3">
              <strong>Documents on your iPhone</strong> — photos and PDFs you
              file in the Hearth app stay on your device (and in your
              personal iCloud if you use iCloud). They are not uploaded to
              Rodor&apos;s servers.
            </p>
            <p>
              <strong>Children and teens</strong> — adults add children&apos;s
              names and dates to the household. A teen membership is assigned by
              an adult and limits what that signed-in account can do (for
              example billing and inviting others). Kid-view links are meant to
              be shared only with the child or their carers; treat the URL like
              a password.
            </p>
          </section>

          <section>
            <h2>How we use your data</h2>
            <p>We use this information to:</p>
            <ul>
              <li>provide and secure your account and household;</li>
              <li>
                show dates, calendars, lists, routines, meals, Ask Home
                requests, and house facts to your household;
              </li>
              <li>
                deliver push notifications you have opted into on your iPhone;
              </li>
              <li>process subscriptions where billing is enabled; and</li>
              <li>respond to support requests and keep the service reliable.</li>
            </ul>
            <p>
              We process your data to perform our contract with you (providing
              the app) and, where needed, for our legitimate interests in
              running a secure, well-maintained service.
            </p>
          </section>

          <section>
            <h2>Cookies and session storage</h2>
            <p>
              Hearth uses essential cookies set by Supabase Auth to maintain
              your signed-in session. These are required for the app to work. We
              do not use advertising or third-party tracking cookies. Vercel Web
              Analytics does not use cross-site tracking cookies.
            </p>
          </section>

          <section>
            <h2>Who we share data with</h2>
            <p>
              We use trusted subprocessors to run the service. They process data
              only on our instructions:
            </p>
            <ul>
              <li>
                <strong>Supabase</strong> — authentication and database for your
                household data (not document files).
              </li>
              <li>
                <strong>Vercel</strong> — hosting and delivery of the web app,
                and privacy-focused Web Analytics as described above.
              </li>
              <PaymentSubprocessors />
              <li>
                <strong>Google</strong> — optional sign-in only, if you choose
                Continue with Google.
              </li>
              <li>
                <strong>Apple Push Notification service (APNs)</strong> — when
                you enable push notifications on iPhone, we send notification
                payloads through Apple&apos;s servers to your device token. We do
                not receive the contents of your on-device document vault through
                APNs.
              </li>
            </ul>
            <p>
              Some lookups send one piece of information, through our server,
              to an outside service. Nothing else about you or your household
              goes with it:
            </p>
            <ul>
              <li>
                <strong>DVSA (MOT History API)</strong> — receives the vehicle
                registration you enter when you use the MOT lookup, and returns
                the vehicle&apos;s details and MOT expiry date. We don&apos;t
                keep the registration on our servers.
              </li>
              <li>
                <strong>Ideal Postcodes</strong> — receives the postcode you
                enter when you use the address lookup for your home or a school,
                and returns the addresses at that postcode.
              </li>
              <li>
                <strong>postcodes.io</strong> — receives your home&apos;s
                postcode (or the start of its address, if no postcode is found)
                to place it on the Home map, and checks a postcode in the address
                lookup if Ideal Postcodes isn&apos;t set up.
              </li>
              <li>
                <strong>OpenStreetMap</strong> — receives map tile requests
                (coordinates derived from your home&apos;s location) when we
                stitch the Home map image. We cache the result on our servers
                briefly; OpenStreetMap does not receive your household name or
                account details.
              </li>
            </ul>
            <p>
              Other members of your household can see the dates, lists, Ask Home
              requests, ledger entries, house facts, and family information
              shared in that household. Kid-view link holders see only what that
              link is designed to show. We do not sell your personal data.
            </p>
          </section>

          <section>
            <h2>Retention</h2>
            <p>
              We keep your data for as long as your account and household exist.
              If you delete your account in Settings, we remove your sign-in and
              delete households where you are the only member. If you share a
              household, deleting your account removes your access but leaves the
              shared household data for other members. Deletion is immediate;
              copies in our provider&apos;s backups are overwritten on their
              normal schedule. Inactive push device tokens are removed when we
              learn they are no longer valid.
            </p>
            <p>
              See{" "}
              <Link href="/account-deletion" className="text-action">
                Delete your account
              </Link>{" "}
              for step-by-step instructions and what happens to subscriptions in
              shared households.
            </p>
          </section>

          <section>
            <h2>Your rights</h2>
            <p>
              Under UK data protection law you have rights to access, rectify,
              erase, restrict, object to processing, and data portability where
              applicable. You can review and edit much of your household data in
              the app. To delete your account and associated personal data, go to{" "}
              <Link href="/settings" className="text-action">
                Settings
              </Link>{" "}
              → <strong>Account</strong> → <strong>Delete my account</strong> (you
              must be signed in), or read{" "}
              <Link href="/account-deletion" className="text-action">
                Delete your account
              </Link>
              .
            </p>
            <p>
              You may also lodge a complaint with the Information
              Commissioner&apos;s Office (ICO) in the UK. We would appreciate the
              chance to resolve your concern first — please contact us using the
              details below.
            </p>
          </section>

          <section>
            <h2>Contact</h2>
            <p>
              Questions about this policy or your data:{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-action">
                {CONTACT_EMAIL}
              </a>
              .
            </p>
            <p>
              Postal and contact address: Suite 861, 80A Ruskin Ave, Welling
              DA16 3QQ.
            </p>
          </section>
        </article>

        <footer className="mt-10 border-t border-rule pt-6 text-center text-sm text-ink-faint">
          <Link href="/terms" className="text-action">
            Terms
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