# Plan: Sinopis, and a back office that stands without AI

Status: approved by Luzi on 2026-12-21, being built.

## What Luzi asked for (2026-12-21, verbatim)

> audit again T3 code. Its GitHub repo and all the feature it offers, and bring from it all the feature that's gonna be all the features that's gonna be useful in our coding. AI. Also, instead of naming our AI section in the platform Forge, I need a more beautiful, rare, old Latin catchy name. Also, make sure the harness is optimized. So when we are using our subscription from Claude or Codex, we shouldn't use more tokens than what we're gonna use originally in their dedicated apps.

> We need to make sure that the back office and the backend the platform gives my colleagues without the AI part are perfect and secure, I need the back office to allow the user that our colleagues going to ship to change the content of the pages, whether it is text, video, hero section, whatever. And while editing, Make sure the back office design is user-friendly, organized, and beautiful and premium, following the best UI UX approaches. And the platform should allow my colleagues and me, in case I don't want to use the AI part, to customize the back office based on the identity of each client [...] check if this is already implemented, and if there is anything missing, you implement it.

## Luzi's answers

1. **Name:** Forge becomes **Sinopis**, the red earth pigment of Pliny and Vitruvius that fresco painters sketched with.
2. **Drafts:** draft, preview and Publish **everywhere**: pages, news and shared settings such as the menu and footer.
3. **Client identity:** set by **our team only**, on a Brand screen in the platform, saved in the project. It reaches the client at the next deployment.
4. **New blocks:** all four groups: hero and banner; gallery and cards; FAQ and testimonials; figures, logos and map.
5. **Commit after Apply:** a **Commit button** with a suggested message that can be edited. Only the applied files. Never a push.

Answers 3 and 4 are Luzi's direct request, so the "two real client projects" rule does not hold them back.

## Order of work

1. **Security of the API and back office** (audit findings S1 to S8).
2. **Sinopis, foundations:** the rename; work waiting for review survives a restart; questions reach their own conversation; unsent text and attachments are not lost; each AI's own session is resumed, so a follow-up sends only what is new.
3. **Back office, editing:** drafts and Publish everywhere, a preview that follows edits, phone and tablet use, video hero, the new blocks, menu and footer fixes, a bin with restore, overwrite warnings, one link picker.
4. **Client identity:** the Brand screen in the platform.
5. **Back office, finish:** one Pages list, readable activity log, a useful dashboard, translation status, forgotten passwords and invitations.
6. **Sinopis, features from t3code:** live replies, comments on diff lines, longer messages, previewing the AI's version before Apply, the Commit button, better browser tools for the AI, limit recovery, search in past conversations, `@` a file, keep the computer awake, shortcuts.

Each step: tests, a look in the built product, a decision entry, a changelog line, local commits. Nothing is pushed without Luzi's word.

## Measured: tokens (single small runs, 2026-12-21)

A follow-up cost 2.8 times a resumed one on Claude (8,644 tokens newly written against 806) and used 8,874 uncached input tokens against 462 on Codex. The first turn costs no more than the dedicated tools.
