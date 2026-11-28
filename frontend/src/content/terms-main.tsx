import { Link } from "@tanstack/react-router";

const H = "text-2xl";
const P = "mt-2";
const UL = "mt-2 list-disc space-y-1 pl-6";

export default function TermsMain(_props: { defaultSection?: "offline" | "online" }) {
  return (
    <div>
      <p className="mono mt-6 text-xs uppercase tracking-wider opacity-70">
        Effective Date: November 28, 2026
      </p>
      <div className="mt-6 space-y-6 text-base leading-relaxed opacity-90">
        <section>
          <h2 className={H}>1. About OpenWorship</h2>
          <p className={P}>
            OpenWorship is a free, open-source presentation tool for projecting song lyrics, Bible
            verses, media and messages during worship gatherings. You sign in to use it, and your
            content is kept in your account so you can use it on any device.
          </p>
        </section>

        <section>
          <h2 className={H}>2. Always Free</h2>
          <p className={P}>
            OpenWorship is free to use. No feature requires a fee, subscription or purchase.
          </p>
        </section>

        <section>
          <h2 className={H}>3. Open Source</h2>
          <p className={P}>
            OpenWorship is free and open-source software licensed under the GNU General Public
            License v3.0 (GPL-3.0). You may use, modify and distribute it under that license. See
            the project repository for the full license text.
          </p>
        </section>

        <section>
          <h2 className="text-2xl">4. Music Licensing Is Your Responsibility</h2>
          <p className="mt-2">
            OpenWorship is a presentation tool only. It does not license, distribute, or authorise
            the public performance, reproduction, or display of copyrighted musical works.
          </p>
          <p className="mt-2">
            If you use OpenWorship to display song lyrics or other copyrighted content in a public
            or congregational setting, you are solely responsible for obtaining the appropriate
            licences. We strongly recommend licensing through one or more of the following:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            <li>
              CCLI (Christian Copyright Licensing International):{" "}
              <a
                href="https://ccli.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:opacity-60"
              >
                ccli.com
              </a>
            </li>
            <li>
              OneLicense:{" "}
              <a
                href="https://onelicense.net"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:opacity-60"
              >
                onelicense.net
              </a>
            </li>
            <li>
              LicenSing Online:{" "}
              <a
                href="https://licensingonline.org"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:opacity-60"
              >
                licensingonline.org
              </a>
            </li>
            <li>Direct licensing from the copyright holder</li>
          </ul>
          <p className="mt-2">
            The developer of OpenWorship accepts no liability for any copyright infringement arising
            from content you choose to display using the app.
          </p>
        </section>

        <section>
          <h2 className={H}>5. Your Account and Content</h2>
          <p className={P}>
            You are responsible for what you add to OpenWorship and for keeping your sign-in secure.
            Content belongs to exactly one workspace: your personal workspace, or a group. In a
            group, every member can edit, present and delete the group's content.
          </p>
        </section>

        <section>
          <h2 className={H}>6. Live Sessions and Links</h2>
          <p className={P}>
            A screen link shows the current slide to anyone who has it, until the session ends. A
            set link lets anyone who has it read the whole set until it is turned off. Share these
            links only with people who should see the content.
          </p>
        </section>

        <section>
          <h2 className={H}>7. Uploaded Media</h2>
          <p className={P}>
            Each workspace has a storage limit. Upload only media you have the right to use. Deleted
            content can be restored for 30 days and is then removed.
          </p>
        </section>

        <section>
          <h2 className={H}>8. Data Portability</h2>
          <p className={P}>
            You can export your catalogue at any time as a <code>.phyto</code> file and import it
            again, including files exported from phyto.
          </p>
        </section>

        <section>
          <h2 className={H}>9. Acceptable Use</h2>
          <p className={P}>You agree not to:</p>
          <ul className={UL}>
            <li>Access another person's account, workspace, or content without permission</li>
            <li>Use screen or set links to publicly distribute unlicensed copyrighted content</li>
            <li>Upload media that is unlawful, infringing, or malicious</li>
            <li>Use automated tools to abuse sign-in, storage, or the live channel</li>
          </ul>
        </section>

        <section>
          <h2 className={H}>10. Disclaimer of Warranties</h2>
          <p className="mt-2 uppercase">
            OpenWorship is provided "as is" without warranty of any kind. We do not guarantee that
            it will be available at any given time, or that saved content and uploaded media will be
            retained.
          </p>
        </section>

        <section>
          <h2 className={H}>11. Limitation of Liability</h2>
          <p className="mt-2 uppercase">
            To the fullest extent permitted by law, the developer is not liable for any loss of data
            or damages arising from the use of OpenWorship.
          </p>
        </section>

        <section>
          <h2 className={H}>12. Changes to These Terms</h2>
          <p className={P}>
            We may update these terms. Continued use after an update means you accept the revised
            terms.
          </p>
        </section>

        <section>
          <h2 className={H}>13. Governing Law</h2>
          <p className={P}>
            These Terms are governed by the laws of British Columbia, Canada, without regard to
            conflict of law principles.
          </p>
        </section>

        <section>
          <h2 className={H}>14. Contact</h2>
          <p className={P}>
            Questions about these Terms can be sent through the{" "}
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
