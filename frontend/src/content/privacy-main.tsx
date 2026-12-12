import { Link } from "@tanstack/react-router";

const H = "text-2xl";
const P = "mt-2";
const UL = "mt-2 list-disc space-y-1 pl-6";

export default function PrivacyMain(_props: { defaultSection?: "offline" | "online" }) {
  return (
    <div>
      <p className="mono mt-6 text-xs uppercase tracking-wider opacity-70">
        Effective Date: December 12, 2026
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
              <strong>Projection link:</strong> while a set is being presented, anyone with its
              Projection link sees the slide being shown.
            </li>
            <li>
              <strong>Sheet link:</strong> while a set is being presented, anyone with its Sheet
              link can read the whole set, including chords, without an account.
            </li>
            <li>
              Both links stop working when the session ends, or four hours after the last slide
              change. Presenting again makes new links.
            </li>
          </ul>
          <p className={P}>Nothing reached through these links can change your content.</p>
        </section>

        <section>
          <h2 className={H}>5. Agents</h2>
          <p className={P}>
            You can make an Agent key in Settings so an AI agent, such as Claude Code, Codex, Cursor
            or Claude Desktop, can build items and sets for you in one workspace. The agent acts as
            you: what it creates or changes appears under your name, and what it deletes goes to
            Recently deleted. It cannot go live, upload pictures, or change members or settings.
          </p>
          <ul className={UL}>
            <li>
              <strong>The key:</strong> we keep only a fingerprint of it, not the key itself, and
              when it was last used. It works until you switch it off.
            </li>
            <li>
              <strong>What we log:</strong> each call the agent makes is counted and logged: who
              made it, which key and workspace, which tool, when, how long it took, how big it was
              and whether it worked. For a failed call we also keep the kind of error, our own
              message and the field at fault. We never log what the agent sent, such as your lyrics
              or notes. These lines are kept for 90 days, then deleted, and deleting your account
              removes them.
            </li>
            <li>
              <strong>Preview link:</strong> when an agent views an item or set it gets a link that
              shows it read-only, without an account, to anyone holding the link for one hour.
            </li>
            <li>
              <strong>The agent itself:</strong> what you ask your agent, and what it reads back
              from OpenWorship, is handled by that agent&apos;s own provider under their privacy
              policy.
            </li>
          </ul>
        </section>

        <section>
          <h2 className={H}>6. Outside Services</h2>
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
          <h2 className={H}>7. Email</h2>
          <p className={P}>
            OpenWorship does not send email. Your address is used to sign you in and to show group
            members who you are.
          </p>
        </section>

        <section>
          <h2 className={H}>8. Keeping and Deleting Data</h2>
          <p className={P}>
            Deleted items and sets can be restored for 30 days, then they are removed for good,
            along with media nothing uses any more. Deleting your account removes your personal
            workspace and everything in it, and any group where you are the only member.
          </p>
        </section>

        <section>
          <h2 className={H}>9. Analytics and Tracking</h2>
          <p className={P}>
            OpenWorship uses no analytics, advertising trackers, or tracking pixels.
          </p>
        </section>

        <section>
          <h2 className={H}>10. Children's Privacy</h2>
          <p className={P}>
            OpenWorship is not directed at children under 13, and we do not knowingly collect their
            personal information.
          </p>
        </section>

        <section>
          <h2 className={H}>11. Changes to This Policy</h2>
          <p className={P}>
            We may update this policy. The effective date above shows when it last changed.
          </p>
        </section>

        <section>
          <h2 className={H}>12. Contact</h2>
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
