import { Link } from "@tanstack/react-router";

const H = "text-2xl";
const P = "mt-2";
const UL = "mt-2 list-disc space-y-1 pl-6";

export default function PrivacyMain(_props: { defaultSection?: "offline" | "online" }) {
  return (
    <div>
      <p className="mono mt-6 text-xs uppercase tracking-wider opacity-70">
        Effective Date: November 28, 2026
      </p>
      <div className="mt-6 space-y-6 text-base leading-relaxed opacity-90">
        <p>
          This policy explains what OpenWorship stores when you sign in and use it, where it is
          kept, and who can see it. We keep only what the app needs to work.
        </p>

        <section>
          <h2 className={H}>1. Information We Collect</h2>
          <ul className={UL}>
            <li>
              <strong>Your sign-in:</strong> when you sign in with Google, Discord or GitHub we
              receive your email address and, if the provider gives one, your name. We do not
              receive your password.
            </li>
            <li>
              <strong>Your name in OpenWorship:</strong> the display name you choose. Members of
              groups you belong to can see it, along with your email address.
            </li>
            <li>
              <strong>Your content:</strong> the items (songs, scripture, media, messages) and sets
              you make, and your workspace settings such as language, templates and background.
            </li>
            <li>
              <strong>Uploaded media:</strong> images and videos you add to slides or backgrounds.
            </li>
            <li>
              <strong>Feedback:</strong> what you send through the feedback form, linked to your
              account so we can reply.
            </li>
          </ul>
          <p className={P}>We do not collect payment details, location, or contacts.</p>
        </section>

        <section>
          <h2 className={H}>2. Where It Is Stored</h2>
          <p className={P}>
            Your content is stored in a database and file storage run by Supabase, and the app and
            its server run on Vercel. Your browser keeps a working copy while the app is open, and
            the screen you present on keeps the current set so a dropped connection does not stop a
            service.
          </p>
        </section>

        <section>
          <h2 className={H}>3. Groups</h2>
          <p className={P}>
            Content you create in a group belongs to the group. Every member can see, edit, present
            and delete it, and Admins can invite or remove members. People join through an
            invitation link that an Admin sends them; we do not send invitation emails.
          </p>
        </section>

        <section>
          <h2 className={H}>4. Links You Share</h2>
          <ul className={UL}>
            <li>
              <strong>Screen link:</strong> while a set is live, anyone with its screen link sees
              the slide being shown. The link stops working when the session ends, or six hours
              after the last slide change.
            </li>
            <li>
              <strong>Set link:</strong> anyone with a set link can read the whole set, including
              chords, without an account, until a member turns the link off or replaces it.
            </li>
          </ul>
          <p className={P}>Nothing reached through these links can change your content.</p>
        </section>

        <section>
          <h2 className={H}>5. Outside Services</h2>
          <ul className={UL}>
            <li>
              <strong>Supabase:</strong> sign-in, database, file storage and the live channel that
              sends slide changes to screens.
            </li>
            <li>
              <strong>Vercel:</strong> hosts the app and its server, and may keep standard request
              logs such as IP addresses for security and reliability.
            </li>
            <li>
              <strong>Google, Discord and GitHub:</strong> only when you choose to sign in with
              them, under their own privacy policies.
            </li>
            <li>
              <strong>YouVersion and bolls.life:</strong> when you look up a passage, our server
              asks them for the verses. Only the passage reference and version are sent, not who you
              are.
            </li>
            <li>
              <strong>Error reporting:</strong> if the app crashes, a technical report may be sent
              to our error tracker so we can fix it. It does not include your content.
            </li>
          </ul>
        </section>

        <section>
          <h2 className={H}>6. Email</h2>
          <p className={P}>
            OpenWorship does not send email. Your address is used to sign you in and to show group
            members who you are.
          </p>
        </section>

        <section>
          <h2 className={H}>7. Keeping and Deleting Data</h2>
          <p className={P}>
            Deleted items and sets can be restored for 30 days, then they are removed for good,
            along with media nothing uses any more. Deleting your account removes your personal
            workspace and everything in it, and any group where you are the only member. You can
            export your catalogue at any time.
          </p>
        </section>

        <section>
          <h2 className={H}>8. Analytics and Tracking</h2>
          <p className={P}>
            OpenWorship uses no analytics, advertising trackers, or tracking pixels.
          </p>
        </section>

        <section>
          <h2 className={H}>9. Children's Privacy</h2>
          <p className={P}>
            OpenWorship is not directed at children under 13, and we do not knowingly collect their
            personal information.
          </p>
        </section>

        <section>
          <h2 className={H}>10. Changes to This Policy</h2>
          <p className={P}>
            We may update this policy. The effective date above shows when it last changed.
          </p>
        </section>

        <section>
          <h2 className={H}>11. Contact</h2>
          <p className={P}>
            Questions about this policy can be sent through the{" "}
            <Link to="/feedback" className="underline hover:opacity-60">
              feedback form
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
